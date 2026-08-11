"""싱글 플레이용 AI 봇.

세 난이도 모두 동일한 인터페이스(`decide`)를 갖는다.
봇은 엔진 상태를 직접 읽되, **자기 카드는 절대 보지 않는다.**
자기 카드는 "아직 정체를 모르는 카드(unseen)"의 확률 분포로만 추정한다.
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple

from game.engine import Action, GameEngine

DIFFICULTIES = ("easy", "normal", "genius")

DIFFICULTY_LABELS = {
    "easy": "쉬움",
    "normal": "보통",
    "genius": "지니어스",
}


# ---------------------------------------------------------------------- #
# 확률 유틸
# ---------------------------------------------------------------------- #
def split_probabilities(counts: Dict[int, int], opponent_card: int) -> Tuple[float, float, float]:
    """상대 카드가 `opponent_card` 일 때 (승/무/패) 확률."""
    total = sum(counts.values())
    if total <= 0:
        return 0.0, 1.0, 0.0
    win = sum(c for v, c in counts.items() if v > opponent_card) / total
    draw = counts.get(opponent_card, 0) / total
    lose = sum(c for v, c in counts.items() if v < opponent_card) / total
    return win, draw, lose


def probability_of(counts: Dict[int, int], value: int) -> float:
    total = sum(counts.values())
    return (counts.get(value, 0) / total) if total else 0.0


def sigmoid(x: float) -> float:
    if x < -60:
        return 0.0
    if x > 60:
        return 1.0
    return 1.0 / (1.0 + math.exp(-x))


def clamp(x: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return max(lo, min(hi, x))


# ---------------------------------------------------------------------- #
# 상대 성향 학습 (한 게임 세션 내에서만 유지)
# ---------------------------------------------------------------------- #
@dataclass
class OpponentModel:
    faced_aggression: int = 0   # 상대가 베팅/레이즈를 마주한 횟수
    folded_to_aggression: int = 0
    total_actions: int = 0
    total_raises: int = 0

    @property
    def fold_tendency(self) -> float:
        """공격적인 베팅에 다이로 대응하는 비율 (라플라스 보정)."""
        return (self.folded_to_aggression + 1) / (self.faced_aggression + 3)

    @property
    def aggression(self) -> float:
        return (self.total_raises + 1) / (self.total_actions + 3)

    def note_faced_aggression(self) -> None:
        self.faced_aggression += 1

    def note_action(self, action: str, was_facing_bet: bool) -> None:
        self.total_actions += 1
        if action == Action.BET.value:
            self.total_raises += 1
        if was_facing_bet and action == Action.DIE.value:
            self.folded_to_aggression += 1


# ---------------------------------------------------------------------- #
# 베이스
# ---------------------------------------------------------------------- #
class BaseBot:
    difficulty = "easy"
    think_range = (0.6, 1.2)

    def __init__(self, seat: int, rng: Optional[random.Random] = None) -> None:
        self.seat = seat
        self.rng = rng or random.Random()
        self.model = OpponentModel()

    @property
    def label(self) -> str:
        return DIFFICULTY_LABELS[self.difficulty]

    def think_time(self) -> float:
        lo, hi = self.think_range
        return self.rng.uniform(lo, hi)

    # 사람이 액션할 때마다 호출되어 성향을 학습한다.
    def observe(self, action: str, was_facing_bet: bool) -> None:
        self.model.note_action(action, was_facing_bet)

    def context(self, engine: GameEngine) -> Dict[str, Any]:
        opp = 1 - self.seat
        opponent_card = engine.cards[opp]
        assert opponent_card is not None
        counts = engine.unseen_counts(opponent_card)
        win, draw, lose = split_probabilities(counts, opponent_card)
        to_call = engine.to_call(self.seat)
        return {
            "opp": opp,
            "opponentCard": opponent_card,
            "counts": counts,
            "pWin": win,
            "pDraw": draw,
            "pLose": lose,
            "pTen": probability_of(counts, engine.cfg.penalty_card),
            "pot": engine.pot,
            "toCall": to_call,
            "maxRaise": engine.max_raise(self.seat),
            "myChips": engine.chips[self.seat],
            "oppChips": engine.chips[opp],
        }

    def decide(self, engine: GameEngine) -> Tuple[str, int]:
        raise NotImplementedError


# ---------------------------------------------------------------------- #
# 쉬움 — 거의 무작위. 아주 가끔만 블러프.
# ---------------------------------------------------------------------- #
class EasyBot(BaseBot):
    difficulty = "easy"
    think_range = (0.6, 1.1)

    def decide(self, engine: GameEngine) -> Tuple[str, int]:
        ctx = self.context(engine)
        r = self.rng.random()
        to_call = ctx["toCall"]
        max_raise = ctx["maxRaise"]
        card = ctx["opponentCard"]

        if to_call > 0:
            # 상대 카드가 아주 높으면 조금 더 자주 접는다 (기초적인 룰)
            fold_chance = 0.30 if card >= 9 else 0.12
            if r < fold_chance:
                return Action.DIE.value, 0
            if r < fold_chance + 0.12 and max_raise >= 1:
                return Action.BET.value, min(max_raise, self.rng.randint(1, 3))
            return Action.CALL.value, 0

        # 낼 금액이 없을 때
        if max_raise >= 1 and r < 0.5:
            return Action.BET.value, min(max_raise, self.rng.randint(1, 3))
        return Action.CALL.value, 0


# ---------------------------------------------------------------------- #
# 보통 — 확률과 팟 오즈를 계산. 10 벌칙도 최소한으로 고려.
# ---------------------------------------------------------------------- #
class NormalBot(BaseBot):
    difficulty = "normal"
    think_range = (0.8, 1.6)

    def decide(self, engine: GameEngine) -> Tuple[str, int]:
        ctx = self.context(engine)
        pot, to_call, max_raise = ctx["pot"], ctx["toCall"], ctx["maxRaise"]
        p_win, p_draw, p_lose = ctx["pWin"], ctx["pDraw"], ctx["pLose"]
        penalty_cost = ctx["pTen"] * min(engine.cfg.penalty_chips, ctx["myChips"])

        # 콜 기대값 (현시점 기준 순증감)
        ev_call = p_win * pot - p_lose * to_call + p_draw * (pot - to_call) / 2
        ev_fold = -penalty_cost

        if to_call > 0:
            self.model.note_faced_aggression()
            if ev_fold > ev_call + 0.4:
                return Action.DIE.value, 0

        # 유리하면 올린다
        if max_raise >= 1:
            strong = p_win >= 0.6 or ctx["opponentCard"] <= 4
            bluff = self.rng.random() < 0.08
            if strong or bluff:
                size = max(1, int(round(pot * (0.5 if not strong else 0.8))))
                size = min(size, max_raise)
                if size >= 1:
                    return Action.BET.value, size

        return Action.CALL.value, 0


# ---------------------------------------------------------------------- #
# 지니어스 — 카드 카운팅 + 기대값 최적화 + 폴드 에퀴티 + 상대 성향 학습
# ---------------------------------------------------------------------- #
class GeniusBot(BaseBot):
    difficulty = "genius"
    think_range = (1.0, 2.0)

    def decide(self, engine: GameEngine) -> Tuple[str, int]:
        ctx = self.context(engine)
        pot = ctx["pot"]
        to_call = ctx["toCall"]
        max_raise = ctx["maxRaise"]
        p_win, p_draw, p_lose = ctx["pWin"], ctx["pDraw"], ctx["pLose"]
        penalty = engine.cfg.penalty_chips

        if to_call > 0:
            self.model.note_faced_aggression()

        # ---- 다이: 이미 넣은 칩은 매몰비용. 남는 건 10 벌칙 리스크뿐. ----
        ev_die = -ctx["pTen"] * min(penalty, ctx["myChips"])

        # ---- 콜(또는 체크) ----
        ev_call = p_win * pot - p_lose * to_call + p_draw * (pot - to_call) / 2

        best_action, best_amount, best_ev = Action.CALL.value, 0, ev_call
        if ev_die > best_ev:
            best_action, best_amount, best_ev = Action.DIE.value, 0, ev_die

        # ---- 베팅/레이즈: 폴드 에퀴티까지 포함해 사이즈별로 비교 ----
        if max_raise >= 1:
            for raise_by in self._candidate_sizes(pot, to_call, max_raise):
                a = to_call + raise_by            # 내가 추가로 넣는 총 칩
                d = a - to_call                   # 상대가 콜하려면 더 넣어야 하는 칩
                f = self._fold_equity(engine, ctx, a, d)

                # 상대가 다이 → 팟 획득. 상대가 10을 들고 있었다면 벌칙 10칩까지.
                gain_fold = pot + (penalty if ctx["opponentCard"] == penalty else 0)
                ev_showdown = (
                    p_win * (pot + a - to_call)
                    - p_lose * a
                    + p_draw * (pot - to_call) / 2
                )
                ev_bet = f * gain_fold + (1 - f) * ev_showdown

                if ev_bet > best_ev + 1e-9:
                    best_action, best_amount, best_ev = Action.BET.value, raise_by, ev_bet

        # ---- 심리전 보정: 상대 카드가 낮을 때(1~3) 가끔 과감하게 밀어붙인다 ----
        if (
            best_action != Action.BET.value
            and max_raise >= 1
            and ctx["opponentCard"] <= 3
            and self.rng.random() < 0.25 + 0.35 * self.model.fold_tendency
        ):
            return Action.BET.value, min(max_raise, max(1, int(round(pot * 0.75))))

        # ---- 상대 카드가 10이면 쇼다운으로는 못 이긴다. 저렴하면 다이. ----
        if ctx["opponentCard"] == penalty and best_action == Action.CALL.value and to_call > 0:
            if ev_die > ev_call - 0.5:
                return Action.DIE.value, 0

        return best_action, best_amount

    # ------------------------------------------------------------------ #
    def _candidate_sizes(self, pot: int, to_call: int, max_raise: int) -> List[int]:
        raw = [1, max(1, pot // 2), max(1, pot), max(1, pot * 2), max_raise]
        sizes = sorted({min(max_raise, s) for s in raw if 1 <= min(max_raise, s)})
        return sizes

    def _fold_equity(
        self, engine: GameEngine, ctx: Dict[str, Any], a: int, d: int
    ) -> float:
        """내가 a칩을 넣었을 때 상대가 다이할 확률 추정.

        핵심: 상대는 **내 카드**를 본다. 나는 내 카드를 모르므로,
        내 카드의 사전분포 위에서 상대의 폴드 확률을 기대값으로 적분한다.
        """
        if d <= 0:
            return 0.0

        counts: Dict[int, int] = ctx["counts"]
        total = sum(counts.values())
        if total <= 0:
            return 0.0

        pot_after = ctx["pot"] + a
        pot_odds = d / (pot_after + d) if (pot_after + d) > 0 else 1.0

        # 상대가 다이할 때 감수하는 10 벌칙 리스크 (상대도 자기 카드를 모른다)
        opp_counts = engine.unseen_counts(None)
        opp_ten_risk = probability_of(opp_counts, engine.cfg.penalty_chips)
        penalty_deterrent = opp_ten_risk * engine.cfg.penalty_chips / max(1, pot_after + d)

        tendency = self.model.fold_tendency
        expected_fold = 0.0

        for my_card, n in counts.items():
            if n <= 0:
                continue
            p_my_card = n / total
            # 상대 입장: 내 카드 my_card 를 보고 자기 승률을 계산
            opp_view = dict(opp_counts)
            opp_view[my_card] = max(0, opp_view[my_card] - 1)
            opp_win, opp_draw, _ = split_probabilities(opp_view, my_card)
            opp_equity = opp_win + 0.5 * opp_draw

            margin = pot_odds - opp_equity - penalty_deterrent
            base = sigmoid(6.0 * margin)
            expected_fold += p_my_card * base

        # 학습한 상대 성향 반영 (기준선 0.33 에서 배율 1.0)
        adjusted = expected_fold * clamp(0.5 + 1.5 * tendency, 0.3, 1.8)
        return clamp(adjusted, 0.0, 0.92)


# ---------------------------------------------------------------------- #
def create_bot(difficulty: str, seat: int, rng: Optional[random.Random] = None) -> BaseBot:
    key = (difficulty or "normal").lower()
    if key == "easy":
        return EasyBot(seat, rng)
    if key == "genius":
        return GeniusBot(seat, rng)
    return NormalBot(seat, rng)

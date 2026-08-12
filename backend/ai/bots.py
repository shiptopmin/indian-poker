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
# AI 성격 (판마다 무작위로 하나 선택)
# ---------------------------------------------------------------------- #
@dataclass(frozen=True)
class Persona:
    key: str
    label: str
    description: str
    aggression: float   # 베팅을 고르는 성향
    bluff: float        # 블러프 빈도
    risk: float         # 스택을 거는 정도 (켈리 배율)
    sizing: float       # 크게 거는 편인지
    trap: float         # 강한 패를 체크로 숨기는 빈도

    def blended(self, weight: float) -> "Persona":
        """중립(전부 1.0)쪽으로 당긴 사본.

        지니어스는 성격을 옅게만 반영한다. 성격이란 결국 최적 플레이에서
        벗어나는 것이라, 그대로 넣으면 예측은 어려워져도 실제로 약해진다.
        """

        def mix(v: float) -> float:
            return 1.0 + (v - 1.0) * weight

        return Persona(
            self.key,
            self.label,
            self.description,
            mix(self.aggression),
            mix(self.bluff),
            mix(self.risk),
            mix(self.sizing),
            self.trap * weight,
        )


PERSONAS: Tuple[Persona, ...] = (
    Persona("rock", "견고형", "확실할 때만 움직입니다. 블러프가 거의 없습니다.",
            aggression=0.75, bluff=0.30, risk=0.75, sizing=0.70, trap=0.15),
    Persona("pressure", "압박형", "크게, 자주 밀어붙입니다.",
            aggression=1.30, bluff=1.75, risk=1.25, sizing=1.45, trap=0.05),
    Persona("trap", "함정형", "강한 패를 체크로 숨겼다가 레이즈합니다.",
            aggression=0.95, bluff=1.10, risk=1.05, sizing=1.20, trap=0.55),
    Persona("calc", "계산형", "교과서적인 기대값 플레이를 합니다.",
            aggression=1.00, bluff=1.00, risk=1.00, sizing=1.00, trap=0.05),
    Persona("wild", "변덕형", "판 중간에 스타일이 바뀝니다.",
            aggression=1.15, bluff=1.40, risk=1.10, sizing=1.10, trap=0.30),
)

# 난이도별로 성격을 얼마나 진하게 반영할지
PERSONA_WEIGHT = {"easy": 1.0, "normal": 0.8, "genius": 0.45}


# ---------------------------------------------------------------------- #
# 상대 성향 학습 (한 게임 세션 내에서만 유지, DB 저장 없음)
# ---------------------------------------------------------------------- #
def size_bucket(bet: int, pot: int) -> str:
    ratio = bet / max(1, pot)
    if ratio <= 0.5:
        return "small"
    if ratio <= 1.2:
        return "mid"
    return "big"


@dataclass
class OpponentModel:
    faced: Dict[str, int] = field(default_factory=dict)
    folded: Dict[str, int] = field(default_factory=dict)
    total_actions: int = 0
    total_raises: int = 0
    fold_count: int = 0

    # 쇼다운 역추적(내 카드가 x 였을 때 상대가 콜했는지)도 시도해 봤지만,
    # 표본이 "AI 가 베팅한 판"으로 한정되지 않아 편향이 심했고
    # 봇 대 봇 300전에서 지니어스 승률이 61% -> 52% 로 떨어졌다. 그래서 쓰지 않는다.
    # 베팅 크기별 폴드율(아래)은 관측이 깨끗해서 그대로 쓴다.

    def fold_tendency(self, bucket: Optional[str] = None) -> float:
        """공격적인 베팅에 다이로 대응하는 비율 (라플라스 보정)."""
        total_faced = sum(self.faced.values())
        total_folded = sum(self.folded.values())
        if bucket is None:
            faced, folded = total_faced, total_folded
        else:
            faced = self.faced.get(bucket, 0)
            folded = self.folded.get(bucket, 0)
            if faced < 4:  # 표본이 적으면 전체 평균 쪽으로 당긴다
                faced += total_faced
                folded += total_folded
        return (folded + 1) / (faced + 3)

    @property
    def aggression(self) -> float:
        return (self.total_raises + 1) / (self.total_actions + 3)

    def note_faced_aggression(self, bucket: str) -> None:
        self.faced[bucket] = self.faced.get(bucket, 0) + 1

    def note_action(self, action: str, facing_bucket: Optional[str]) -> None:
        self.total_actions += 1
        if action == Action.BET.value:
            self.total_raises += 1
        if action == Action.DIE.value:
            self.fold_count += 1
            if facing_bucket:
                self.folded[facing_bucket] = self.folded.get(facing_bucket, 0) + 1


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
        self.persona = self.rng.choice(PERSONAS).blended(
            PERSONA_WEIGHT.get(self.difficulty, 1.0)
        )
        # 내가 마지막으로 건 베팅의 크기 구간. 상대가 여기에 어떻게 반응하는지 학습한다.
        self._pending_bucket: Optional[str] = None

    @property
    def label(self) -> str:
        return DIFFICULTY_LABELS[self.difficulty]

    def think_time(self) -> float:
        lo, hi = self.think_range
        return self.rng.uniform(lo, hi)

    def persona_info(self) -> Dict[str, str]:
        return {
            "key": self.persona.key,
            "label": self.persona.label,
            "description": self.persona.description,
        }

    # ------------------------------------------------------------------ #
    # 학습 훅
    # ------------------------------------------------------------------ #
    def observe(self, action: str, was_facing_bet: bool) -> None:
        """사람이 액션할 때마다 호출된다."""
        bucket = self._pending_bucket if was_facing_bet else None
        if bucket:
            self.model.note_faced_aggression(bucket)
        self.model.note_action(action, bucket)
        self._pending_bucket = None

    def on_round_end(self, engine: GameEngine) -> None:
        """라운드가 끝날 때 호출된다. (현재는 훅만 유지)"""

    # ------------------------------------------------------------------ #
    def context(self, engine: GameEngine) -> Dict[str, Any]:
        opp = 1 - self.seat
        opponent_card = engine.cards[opp]
        assert opponent_card is not None
        # 내가 지금까지 본 카드를 전부 제외한 분포 = 내 카드의 사후확률
        counts = engine.unseen_counts(self.seat)
        win, draw, lose = split_probabilities(counts, opponent_card)
        return {
            "opp": opp,
            "opponentCard": opponent_card,
            "counts": counts,
            "pWin": win,
            "pDraw": draw,
            "pLose": lose,
            "pTen": probability_of(counts, engine.cfg.penalty_card),
            "pot": engine.pot,
            "toCall": engine.to_call(self.seat),
            "maxRaise": engine.max_raise(self.seat),
            "myChips": engine.chips[self.seat],
            "oppChips": engine.chips[opp],
        }

    def decide(self, engine: GameEngine) -> Tuple[str, int]:
        ctx = self.context(engine)
        action, amount = self._choose(engine, ctx)
        if action == Action.BET.value:
            # 상대가 곧 마주할 베팅 크기를 기억해 둔다 (반응을 학습하려고)
            self._pending_bucket = size_bucket(ctx["toCall"] + amount, max(1, ctx["pot"]))
        return action, amount

    def _choose(self, engine: GameEngine, ctx: Dict[str, Any]) -> Tuple[str, int]:
        raise NotImplementedError


# ---------------------------------------------------------------------- #
# 쉬움 — 거의 무작위. 아주 가끔만 블러프.
# ---------------------------------------------------------------------- #
class EasyBot(BaseBot):
    difficulty = "easy"
    think_range = (0.6, 1.1)

    def _choose(self, engine: GameEngine, ctx: Dict[str, Any]) -> Tuple[str, int]:
        r = self.rng.random()
        to_call = ctx["toCall"]
        max_raise = ctx["maxRaise"]
        card = ctx["opponentCard"]
        p = self.persona

        if to_call > 0:
            # 상대 카드가 아주 높으면 조금 더 자주 접는다 (기초적인 룰)
            fold_chance = (0.30 if card >= 9 else 0.12) / max(0.4, p.aggression)
            if r < fold_chance:
                return Action.DIE.value, 0
            if r < fold_chance + 0.12 * p.bluff and max_raise >= 1:
                return Action.BET.value, min(max_raise, self.rng.randint(1, 3))
            return Action.CALL.value, 0

        if max_raise >= 1 and r < 0.5 * p.aggression:
            size = max(1, round(self.rng.randint(1, 3) * p.sizing))
            return Action.BET.value, min(max_raise, size)
        return Action.CALL.value, 0


# ---------------------------------------------------------------------- #
# 보통 — 확률과 팟 오즈를 계산. 10 벌칙도 최소한으로 고려.
# ---------------------------------------------------------------------- #
class NormalBot(BaseBot):
    difficulty = "normal"
    think_range = (0.8, 1.6)

    def _choose(self, engine: GameEngine, ctx: Dict[str, Any]) -> Tuple[str, int]:
        pot, to_call, max_raise = ctx["pot"], ctx["toCall"], ctx["maxRaise"]
        p_win, p_draw, p_lose = ctx["pWin"], ctx["pDraw"], ctx["pLose"]
        penalty_cost = ctx["pTen"] * min(engine.cfg.penalty_chips, ctx["myChips"])
        p = self.persona

        ev_call = p_win * pot - p_lose * to_call + p_draw * (pot - to_call) / 2
        ev_fold = -penalty_cost

        if to_call > 0 and ev_fold > ev_call + 0.4 * p.risk:
            return Action.DIE.value, 0

        if max_raise >= 1:
            strong = p_win >= 0.6 or ctx["opponentCard"] <= 4
            # 함정형은 강한 패를 가끔 체크로 숨긴다
            if strong and to_call == 0 and self.rng.random() < p.trap:
                return Action.CALL.value, 0
            if strong or self.rng.random() < 0.08 * p.bluff:
                ratio = (0.8 if strong else 0.5) * p.sizing
                size = min(max(1, round(pot * ratio)), max_raise)
                if size >= 1:
                    return Action.BET.value, size

        return Action.CALL.value, 0


# ---------------------------------------------------------------------- #
# 지니어스 — 카드 카운팅 + 기대값 최적화 + 폴드 에퀴티 + 상대 성향 학습
# ---------------------------------------------------------------------- #
class GeniusBot(BaseBot):
    difficulty = "genius"
    think_range = (1.0, 2.0)

    # 같은 기대값이면 작은 베팅을 고르게 하는 리스크 프리미엄.
    # 이게 없으면 승률 5:5 부근에서 베팅 사이즈에 대해 EV 가 평평해져
    # 폴드 에퀴티만 보고 매번 올인하게 되고, 실력 우위가 동전 던지기로 바뀐다.
    RISK_PREMIUM = 0.06

    def _choose(self, engine: GameEngine, ctx: Dict[str, Any]) -> Tuple[str, int]:
        pot = ctx["pot"]
        to_call = ctx["toCall"]
        max_raise = ctx["maxRaise"]
        my_chips = ctx["myChips"]
        p_win, p_draw, p_lose = ctx["pWin"], ctx["pDraw"], ctx["pLose"]
        penalty = engine.cfg.penalty_chips
        persona = self.persona

        # ---- 다이: 이미 넣은 칩은 매몰비용. 남는 건 10 벌칙 리스크뿐. ----
        ev_die = -ctx["pTen"] * min(penalty, my_chips)

        # ---- 콜(또는 체크) ----
        ev_call = p_win * pot - p_lose * to_call + p_draw * (pot - to_call) / 2

        best_action, best_amount, best_ev = Action.CALL.value, 0, ev_call
        if ev_die > best_ev:
            best_action, best_amount, best_ev = Action.DIE.value, 0, ev_die

        # ---- 켈리 기준 리스크 한도 ----
        # 우위(edge)가 큰 만큼만 스택을 건다. 근소한 우위로 올인하지 않게 하는 장치.
        edge = clamp((p_win - p_lose) * persona.risk, 0.08, 0.85)
        risk_cap = max(1, int(round(my_chips * edge)))

        # ---- 베팅/레이즈: 사이즈별 기대값 비교 ----
        if max_raise >= 1:
            cap = min(max_raise, risk_cap)
            for raise_by in self._candidate_sizes(pot, cap, persona.sizing):
                ev_bet = self._bet_ev(engine, ctx, raise_by)
                if ev_bet > best_ev + 1e-9:
                    best_action, best_amount, best_ev = Action.BET.value, raise_by, ev_bet

        # ---- 함정: 강한 패를 체크로 숨겼다가 다음 턴에 올린다 ----
        if (
            best_action == Action.BET.value
            and to_call == 0
            and p_win >= 0.6
            and self.rng.random() < persona.trap
        ):
            return Action.CALL.value, 0

        # ---- 심리전: 상대 카드가 낮을 때(1~3) 가끔 한 단계 더 밀어붙인다 ----
        if (
            max_raise >= 1
            and ctx["opponentCard"] <= 3
            and best_action != Action.DIE.value
            and self.rng.random()
            < (0.2 + 0.3 * self.model.fold_tendency()) * persona.bluff
        ):
            push = min(max_raise, max(1, int(round(pot * 0.75 * persona.sizing))))
            if push > best_amount:
                return Action.BET.value, push

        return best_action, best_amount

    # ------------------------------------------------------------------ #
    def _candidate_sizes(self, pot: int, cap: int, sizing: float) -> List[int]:
        if cap < 1:
            return []
        raw = [1, pot // 3, pot // 2, pot, int(pot * 1.5 * sizing), cap]
        scaled = [max(1, int(round(s * sizing))) for s in raw]
        return sorted({min(cap, s) for s in scaled if min(cap, s) >= 1})

    def _bet_ev(self, engine: GameEngine, ctx: Dict[str, Any], raise_by: int) -> float:
        """raise_by 만큼 올렸을 때의 기대 칩 증감.

        핵심: 상대는 **내 카드를 보고** 폴드 여부를 정한다.
        따라서 "상대가 콜했다"는 사실은 "내 카드가 낮다"는 정보와 얽혀 있다.
        폴드 확률과 내 승률을 따로 곱하면 이 상관을 무시해 베팅 기대값이
        크게 과대평가되므로, 내 카드 후보마다 따로 계산해 합산한다.
        """
        counts: Dict[int, int] = ctx["counts"]
        total = sum(counts.values())
        if total <= 0:
            return float("-inf")

        pot = ctx["pot"]
        to_call = ctx["toCall"]
        a = to_call + raise_by     # 내가 추가로 넣는 총 칩
        d = raise_by               # 상대가 콜하려면 더 넣어야 하는 칩
        opponent_card = ctx["opponentCard"]
        penalty = engine.cfg.penalty_chips

        gain_fold = pot + (penalty if opponent_card == penalty else 0)

        # 상대가 자기 카드에 대해 갖는 분포.
        # include_current=False 가 중요하다. 진행 중인 라운드에서 상대가 보고 있는
        # 카드는 내 카드인데, 그걸 여기 넣으면 내가 내 카드를 역산하게 된다.
        opp_counts = engine.unseen_counts(ctx["opp"], include_current=False)
        opp_ten_risk = probability_of(opp_counts, penalty)

        pot_after = pot + a
        pot_odds = d / (pot_after + d) if (pot_after + d) > 0 else 1.0
        deterrent = opp_ten_risk * penalty / max(1, pot_after + d)
        tendency = clamp(0.5 + 1.5 * self.model.fold_tendency(size_bucket(a, max(1, pot))), 0.3, 1.8)

        ev = 0.0
        for my_card, n in counts.items():
            if n <= 0:
                continue
            p_my_card = n / total

            # 상대 입장: 내 카드를 보고 자기 승률을 계산한다
            opp_view = dict(opp_counts)
            opp_view[my_card] = max(0, opp_view[my_card] - 1)
            opp_win, opp_draw, _ = split_probabilities(opp_view, my_card)
            opp_equity = opp_win + 0.5 * opp_draw

            f = clamp(sigmoid(6.0 * (pot_odds - opp_equity - deterrent)) * tendency, 0.0, 0.92)

            if my_card > opponent_card:
                showdown = pot + a - to_call
            elif my_card < opponent_card:
                showdown = -a
            else:
                showdown = (pot - to_call) / 2

            ev += p_my_card * (f * gain_fold + (1 - f) * showdown)

        return ev - self.RISK_PREMIUM * a


# ---------------------------------------------------------------------- #
def create_bot(difficulty: str, seat: int, rng: Optional[random.Random] = None) -> BaseBot:
    key = (difficulty or "normal").lower()
    if key == "easy":
        return EasyBot(seat, rng)
    if key == "genius":
        return GeniusBot(seat, rng)
    return NormalBot(seat, rng)

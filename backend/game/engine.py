"""인디언 포커 코어 엔진.

이 모듈은 I/O 를 전혀 하지 않는 순수 로직이다.
싱글 플레이(AI 어댑터)와 실시간 멀티플레이(WebSocket 어댑터)가
모두 이 엔진 하나를 공유하므로 두 모드의 룰은 언제나 동일하다.

좌석(seat) 은 0 / 1 두 개이며, 엔진 내부는 좌석 인덱스로만 동작한다.
"""

from __future__ import annotations

import random
from collections import Counter
from dataclasses import dataclass, field
from enum import Enum
from typing import Any, Dict, List, Optional, Tuple

# 1~10 각 2장씩, 총 20장
DECK_TEMPLATE: Tuple[int, ...] = tuple(n for n in range(1, 11) for _ in range(2))
FULL_COUNTS: Dict[int, int] = {n: 2 for n in range(1, 11)}


class Phase(str, Enum):
    WAITING = "WAITING"        # 상대 대기 중
    BETTING = "BETTING"        # 베팅 진행 중
    ROUND_END = "ROUND_END"    # 라운드 정산 완료, 다음 라운드 대기
    GAME_OVER = "GAME_OVER"    # 게임 종료


class Action(str, Enum):
    BET = "bet"    # 베팅 / 레이즈
    CALL = "call"  # 콜 (낼 금액이 0이면 체크)
    DIE = "die"    # 다이 / 포기


class ActionError(Exception):
    """잘못된 액션. message 는 사용자에게 그대로 보여줄 한국어 문장."""


@dataclass
class GameConfig:
    start_chips: int = 20
    ante: int = 1
    max_raises: int = 4          # 라운드당 레이즈 상한
    penalty_card: int = 10       # 벌칙 대상 카드
    penalty_chips: int = 10      # 벌칙 칩
    turn_seconds: int = 30       # 턴 제한 시간
    # 카운팅 보조 표시. 끄면 남은 카드 분포도, 로그의 카드 숫자도 내려보내지 않는다.
    show_counting: bool = True

    def to_dict(self) -> Dict[str, Any]:
        return {
            "startChips": self.start_chips,
            "ante": self.ante,
            "maxRaises": self.max_raises,
            "penaltyCard": self.penalty_card,
            "penaltyChips": self.penalty_chips,
            "turnSeconds": self.turn_seconds,
            "showCounting": self.show_counting,
        }


class GameEngine:
    def __init__(
        self,
        config: Optional[GameConfig] = None,
        names: Tuple[str, str] = ("플레이어 1", "플레이어 2"),
        seed: Optional[int] = None,
    ) -> None:
        self.cfg = config or GameConfig()
        self.rng = random.Random(seed)
        self.names: List[str] = list(names)

        self.chips: List[int] = [self.cfg.start_chips, self.cfg.start_chips]
        self.cards: List[Optional[int]] = [None, None]
        self.bets: List[int] = [0, 0]
        self.pot: int = 0

        self.deck: List[int] = []
        # 좌석별 관측 기록: 그 좌석이 "실제로 눈으로 본" 카드의 누적.
        # 인디언 포커는 두 사람이 아는 정보가 애초에 다르므로 공유 카운터로는 표현할 수 없다.
        #   - 매 라운드: 상대 카드를 본다
        #   - 쇼다운: 자기 카드까지 알게 된다
        #   - 10 벌칙 다이: 다이한 쪽이 자기 카드가 10이었음을 알게 된다
        # 진행 중인 라운드는 담지 않는다. (담으면 AI 가 상대 기록의 빈자리로
        #  자기 카드를 역산할 수 있어 반칙이 된다)
        self.seen: List[Counter] = [Counter(), Counter()]

        self.phase: Phase = Phase.WAITING
        self.round_no: int = 0
        self.turn: int = 0
        self.first_player: int = self.rng.randint(0, 1)
        self.raises_used: int = 0
        self._checks: int = 0

        self.winner: Optional[int] = None
        self.last_result: Optional[Dict[str, Any]] = None
        self.log: List[Dict[str, Any]] = []
        self._log_seq: int = 0   # 로그를 잘라내도 계속 증가하는 일련번호
        self.stats: Dict[str, Any] = {
            "rounds": 0,
            "showdowns": 0,
            "folds": [0, 0],
            "penalties": [0, 0],
            "biggestPot": 0,
            "peakChips": [self.cfg.start_chips, self.cfg.start_chips],
        }

        self._reshuffle()

    # ------------------------------------------------------------------ #
    # 덱
    # ------------------------------------------------------------------ #
    def _reshuffle(self) -> None:
        self.deck = list(DECK_TEMPLATE)
        self.rng.shuffle(self.deck)
        for counter in self.seen:
            counter.clear()
        suffix = " (20장)" if self.cfg.show_counting else ""
        self._log("system", f"덱을 새로 섞었습니다.{suffix}")

    # ------------------------------------------------------------------ #
    # 로그
    # ------------------------------------------------------------------ #
    def note(self, text: str, seat: Optional[int] = None) -> None:
        """외부 계층(세션/네트워크)이 시스템 메시지를 남길 때 사용."""
        self._log("system", text, seat=seat)

    def _log(self, kind: str, text: str, seat: Optional[int] = None, **extra: Any) -> None:
        # 잘라내도 절대 되돌아가지 않는 일련번호. 클라이언트가 "새 로그"를
        # 판별하는 기준이라, len(self.log) 를 쓰면 잘린 뒤부터 값이 고정돼 버린다.
        self._log_seq += 1
        entry: Dict[str, Any] = {
            "id": self._log_seq,
            "kind": kind,
            "text": text,
            "seat": seat,
            "round": self.round_no,
        }
        entry.update(extra)
        self.log.append(entry)
        # 로그가 무한히 커지지 않도록 최근 200건만 유지
        if len(self.log) > 200:
            del self.log[:-200]

    # ------------------------------------------------------------------ #
    # 라운드 진행
    # ------------------------------------------------------------------ #
    def start_round(self) -> None:
        if self.phase == Phase.GAME_OVER:
            raise ActionError("이미 종료된 게임입니다.")

        # 덱에 2장 미만이면 리셔플 (카운팅 정보도 함께 초기화)
        if len(self.deck) < 2:
            self._reshuffle()

        self.round_no += 1
        self.stats["rounds"] = self.round_no
        self.cards = [self.deck.pop(), self.deck.pop()]
        self.bets = [0, 0]
        self.raises_used = 0
        self._checks = 0
        self.last_result = None

        # 기본 칩(앤티). 칩이 부족하면 남은 전부를 낸다.
        for seat in (0, 1):
            amount = min(self.cfg.ante, self.chips[seat])
            self.chips[seat] -= amount
            self.bets[seat] += amount
            self.pot += amount

        self.turn = self.first_player
        self.phase = Phase.BETTING

        self._log("round", f"라운드 {self.round_no} 시작 — 각자 기본 칩 {self.cfg.ante}개를 냈습니다.")
        self._log("turn", f"{self.names[self.turn]} 님의 차례입니다.", seat=self.turn)

    # ------------------------------------------------------------------ #
    # 베팅 계산
    # ------------------------------------------------------------------ #
    def to_call(self, seat: int) -> int:
        return max(0, self.bets[1 - seat] - self.bets[seat])

    def max_add(self, seat: int) -> int:
        """이번 턴에 추가로 낼 수 있는 최대 칩.

        내 보유 칩과, 상대가 따라올 수 있는 최대치 중 작은 쪽으로 제한한다.
        (사이드팟 개념을 두지 않기 위한 클램프)
        """
        opp = 1 - seat
        opponent_capacity = self.chips[opp] + self.bets[opp] - self.bets[seat]
        return max(0, min(self.chips[seat], opponent_capacity))

    def max_raise(self, seat: int) -> int:
        """to_call 을 낸 뒤 추가로 올릴 수 있는 최대 칩."""
        if self.raises_used >= self.cfg.max_raises:
            return 0
        return max(0, self.max_add(seat) - self.to_call(seat))

    def legal_actions(self, seat: int) -> List[str]:
        if self.phase != Phase.BETTING or self.turn != seat:
            return []
        actions = [Action.DIE.value, Action.CALL.value]
        if self.max_raise(seat) >= 1:
            actions.append(Action.BET.value)
        return actions

    # ------------------------------------------------------------------ #
    # 액션 적용
    # ------------------------------------------------------------------ #
    def apply_action(self, seat: int, action: str, amount: int = 0) -> None:
        if self.phase != Phase.BETTING:
            raise ActionError("지금은 베팅할 수 있는 상태가 아닙니다.")
        if seat != self.turn:
            raise ActionError("상대방의 차례입니다.")

        if action == Action.DIE.value:
            self._resolve_fold(seat)
        elif action == Action.CALL.value:
            self._do_call(seat)
        elif action == Action.BET.value:
            self._do_bet(seat, int(amount))
        else:
            raise ActionError("알 수 없는 액션입니다.")

    def _pay(self, seat: int, amount: int) -> None:
        amount = min(amount, self.chips[seat])
        self.chips[seat] -= amount
        self.bets[seat] += amount
        self.pot += amount
        self.stats["biggestPot"] = max(self.stats["biggestPot"], self.pot)

    def _do_call(self, seat: int) -> None:
        need = self.to_call(seat)
        if need == 0:
            # 낼 금액이 없으면 체크
            self._checks += 1
            self._log("check", f"{self.names[seat]} 님이 체크했습니다.", seat=seat)
            if self._checks >= 2:
                self._showdown()
            else:
                self._pass_turn()
            return

        self._pay(seat, need)
        self._checks = 0
        self._log("call", f"{self.names[seat]} 님이 {need}칩을 콜했습니다.", seat=seat, amount=need)
        self._showdown()

    def _do_bet(self, seat: int, raise_by: int) -> None:
        if self.raises_used >= self.cfg.max_raises:
            raise ActionError(f"이번 라운드 레이즈 한도({self.cfg.max_raises}회)를 모두 사용했습니다.")

        cap = self.max_raise(seat)
        if cap < 1:
            raise ActionError("더 이상 레이즈할 칩이 없습니다.")
        if raise_by < 1:
            raise ActionError("최소 1칩 이상 베팅해야 합니다.")
        if raise_by > cap:
            raise ActionError(f"최대 {cap}칩까지 베팅할 수 있습니다.")

        need = self.to_call(seat)
        total = need + raise_by
        self._pay(seat, total)
        self.raises_used += 1
        self._checks = 0

        all_in = self.chips[seat] == 0
        if need > 0:
            text = f"{self.names[seat]} 님이 {need}칩을 받고 {raise_by}칩을 레이즈했습니다."
        else:
            text = f"{self.names[seat]} 님이 {raise_by}칩을 베팅했습니다."
        if all_in:
            text += " (올인!)"
        self._log("bet", text, seat=seat, amount=total, raiseBy=raise_by, allIn=all_in)
        self._pass_turn()

    def _pass_turn(self) -> None:
        self.turn = 1 - self.turn
        self._log("turn", f"{self.names[self.turn]} 님의 차례입니다.", seat=self.turn)

    # ------------------------------------------------------------------ #
    # 정산
    # ------------------------------------------------------------------ #
    def _resolve_fold(self, folder: int) -> None:
        winner = 1 - folder
        won = self.pot
        self.chips[winner] += self.pot
        self.pot = 0
        self.stats["folds"][folder] += 1

        self._log("die", f"{self.names[folder]} 님이 다이했습니다.", seat=folder)

        # 10 카드 다이 벌칙: 팟 소유권 이전에 더해 10칩을 별도로 지불한다.
        penalty = 0
        if self.cards[folder] == self.cfg.penalty_card:
            penalty = min(self.cfg.penalty_chips, self.chips[folder])
            self.chips[folder] -= penalty
            self.chips[winner] += penalty
            self.stats["penalties"][folder] += penalty
            card_name = (
                f"{self.cfg.penalty_card} 카드" if self.cfg.show_counting else "최대 카드"
            )
            self._log(
                "penalty",
                f"벌칙! {self.names[folder]} 님이 {card_name}를 들고 다이하여 "
                f"{penalty}칩을 추가로 지불했습니다.",
                seat=folder,
                amount=penalty,
            )

        self._log("result", f"{self.names[winner]} 님이 {won}칩을 가져갑니다.", seat=winner, amount=won)

        # 관측 기록: 각자 상대 카드는 이번 라운드 내내 보고 있었다.
        self.seen[0][self.cards[1]] += 1
        self.seen[1][self.cards[0]] += 1

        # 다이로 끝난 라운드는 양측 카드 비공개.
        # 단 10 벌칙이 발동하면 칩이 실제로 오가면서 정체가 이미 드러나므로,
        # 해당 카드만 공개한다. (다이한 쪽은 그제야 자기 카드를 알게 된다)
        cards: List[Optional[int]] = [None, None]
        if penalty > 0:
            cards[folder] = self.cards[folder]
            self.seen[folder][self.cfg.penalty_card] += 1

        self.last_result = {
            "type": "fold",
            "winner": winner,
            "folder": folder,
            "potWon": won,
            "penalty": penalty,
            "revealed": False,          # 쇼다운으로 양측이 공개된 라운드인지
            "penaltyRevealed": penalty > 0,
            "cards": cards,
            "draw": False,
        }
        self.first_player = winner
        self._end_round()

    def _showdown(self) -> None:
        a, b = self.cards[0], self.cards[1]
        assert a is not None and b is not None

        # 쇼다운이면 양쪽 모두 두 장을 다 알게 된다
        for seat in (0, 1):
            self.seen[seat][a] += 1
            self.seen[seat][b] += 1
        self.stats["showdowns"] += 1

        if self.cfg.show_counting:
            text = f"쇼다운! {self.names[0]}: {a}  vs  {self.names[1]}: {b}"
        else:
            # 카운팅을 끄면 기록에 숫자를 남기지 않는다. 카드는 화면에서 잠깐 보고 외워야 한다.
            text = "쇼다운! 카드를 공개합니다."
        self._log("showdown", text)

        if a == b:
            self._log(
                "result",
                f"무승부입니다. 팟 {self.pot}칩이 다음 라운드로 이월됩니다.",
                amount=self.pot,
            )
            self.last_result = {
                "type": "showdown",
                "winner": None,
                "folder": None,
                "potWon": 0,
                "penalty": 0,
                "revealed": True,
                "cards": [a, b],
                "draw": True,
                "carryover": self.pot,
            }
            # 팟은 그대로 유지(이월), 선(先)도 유지
        else:
            winner = 0 if a > b else 1
            won = self.pot
            self.chips[winner] += self.pot
            self.pot = 0
            self._log("result", f"{self.names[winner]} 님이 {won}칩을 가져갑니다.", seat=winner, amount=won)
            self.last_result = {
                "type": "showdown",
                "winner": winner,
                "folder": None,
                "potWon": won,
                "penalty": 0,
                "revealed": True,
                "cards": [a, b],
                "draw": False,
            }
            self.first_player = winner

        self._end_round()

    def _end_round(self) -> None:
        self.stats["peakChips"] = [
            max(self.stats["peakChips"][0], self.chips[0]),
            max(self.stats["peakChips"][1], self.chips[1]),
        ]
        self.cards = [None, None]
        self.bets = [0, 0]
        self.phase = Phase.ROUND_END
        self._check_game_over()

    def _check_game_over(self) -> None:
        # 팟이 이월된 상태(무승부)라면 칩이 0이어도 계속 진행한다.
        if self.pot > 0:
            return
        if self.chips[0] <= 0 and self.chips[1] <= 0:
            self.phase = Phase.GAME_OVER
            self.winner = None
            self._log("gameover", "양측 모두 칩을 모두 소진했습니다. 무승부입니다.")
            return
        for seat in (0, 1):
            if self.chips[seat] <= 0:
                self.winner = 1 - seat
                self.phase = Phase.GAME_OVER
                self._log(
                    "gameover",
                    f"{self.names[self.winner]} 님이 상대의 칩을 모두 획득하여 최종 승리했습니다!",
                    seat=self.winner,
                )
                return

    def forfeit(self, seat: int, reason: str = "연결이 끊겼습니다") -> None:
        """몰수패 처리 (연결 끊김 / 나가기)."""
        if self.phase == Phase.GAME_OVER:
            return
        self.winner = 1 - seat
        self.phase = Phase.GAME_OVER
        self._log("gameover", f"{self.names[seat]} 님이 {reason}. {self.names[self.winner]} 님의 승리입니다.", seat=seat)

    # ------------------------------------------------------------------ #
    # 직렬화 (좌석별 개인화)
    # ------------------------------------------------------------------ #
    def unseen_counts(self, seat: int, include_current: bool = True) -> Dict[int, int]:
        """`seat` 관점에서 아직 정체를 모르는 카드의 분포.

        전체 20장에서 그 좌석이 지금까지 본 카드를 뺀다.
        `include_current` 가 True 면 지금 눈앞에 보이는 상대 카드까지 뺀다.
        결과는 그 좌석의 "내 카드" 사전확률 분포로 그대로 쓸 수 있다.

        AI 가 상대의 관점을 추정할 때는 `include_current=False` 로 불러야 한다.
        진행 중인 라운드에서 상대가 보고 있는 카드는 AI 자신의 카드인데,
        그건 AI 가 알아서는 안 되는 정보이기 때문이다.
        """
        counts = dict(FULL_COUNTS)
        for value, n in self.seen[seat].items():
            counts[value] = max(0, counts[value] - n)
        if include_current and self.phase == Phase.BETTING:
            opponent_card = self.cards[1 - seat]
            if opponent_card is not None:
                counts[opponent_card] = max(0, counts[opponent_card] - 1)
        return counts

    def view(self, seat: int, deadline: Optional[float] = None) -> Dict[str, Any]:
        """seat 번 플레이어에게 보낼 상태.

        핵심: 자기 카드 값은 절대 담기지 않는다. (쇼다운으로 공개된 경우만 예외)
        """
        opp = 1 - seat

        # 인디언 포커: 상대 카드는 보이고, 내 카드는 안 보인다.
        # 라운드가 끝난 뒤에는 last_result 가 공개하기로 한 카드만 내려간다.
        # (쇼다운은 양쪽 전부, 10 벌칙 다이는 벌칙을 문 쪽만, 그 외 다이는 없음)
        opponent_card: Optional[int] = None
        my_card: Optional[int] = None
        if self.phase == Phase.BETTING:
            opponent_card = self.cards[opp]
        elif self.last_result:
            cards = self.last_result["cards"]
            my_card, opponent_card = cards[seat], cards[opp]

        my_turn = self.phase == Phase.BETTING and self.turn == seat

        return {
            "phase": self.phase.value,
            "roundNo": self.round_no,
            "you": seat,
            "names": self.names,
            "chips": self.chips,
            "bets": self.bets,
            "pot": self.pot,
            "turn": self.turn if self.phase == Phase.BETTING else None,
            "isMyTurn": my_turn,
            "firstPlayer": self.first_player,
            "myCard": my_card,
            "opponentCard": opponent_card,
            "toCall": self.to_call(seat),
            "minRaise": 1,
            "maxRaise": self.max_raise(seat),
            "raisesUsed": self.raises_used,
            "maxRaises": self.cfg.max_raises,
            "legalActions": self.legal_actions(seat),
            # 카운팅을 끄면 아예 내려보내지 않는다. 화면에서만 가리면
            # 개발자 도구로 볼 수 있어서 끄는 의미가 없다.
            "showCounting": self.cfg.show_counting,
            "deckRemaining": len(self.deck) if self.cfg.show_counting else None,
            "unseenCounts": (
                {str(k): v for k, v in sorted(self.unseen_counts(seat).items())}
                if self.cfg.show_counting
                else None
            ),
            "lastResult": self.last_result,
            "winner": self.winner,
            "log": self.log[-40:],
            "stats": self.stats,
            "config": self.cfg.to_dict(),
            "deadline": deadline,
        }

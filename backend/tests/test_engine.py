"""엔진 룰 유닛 테스트.

실행:  cd backend && pytest -q
"""

import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from game.engine import Action, ActionError, GameConfig, GameEngine, Phase  # noqa: E402


def make_engine(**kwargs) -> GameEngine:
    cfg = GameConfig(**kwargs)
    return GameEngine(cfg, names=("A", "B"), seed=42)


def start(engine: GameEngine, card_a: int, card_b: int) -> None:
    """라운드를 시작하고 카드를 강제로 지정한다."""
    engine.start_round()
    engine.cards = [card_a, card_b]


# ---------------------------------------------------------------------- #
# 기본 세팅
# ---------------------------------------------------------------------- #
def test_deck_has_twenty_cards():
    engine = make_engine()
    assert len(engine.deck) == 20
    assert sorted(engine.deck) == sorted([n for n in range(1, 11) for _ in range(2)])


def test_ante_is_collected():
    engine = make_engine(start_chips=20, ante=1)
    engine.start_round()
    assert engine.pot == 2
    assert engine.chips == [19, 19]
    assert engine.bets == [1, 1]


# ---------------------------------------------------------------------- #
# 10 카드 다이 벌칙
# ---------------------------------------------------------------------- #
def test_ten_fold_penalty_is_paid_on_top_of_pot():
    engine = make_engine(start_chips=20, ante=1)
    start(engine, card_a=10, card_b=3)
    engine.turn = 0

    # A(10 보유)가 다이 → 팟 2칩은 B에게, 추가로 10칩 벌칙까지
    engine.apply_action(0, Action.DIE.value)

    assert engine.chips[0] == 20 - 1 - 10   # 앤티 1 + 벌칙 10
    assert engine.chips[1] == 20 - 1 + 2 + 10
    assert engine.pot == 0
    assert engine.last_result["penalty"] == 10
    assert sum(engine.chips) == 40


def test_no_penalty_when_folding_without_ten():
    engine = make_engine(start_chips=20, ante=1)
    start(engine, card_a=9, card_b=3)
    engine.turn = 0
    engine.apply_action(0, Action.DIE.value)

    assert engine.last_result["penalty"] == 0
    assert engine.chips == [19, 21]


def test_penalty_capped_by_remaining_chips():
    engine = make_engine(start_chips=4, ante=1)
    start(engine, card_a=10, card_b=1)
    engine.turn = 0
    engine.apply_action(0, Action.DIE.value)

    # 앤티 후 3칩 → 벌칙은 3칩까지만
    assert engine.chips[0] == 0
    assert engine.last_result["penalty"] == 3
    assert engine.phase == Phase.GAME_OVER
    assert engine.winner == 1


def test_folded_cards_stay_hidden():
    engine = make_engine()
    start(engine, card_a=9, card_b=3)
    engine.turn = 0
    engine.apply_action(0, Action.DIE.value)

    assert engine.last_result["revealed"] is False
    assert engine.last_result["cards"] == [None, None]


def test_ten_penalty_reveals_only_the_folded_card():
    """벌칙으로 정체가 드러난 10만 공개하고, 상대 카드는 계속 숨긴다."""
    engine = make_engine()
    start(engine, card_a=10, card_b=3)
    engine.turn = 0
    engine.apply_action(0, Action.DIE.value)

    result = engine.last_result
    assert result["penalty"] == 10
    assert result["penaltyRevealed"] is True
    assert result["revealed"] is False        # 쇼다운은 아니다
    assert result["cards"] == [10, None]      # 벌칙을 문 쪽만 공개

    # 양쪽 화면에서 실제로 10만 보이는지 확인
    v0 = engine.view(0)
    assert v0["myCard"] == 10 and v0["opponentCard"] is None
    v1 = engine.view(1)
    assert v1["myCard"] is None and v1["opponentCard"] == 10


# ---------------------------------------------------------------------- #
# 좌석별 관측 기록 (카드 카운팅)
# ---------------------------------------------------------------------- #
def test_each_seat_records_the_opponent_card_even_on_fold():
    """다이로 끝나도 각자 '눈으로 본' 상대 카드는 기억한다."""
    engine = make_engine()
    start(engine, card_a=9, card_b=3)
    engine.turn = 0
    engine.apply_action(0, Action.DIE.value)

    # 0번은 상대의 3을, 1번은 상대의 9를 봤다. 자기 카드는 여전히 모른다.
    assert engine.seen[0] == {3: 1}
    assert engine.seen[1] == {9: 1}


def test_ten_penalty_teaches_the_folder_their_own_card():
    engine = make_engine()
    start(engine, card_a=10, card_b=3)
    engine.turn = 0
    engine.apply_action(0, Action.DIE.value)

    # 0번: 상대의 3 + 벌칙으로 드러난 자기 10
    assert engine.seen[0] == {3: 1, 10: 1}
    # 1번: 상대의 10 (원래 보고 있었다)
    assert engine.seen[1] == {10: 1}


def test_showdown_teaches_both_cards_to_both_seats():
    engine = make_engine()
    start(engine, card_a=4, card_b=9)
    engine.turn = 0
    engine.apply_action(0, Action.CALL.value)
    engine.apply_action(1, Action.CALL.value)

    assert engine.seen[0] == {4: 1, 9: 1}
    assert engine.seen[1] == {4: 1, 9: 1}


def test_unseen_counts_are_per_seat():
    engine = make_engine()
    engine.seen[0].update([7, 7, 2])
    engine.seen[1].update([1])
    engine.cards = [5, 3]
    engine.phase = Phase.BETTING

    # 0번 관점: 본 카드 3장 + 눈앞의 상대 카드(3) 제외
    counts0 = engine.unseen_counts(0)
    assert counts0[7] == 0 and counts0[2] == 1 and counts0[3] == 1
    assert sum(counts0.values()) == 20 - 3 - 1

    # 1번 관점: 본 카드 1장 + 눈앞의 상대 카드(5) 제외
    counts1 = engine.unseen_counts(1)
    assert counts1[1] == 1 and counts1[5] == 1
    assert sum(counts1.values()) == 20 - 1 - 1

    # include_current=False 면 진행 중인 라운드는 빼지 않는다
    assert sum(engine.unseen_counts(1, include_current=False).values()) == 20 - 1


def test_reshuffle_clears_both_seats():
    engine = make_engine(start_chips=500)
    engine.seen[0].update([1, 2])
    engine.seen[1].update([3])
    engine.deck = [4]
    engine.start_round()
    assert sum(engine.seen[0].values()) == 0
    assert sum(engine.seen[1].values()) == 0


# ---------------------------------------------------------------------- #
# 카운팅 공개 / 비공개
# ---------------------------------------------------------------------- #
def test_counting_data_is_withheld_when_disabled():
    engine = make_engine(show_counting=False)
    start(engine, card_a=4, card_b=9)

    view = engine.view(0)
    assert view["showCounting"] is False
    assert view["unseenCounts"] is None
    assert view["deckRemaining"] is None


def test_log_hides_card_numbers_when_counting_disabled():
    engine = make_engine(show_counting=False)
    start(engine, card_a=4, card_b=9)
    engine.turn = 0
    engine.apply_action(0, Action.CALL.value)
    engine.apply_action(1, Action.CALL.value)

    texts = " ".join(entry["text"] for entry in engine.log)
    assert "쇼다운" in texts
    assert "4" not in texts and "9" not in texts   # 카드 숫자가 남지 않는다
    assert "(20장)" not in texts                    # 덱 장수도 숨긴다


def test_log_shows_card_numbers_when_counting_enabled():
    engine = make_engine(show_counting=True)
    start(engine, card_a=4, card_b=9)
    engine.turn = 0
    engine.apply_action(0, Action.CALL.value)
    engine.apply_action(1, Action.CALL.value)

    showdown = next(e for e in engine.log if e["kind"] == "showdown")
    assert "4" in showdown["text"] and "9" in showdown["text"]


def test_penalty_log_masks_the_card_name_when_counting_disabled():
    engine = make_engine(show_counting=False)
    start(engine, card_a=10, card_b=3)
    engine.turn = 0
    engine.apply_action(0, Action.DIE.value)

    penalty_log = next(e for e in engine.log if e["kind"] == "penalty")
    assert "최대 카드" in penalty_log["text"]
    assert "10 카드" not in penalty_log["text"]


# ---------------------------------------------------------------------- #
# 로그 일련번호
# ---------------------------------------------------------------------- #
def test_log_ids_keep_increasing_after_trimming():
    """로그를 잘라내도 id 는 되돌아가지 않아야 한다.

    클라이언트가 '새 로그'를 판별하는 기준이라, 값이 고정되면
    효과음 같은 파생 동작이 전부 멎는다.
    """
    engine = make_engine()
    for i in range(400):
        engine.note(f"메시지 {i}")

    ids = [entry["id"] for entry in engine.log]
    assert len(engine.log) == 200          # 잘라내기는 동작한다
    assert ids == sorted(ids)              # 단조 증가
    assert len(set(ids)) == len(ids)       # 중복 없음
    assert ids[-1] > 200


# ---------------------------------------------------------------------- #
# 쇼다운 / 무승부 이월
# ---------------------------------------------------------------------- #
def test_showdown_higher_card_wins():
    engine = make_engine(start_chips=20, ante=1)
    start(engine, card_a=8, card_b=5)
    engine.turn = 0
    engine.apply_action(0, Action.BET.value, 3)   # A: 3칩 베팅
    engine.apply_action(1, Action.CALL.value)     # B: 콜 → 쇼다운

    assert engine.last_result["draw"] is False
    assert engine.last_result["winner"] == 0
    assert engine.chips[0] == 20 - 1 - 3 + 8
    assert engine.chips[1] == 20 - 1 - 3
    assert engine.pot == 0


def test_draw_carries_pot_to_next_round():
    engine = make_engine(start_chips=20, ante=1)
    start(engine, card_a=7, card_b=7)
    engine.turn = 0
    engine.apply_action(0, Action.BET.value, 2)
    engine.apply_action(1, Action.CALL.value)

    assert engine.last_result["draw"] is True
    assert engine.pot == 6           # 앤티 2 + 각 2칩
    assert engine.chips == [17, 17]

    engine.start_round()
    assert engine.pot == 8           # 이월된 6 + 새 앤티 2
    assert engine.chips == [16, 16]


def test_showdown_reveals_cards():
    engine = make_engine()
    start(engine, card_a=4, card_b=9)
    engine.turn = 0
    engine.apply_action(0, Action.CALL.value)   # 체크
    engine.apply_action(1, Action.CALL.value)   # 체크 → 쇼다운

    assert engine.last_result["revealed"] is True
    assert engine.last_result["cards"] == [4, 9]


# ---------------------------------------------------------------------- #
# 베팅 상한 / 레이즈 제한
# ---------------------------------------------------------------------- #
def test_bet_is_clamped_by_opponent_stack():
    engine = make_engine(start_chips=20, ante=1)
    engine.start_round()
    engine.chips = [19, 5]   # B는 5칩만 보유

    # A가 추가로 낼 수 있는 최대치는 상대가 따라올 수 있는 5칩
    assert engine.max_add(0) == 5
    with pytest.raises(ActionError):
        engine.apply_action(0, Action.BET.value, 6)


def test_raise_limit_enforced():
    engine = make_engine(start_chips=100, ante=1, max_raises=4)
    start(engine, card_a=6, card_b=6)
    engine.turn = 0
    for i in range(4):
        engine.apply_action(engine.turn, Action.BET.value, 1)
    assert engine.raises_used == 4
    assert Action.BET.value not in engine.legal_actions(engine.turn)
    with pytest.raises(ActionError):
        engine.apply_action(engine.turn, Action.BET.value, 1)


def test_check_check_goes_to_showdown():
    engine = make_engine()
    start(engine, card_a=2, card_b=3)
    engine.turn = 0
    engine.apply_action(0, Action.CALL.value)
    assert engine.phase == Phase.BETTING
    engine.apply_action(1, Action.CALL.value)
    assert engine.phase in (Phase.ROUND_END, Phase.GAME_OVER)


# ---------------------------------------------------------------------- #
# 덱 / 카운팅
# ---------------------------------------------------------------------- #
def test_reshuffle_when_deck_below_two():
    engine = make_engine(start_chips=500, ante=1)
    engine.deck = [3]
    engine.start_round()
    assert len(engine.deck) == 18          # 리셔플 20장 - 2장 배분


# ---------------------------------------------------------------------- #
# 카드 가시성 (치팅 방지)
# ---------------------------------------------------------------------- #
def test_view_never_leaks_own_card_during_betting():
    engine = make_engine()
    start(engine, card_a=10, card_b=1)

    v0 = engine.view(0)
    assert v0["myCard"] is None          # 내 카드는 절대 안 보인다
    assert v0["opponentCard"] == 1       # 상대 카드는 보인다

    v1 = engine.view(1)
    assert v1["myCard"] is None
    assert v1["opponentCard"] == 10


def test_view_reveals_cards_after_showdown():
    engine = make_engine()
    start(engine, card_a=10, card_b=1)
    engine.turn = 0
    engine.apply_action(0, Action.CALL.value)
    engine.apply_action(1, Action.CALL.value)

    v0 = engine.view(0)
    assert v0["myCard"] == 10
    assert v0["opponentCard"] == 1


# ---------------------------------------------------------------------- #
# 종료 조건
# ---------------------------------------------------------------------- #
def test_game_over_when_a_player_runs_out():
    engine = make_engine(start_chips=3, ante=1)
    start(engine, card_a=9, card_b=2)
    engine.turn = 0
    engine.apply_action(0, Action.BET.value, 2)   # A 올인
    engine.apply_action(1, Action.CALL.value)     # B 올인 콜 → A 승

    assert engine.phase == Phase.GAME_OVER
    assert engine.winner == 0
    assert engine.chips == [6, 0]


def test_chip_total_is_conserved():
    """어떤 경로로 끝나든 총 칩 수는 보존되어야 한다."""
    import random

    for seed in range(30):
        rng = random.Random(seed)
        engine = GameEngine(GameConfig(start_chips=20), names=("A", "B"), seed=seed)
        engine.start_round()
        guard = 0
        while engine.phase != Phase.GAME_OVER and guard < 2000:
            guard += 1
            if engine.phase == Phase.ROUND_END:
                engine.start_round()
                continue
            seat = engine.turn
            options = engine.legal_actions(seat)
            action = rng.choice(options)
            amount = rng.randint(1, engine.max_raise(seat)) if action == Action.BET.value else 0
            engine.apply_action(seat, action, amount)
            assert sum(engine.chips) + engine.pot == 40, f"seed={seed}"
        assert sum(engine.chips) == 40

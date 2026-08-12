"""세션 / 방 관리 계층.

싱글과 멀티 모두 동일한 `GameSession` 을 쓴다.
차이는 좌석 1번이 사람이냐(멀티) 봇이냐(싱글) 뿐이며,
룰 판정은 전부 `game.engine.GameEngine` 이 담당한다.
"""

from __future__ import annotations

import asyncio
import logging
import os
import random
import secrets
import time
from dataclasses import dataclass
from typing import Any, Dict, List, Optional

from fastapi import WebSocket

from ai import BaseBot, create_bot
from game.engine import Action, ActionError, GameConfig, GameEngine, Phase

log = logging.getLogger("indian-poker")

ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # 혼동되는 I/O/0/1 제외
ROOM_CODE_LENGTH = 6

ROUND_BREAK_SECONDS = float(os.getenv("ROUND_BREAK_SECONDS", "3"))  # 라운드 결과 표시 시간
DISCONNECT_GRACE_SECONDS = 60.0    # 재접속 유예
ROOM_IDLE_TTL_SECONDS = 60 * 60    # 빈 방 정리 기준

# AI 가 "생각하는" 시간의 배율. 0 이면 즉답한다.
# 자동화 테스트에서 AI_THINK_SCALE=0 으로 두면 한 판을 순식간에 돌릴 수 있다.
AI_THINK_SCALE = max(0.0, float(os.getenv("AI_THINK_SCALE", "1")))


def new_room_code() -> str:
    return "".join(secrets.choice(ROOM_CODE_ALPHABET) for _ in range(ROOM_CODE_LENGTH))


@dataclass
class Seat:
    index: int
    name: str = "플레이어"
    player_id: Optional[str] = None
    ws: Optional[WebSocket] = None
    is_bot: bool = False
    connected: bool = False
    wants_rematch: bool = False
    grace_task: Optional[asyncio.Task] = None

    @property
    def occupied(self) -> bool:
        return self.player_id is not None or self.is_bot


class GameSession:
    def __init__(
        self,
        room_id: str,
        mode: str = "multi",
        config: Optional[GameConfig] = None,
        difficulty: str = "normal",
    ) -> None:
        self.room_id = room_id
        self.mode = mode  # "single" | "multi"
        self.difficulty = difficulty
        self.config = config or GameConfig()
        self.created_at = time.time()
        self.last_active = time.time()

        self.seats: List[Seat] = [Seat(0), Seat(1)]
        self.engine = GameEngine(self.config, names=("플레이어 1", "플레이어 2"))
        self.bot: Optional[BaseBot] = None
        self.deadline: Optional[float] = None
        self.closed = False

        self._lock = asyncio.Lock()
        self._pending: Optional[asyncio.Task] = None

        if mode == "single":
            self.bot = create_bot(difficulty, seat=1, rng=random.Random())
            self.seats[1].is_bot = True
            self.seats[1].connected = True
            self.seats[1].name = f"AI ({self.bot.label})"
            self.engine.names[1] = self.seats[1].name

    # ------------------------------------------------------------------ #
    # 좌석
    # ------------------------------------------------------------------ #
    def find_seat(self, player_id: str) -> Optional[Seat]:
        for seat in self.seats:
            if seat.player_id == player_id:
                return seat
        return None

    def open_seat(self) -> Optional[Seat]:
        for seat in self.seats:
            if not seat.occupied:
                return seat
        return None

    @property
    def human_seats(self) -> List[Seat]:
        return [s for s in self.seats if not s.is_bot]

    @property
    def is_full(self) -> bool:
        return all(s.occupied for s in self.seats)

    @property
    def everyone_present(self) -> bool:
        return all(s.occupied and s.connected for s in self.seats)

    # ------------------------------------------------------------------ #
    # 접속 / 해제
    # ------------------------------------------------------------------ #
    async def attach(self, ws: WebSocket, player_id: str, name: str) -> Seat:
        seat = self.find_seat(player_id)
        if seat is None:
            seat = self.open_seat()
            if seat is None:
                raise ActionError("이미 두 명이 참가 중인 방입니다.")
            seat.player_id = player_id
            seat.name = (name or f"플레이어 {seat.index + 1}").strip()[:16]
            self.engine.names[seat.index] = seat.name
        else:
            # 재접속
            if seat.grace_task and not seat.grace_task.done():
                seat.grace_task.cancel()
            seat.grace_task = None
            self.engine.note(f"{seat.name} 님이 다시 접속했습니다.", seat=seat.index)

        if seat.ws is not None and seat.ws is not ws:
            try:
                await seat.ws.close(code=4000)
            except Exception:  # noqa: BLE001 - 이미 끊긴 소켓
                pass

        seat.ws = ws
        seat.connected = True
        self.last_active = time.time()
        return seat

    async def detach(self, seat: Seat) -> None:
        seat.connected = False
        seat.ws = None
        self.last_active = time.time()

        if self.engine.phase == Phase.GAME_OVER or self.closed:
            await self.broadcast()
            return

        if self.mode == "single":
            # 싱글은 상태를 유지할 이유가 없다. 세션 정리는 매니저가 한다.
            self.closed = True
            self._cancel_pending()
            return

        self.engine.note(
            f"{seat.name} 님의 연결이 끊겼습니다. "
            f"{int(DISCONNECT_GRACE_SECONDS)}초 안에 돌아오지 않으면 몰수패 처리됩니다.",
            seat=seat.index,
        )
        await self.broadcast()
        seat.grace_task = asyncio.create_task(self._grace_timer(seat))

    async def _grace_timer(self, seat: Seat) -> None:
        try:
            await asyncio.sleep(DISCONNECT_GRACE_SECONDS)
        except asyncio.CancelledError:
            return
        if seat.connected or self.engine.phase == Phase.GAME_OVER:
            return
        self._cancel_pending()
        self.engine.forfeit(seat.index, "제한 시간 안에 재접속하지 않았습니다")
        await self.broadcast()

    # ------------------------------------------------------------------ #
    # 전송
    # ------------------------------------------------------------------ #
    def payload_for(self, seat: Seat) -> Dict[str, Any]:
        state = self.engine.view(seat.index, deadline=self.deadline)
        state.update(
            {
                "roomId": self.room_id,
                "mode": self.mode,
                "difficulty": self.difficulty if self.mode == "single" else None,
                # AI 성격은 게임이 끝난 뒤에만 알려준다. 진행 중에 알면 심리전이 깨진다.
                "opponentPersona": (
                    self.bot.persona_info()
                    if self.bot is not None and self.engine.phase == Phase.GAME_OVER
                    else None
                ),
                "serverTime": time.time(),
                "seats": [
                    {
                        "index": s.index,
                        "name": s.name,
                        "occupied": s.occupied,
                        "connected": s.connected,
                        "isBot": s.is_bot,
                        "wantsRematch": s.wants_rematch,
                    }
                    for s in self.seats
                ],
            }
        )
        return {"type": "state", "state": state}

    async def send_to(self, seat: Seat, message: Dict[str, Any]) -> None:
        if seat.ws is None or not seat.connected:
            return
        try:
            await seat.ws.send_json(message)
        except Exception:  # noqa: BLE001 - 전송 중 끊김
            seat.connected = False

    async def broadcast(self) -> None:
        await asyncio.gather(
            *(self.send_to(s, self.payload_for(s)) for s in self.seats if not s.is_bot),
            return_exceptions=True,
        )

    async def send_error(self, seat: Seat, message: str) -> None:
        await self.send_to(seat, {"type": "error", "message": message})

    # ------------------------------------------------------------------ #
    # 진행
    # ------------------------------------------------------------------ #
    def _cancel_pending(self) -> None:
        if self._pending and not self._pending.done():
            self._pending.cancel()
        self._pending = None
        self.deadline = None

    async def maybe_start(self) -> None:
        """참가자가 모두 모이면 게임을 시작한다."""
        if self.engine.phase != Phase.WAITING:
            await self.broadcast()
            return
        if not self.everyone_present:
            await self.broadcast()
            return
        self.engine.start_round()
        await self.advance()

    async def advance(self) -> None:
        """현재 국면에 맞는 다음 동작을 예약한다."""
        self._cancel_pending()
        phase = self.engine.phase

        if phase == Phase.GAME_OVER:
            await self.broadcast()
            return

        if phase == Phase.ROUND_END:
            await self.broadcast()
            self._pending = asyncio.create_task(self._delayed(ROUND_BREAK_SECONDS, self._next_round))
            return

        if phase == Phase.BETTING:
            turn_seat = self.seats[self.engine.turn]
            if turn_seat.is_bot:
                self.deadline = None
                await self.broadcast()
                delay = (self.bot.think_time() if self.bot else 1.0) * AI_THINK_SCALE
                self._pending = asyncio.create_task(self._delayed(delay, self._bot_move))
            else:
                self.deadline = time.time() + self.config.turn_seconds
                await self.broadcast()
                self._pending = asyncio.create_task(
                    self._delayed(self.config.turn_seconds + 0.5, self._turn_timeout)
                )
            return

        await self.broadcast()

    async def _delayed(self, delay: float, coro_fn) -> None:
        try:
            await asyncio.sleep(delay)
        except asyncio.CancelledError:
            return
        # 아래 coro_fn 안에서 advance() 가 다시 _cancel_pending() 을 부르는데,
        # 그때 자기 자신을 취소해 버리지 않도록 예약 슬롯을 먼저 비운다.
        if self._pending is asyncio.current_task():
            self._pending = None
        try:
            async with self._lock:
                await coro_fn()
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001
            log.exception("세션 %s 지연 작업 실패", self.room_id)

    async def _next_round(self) -> None:
        if self.closed or self.engine.phase != Phase.ROUND_END:
            return
        self.engine.start_round()
        await self.advance()

    async def _bot_move(self) -> None:
        if self.closed or self.engine.phase != Phase.BETTING or not self.bot:
            return
        if not self.seats[self.engine.turn].is_bot:
            return
        try:
            action, amount = self.bot.decide(self.engine)
            self.engine.apply_action(self.bot.seat, action, amount)
        except ActionError:
            # 방어적 폴백: 무조건 합법인 콜/체크
            self.engine.apply_action(self.bot.seat, Action.CALL.value, 0)
        if self.engine.phase == Phase.ROUND_END:
            self.bot.on_round_end(self.engine)
        await self.advance()

    async def _turn_timeout(self) -> None:
        if self.closed or self.engine.phase != Phase.BETTING:
            return
        seat_index = self.engine.turn
        seat = self.seats[seat_index]
        if seat.is_bot:
            return
        # 낼 금액이 없으면 체크(무료)가 항상 유리하므로 체크, 아니면 다이.
        if self.engine.to_call(seat_index) == 0:
            self.engine.note(f"{seat.name} 님의 시간이 초과되어 자동 체크되었습니다.", seat=seat_index)
            self.engine.apply_action(seat_index, Action.CALL.value, 0)
        else:
            self.engine.note(f"{seat.name} 님의 시간이 초과되어 자동 다이 처리됩니다.", seat=seat_index)
            self.engine.apply_action(seat_index, Action.DIE.value, 0)
        await self.advance()

    # ------------------------------------------------------------------ #
    # 클라이언트 메시지
    # ------------------------------------------------------------------ #
    async def handle_action(self, seat: Seat, action: str, amount: int) -> None:
        async with self._lock:
            if self.engine.phase != Phase.BETTING:
                # 이미 국면이 넘어간 뒤 도착한 액션(더블 클릭, 타임아웃과의 경합 등).
                # 오류 토스트를 띄우는 대신 조용히 최신 상태로 재동기화한다.
                await self.send_to(seat, self.payload_for(seat))
                return
            if self.engine.turn != seat.index:
                await self.send_error(seat, "상대방의 차례입니다.")
                return

            was_facing_bet = self.engine.to_call(seat.index) > 0
            try:
                self.engine.apply_action(seat.index, action, amount)
            except ActionError as exc:
                await self.send_error(seat, str(exc))
                await self.broadcast()
                return

            if self.bot is not None:
                self.bot.observe(action, was_facing_bet)
                if self.engine.phase == Phase.ROUND_END:
                    self.bot.on_round_end(self.engine)

            self.last_active = time.time()
            await self.advance()

    async def handle_rematch(self, seat: Seat) -> None:
        async with self._lock:
            if self.engine.phase != Phase.GAME_OVER:
                await self.send_error(seat, "게임이 아직 끝나지 않았습니다.")
                return
            seat.wants_rematch = True
            humans = self.human_seats
            if all(s.wants_rematch for s in humans):
                self._reset()
                await self.maybe_start()
            else:
                self.engine.note(f"{seat.name} 님이 재대결을 신청했습니다. 상대를 기다리는 중입니다.", seat=seat.index)
                await self.broadcast()

    def _reset(self) -> None:
        self._cancel_pending()
        names = (self.seats[0].name, self.seats[1].name)
        self.engine = GameEngine(self.config, names=names)
        for s in self.seats:
            s.wants_rematch = False
        if self.mode == "single":
            self.bot = create_bot(self.difficulty, seat=1, rng=random.Random())

    async def handle_leave(self, seat: Seat) -> None:
        async with self._lock:
            if self.engine.phase not in (Phase.GAME_OVER, Phase.WAITING):
                self._cancel_pending()
                self.engine.forfeit(seat.index, "게임에서 나갔습니다")
            self.closed = self.mode == "single"
            await self.broadcast()


# ---------------------------------------------------------------------- #
class SessionManager:
    def __init__(self) -> None:
        self.sessions: Dict[str, GameSession] = {}

    def create_room(self, config: GameConfig) -> GameSession:
        self.cleanup()
        for _ in range(20):
            code = new_room_code()
            if code not in self.sessions:
                session = GameSession(code, mode="multi", config=config)
                self.sessions[code] = session
                return session
        raise RuntimeError("방 코드를 생성하지 못했습니다.")

    def create_single(self, config: GameConfig, difficulty: str) -> GameSession:
        self.cleanup()
        code = "S-" + new_room_code()
        session = GameSession(code, mode="single", config=config, difficulty=difficulty)
        self.sessions[code] = session
        return session

    def get(self, room_id: str) -> Optional[GameSession]:
        return self.sessions.get(room_id.upper() if not room_id.startswith("S-") else room_id)

    def drop(self, room_id: str) -> None:
        self.sessions.pop(room_id, None)

    def cleanup(self) -> None:
        now = time.time()
        stale = [
            rid
            for rid, s in self.sessions.items()
            if s.closed
            or (not any(seat.connected for seat in s.seats if not seat.is_bot)
                and now - s.last_active > ROOM_IDLE_TTL_SECONDS)
        ]
        for rid in stale:
            self.sessions.pop(rid, None)

    @property
    def stats(self) -> Dict[str, int]:
        return {
            "rooms": len(self.sessions),
            "multi": sum(1 for s in self.sessions.values() if s.mode == "multi"),
            "single": sum(1 for s in self.sessions.values() if s.mode == "single"),
        }


manager = SessionManager()

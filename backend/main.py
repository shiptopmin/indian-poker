"""인디언 포커 백엔드 (FastAPI + WebSocket).

- REST  : 방 생성 / 조회 / 헬스체크
- WS    : /ws/single         싱글 플레이 (Vs AI)
          /ws/game/{room_id} 실시간 2인 멀티플레이

권위 서버(authoritative server) 구조.
클라이언트는 액션만 보내고, 카드/칩/턴 판정은 전부 서버가 한다.
자기 카드 값은 쇼다운 전까지 절대 클라이언트로 전송되지 않는다.
"""

from __future__ import annotations

import logging
import os
from typing import Optional

from fastapi import FastAPI, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from ai import DIFFICULTIES
from game.engine import ActionError, GameConfig, Phase
from rooms import GameSession, Seat, manager

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"))
log = logging.getLogger("indian-poker")

app = FastAPI(title="Indian Poker API", version="1.0.0")

# ---------------------------------------------------------------------- #
# CORS — 배포 환경에서는 ALLOWED_ORIGINS 환경변수로 프론트 주소를 지정한다.
#   예) ALLOWED_ORIGINS=https://my-app.vercel.app,http://localhost:5173
# ---------------------------------------------------------------------- #
_raw_origins = os.getenv("ALLOWED_ORIGINS", "*").strip()
if _raw_origins == "*":
    allow_origins = ["*"]
    allow_origin_regex = None
else:
    allow_origins = [o.strip() for o in _raw_origins.split(",") if o.strip()]
    # Vercel 프리뷰 배포(*.vercel.app)도 함께 허용
    allow_origin_regex = os.getenv("ALLOWED_ORIGIN_REGEX") or r"https://.*\.vercel\.app"

app.add_middleware(
    CORSMiddleware,
    allow_origins=allow_origins,
    allow_origin_regex=allow_origin_regex,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------- #
# 스키마
# ---------------------------------------------------------------------- #
class RoomOptions(BaseModel):
    startChips: int = Field(default=20, ge=5, le=200)
    ante: int = Field(default=1, ge=1, le=10)
    maxRaises: int = Field(default=4, ge=1, le=10)
    turnSeconds: int = Field(default=30, ge=10, le=120)
    showCounting: bool = True

    def to_config(self) -> GameConfig:
        return GameConfig(
            start_chips=self.startChips,
            ante=self.ante,
            max_raises=self.maxRaises,
            turn_seconds=self.turnSeconds,
            show_counting=self.showCounting,
        )


# ---------------------------------------------------------------------- #
# REST
# ---------------------------------------------------------------------- #
@app.get("/")
def root():
    return {"service": "indian-poker", "status": "ok", "docs": "/docs"}


@app.get("/healthz")
def healthz():
    return {"ok": True, **manager.stats}


@app.post("/api/rooms")
def create_room(options: Optional[RoomOptions] = None):
    """방 만들기 → 6자리 방 코드 발급."""
    opts = options or RoomOptions()
    session = manager.create_room(opts.to_config())
    return {"roomId": session.room_id, "config": session.config.to_dict()}


@app.get("/api/rooms/{room_id}")
def get_room(room_id: str):
    session = manager.get(room_id)
    if session is None:
        return {"exists": False, "message": "존재하지 않는 방 코드입니다."}
    return {
        "exists": True,
        "roomId": session.room_id,
        "players": sum(1 for s in session.seats if s.occupied),
        "started": session.engine.phase != Phase.WAITING,
        "full": session.is_full and session.everyone_present,
        "config": session.config.to_dict(),
    }


@app.get("/api/difficulties")
def difficulties():
    return {
        "difficulties": [
            {"key": "easy", "label": "쉬움", "description": "거의 무작위로 플레이합니다. 블러프는 드뭅니다."},
            {"key": "normal", "label": "보통", "description": "상대 카드와 남은 덱을 계산해 손해 보는 판은 접습니다."},
            {"key": "genius", "label": "지니어스", "description": "카드 카운팅, 기대값 최적화, 블러프, 상대 성향 학습까지 수행합니다."},
        ]
    }


# ---------------------------------------------------------------------- #
# WebSocket 공통 루프
# ---------------------------------------------------------------------- #
async def _serve(session: GameSession, ws: WebSocket, seat: Seat) -> None:
    await session.send_to(seat, {"type": "joined", "seat": seat.index, "roomId": session.room_id})
    await session.maybe_start()

    try:
        while True:
            message = await ws.receive_json()
            mtype = message.get("type")

            if mtype == "action":
                action = str(message.get("action", ""))
                try:
                    amount = int(message.get("amount", 0) or 0)
                except (TypeError, ValueError):
                    amount = 0
                await session.handle_action(seat, action, amount)

            elif mtype == "rematch":
                await session.handle_rematch(seat)

            elif mtype == "leave":
                await session.handle_leave(seat)
                break

            elif mtype == "ping":
                await session.send_to(seat, {"type": "pong", "t": message.get("t")})

            elif mtype == "sync":
                await session.send_to(seat, session.payload_for(seat))

            else:
                await session.send_error(seat, "알 수 없는 요청입니다.")

    except WebSocketDisconnect:
        pass
    except Exception:  # noqa: BLE001
        log.exception("WS 처리 중 오류 (room=%s seat=%s)", session.room_id, seat.index)
    finally:
        await session.detach(seat)
        if session.mode == "single":
            manager.drop(session.room_id)
        manager.cleanup()


@app.websocket("/ws/single")
async def ws_single(
    ws: WebSocket,
    difficulty: str = Query("normal"),
    playerId: str = Query("guest"),
    name: str = Query("나"),
    startChips: int = Query(20, ge=5, le=200),
    ante: int = Query(1, ge=1, le=10),
    maxRaises: int = Query(4, ge=1, le=10),
    turnSeconds: int = Query(30, ge=10, le=120),
    showCounting: bool = Query(True),
):
    await ws.accept()

    if difficulty not in DIFFICULTIES:
        difficulty = "normal"

    config = GameConfig(
        start_chips=startChips,
        ante=ante,
        max_raises=maxRaises,
        turn_seconds=turnSeconds,
        show_counting=showCounting,
    )
    session = manager.create_single(config, difficulty)

    try:
        seat = await session.attach(ws, playerId, name)
    except ActionError as exc:
        await ws.send_json({"type": "error", "message": str(exc), "fatal": True})
        await ws.close()
        manager.drop(session.room_id)
        return

    await _serve(session, ws, seat)


@app.websocket("/ws/game/{room_id}")
async def ws_game(
    ws: WebSocket,
    room_id: str,
    playerId: str = Query(...),
    name: str = Query("플레이어"),
):
    await ws.accept()
    session = manager.get(room_id)

    if session is None or session.mode != "multi":
        await ws.send_json(
            {"type": "error", "message": "존재하지 않는 방입니다. 방 코드를 다시 확인해 주세요.", "fatal": True}
        )
        await ws.close()
        return

    try:
        seat = await session.attach(ws, playerId, name)
    except ActionError as exc:
        await ws.send_json({"type": "error", "message": str(exc), "fatal": True})
        await ws.close()
        return

    await _serve(session, ws, seat)


# ---------------------------------------------------------------------- #
# 로컬 실행: python main.py  (배포 시에는 Procfile / Dockerfile 의 uvicorn 사용)
# ---------------------------------------------------------------------- #
if __name__ == "__main__":
    import uvicorn

    port = int(os.getenv("PORT", "8000"))
    uvicorn.run("main:app", host="0.0.0.0", port=port, reload=bool(os.getenv("DEV")))

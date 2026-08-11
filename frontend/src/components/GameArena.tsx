import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Check,
  Copy,
  Layers,
  ListOrdered,
  Loader2,
  LogOut,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react'
import { useGameSounds, useMuted } from '../hooks/useSound'
import { useStore } from '../store'
import { DIFFICULTY_META, type GameState } from '../types'
import { ActionBar } from './ActionBar'
import { ActionLog } from './ActionLog'
import { ChipStack } from './ChipStack'
import { CountingPanel } from './CountingPanel'
import { EmptyCardSlot, PlayingCard } from './PlayingCard'
import { GameOverModal } from './GameOverModal'
import { ShowdownOverlay } from './ShowdownOverlay'
import { TurnTimer } from './TurnTimer'

export function GameArena() {
  const { state, status, act, rematch, leave, pendingRoomId } = useStore()
  const [showLog, setShowLog] = useState(false)
  const [muted, toggleMute] = useMuted()

  useGameSounds(state)

  if (!state) {
    return <ConnectingScreen status={status} roomId={pendingRoomId} onCancel={leave} />
  }

  const me = state.you
  const opp = 1 - me
  const oppSeat = state.seats[opp]
  const waiting = state.phase === 'WAITING'

  return (
    <div className="felt felt-vignette relative flex h-full flex-col overflow-hidden">
      {/* 상단 바 */}
      <header className="relative z-20 flex shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-black/30 px-3 py-2 backdrop-blur-sm">
        <div className="flex items-center gap-2 text-xs">
          {state.mode === 'single' ? (
            <span className="rounded-full border border-gold-500/30 bg-gold-500/10 px-2.5 py-1 font-semibold text-gold-300">
              싱글 · {state.difficulty ? DIFFICULTY_META[state.difficulty].label : ''}
            </span>
          ) : (
            <RoomCodeChip roomId={state.roomId} />
          )}
          <span className="text-slate-500 tnum">라운드 {state.roundNo}</span>
        </div>

        <div className="flex items-center gap-2">
          {status !== 'open' && (
            <span className="flex items-center gap-1 rounded-full bg-rose-950/70 px-2.5 py-1 text-[11px] text-rose-200">
              <WifiOff className="h-3 w-3" />
              재연결 중
            </span>
          )}
          <button
            onClick={toggleMute}
            className="rounded-lg border border-white/10 p-2 text-slate-300 transition hover:bg-white/10"
            aria-label={muted ? '소리 켜기' : '소리 끄기'}
            title={muted ? '소리 켜기' : '소리 끄기'}
          >
            {muted ? <VolumeX className="h-4 w-4 text-slate-500" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button
            onClick={() => setShowLog((v) => !v)}
            className="rounded-lg border border-white/10 p-2 text-slate-300 transition hover:bg-white/10 lg:hidden"
            aria-label="진행 기록"
          >
            <ListOrdered className="h-4 w-4" />
          </button>
          <button
            onClick={leave}
            className="rounded-lg border border-white/10 p-2 text-slate-400 transition hover:bg-rose-950/60 hover:text-rose-300"
            aria-label="나가기"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* 테이블 */}
        <div className="relative flex min-h-0 flex-1 flex-col">
          {waiting ? (
            <WaitingRoom state={state} />
          ) : (
            <>
              {/* 상대 영역 */}
              <section className="flex shrink-0 items-center justify-between gap-3 px-4 pt-4">
                <PlayerBadge
                  name={oppSeat?.name ?? state.names[opp]}
                  chips={state.chips[opp]}
                  bet={state.bets[opp]}
                  active={state.turn === opp}
                  disconnected={!!oppSeat && !oppSeat.connected && !oppSeat.isBot}
                  align="left"
                />
                <div className="relative">
                  {state.opponentCard !== null ? (
                    <PlayingCard
                      value={state.opponentCard}
                      faceDown={false}
                      size="md"
                      highlight={state.turn === opp}
                      label="상대의 카드 (보임)"
                    />
                  ) : (
                    <EmptyCardSlot size="md" label="상대의 카드" />
                  )}
                </div>
              </section>

              {/* 중앙 팟 */}
              <section className="relative flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-4">
                <div className="flex flex-col items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-[0.3em] text-slate-500">
                    POT
                  </span>
                  <motion.div
                    key={state.pot}
                    initial={{ scale: 0.85, opacity: 0.6 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 22 }}
                    className="font-display text-5xl text-gold-400 tnum"
                  >
                    {state.pot}
                  </motion.div>
                  <div className="min-h-[36px]">
                    <ChipStack amount={state.pot} />
                  </div>
                </div>

                <TurnBanner state={state} />
              </section>

              {/* 내 영역 */}
              <section className="flex shrink-0 items-center justify-between gap-3 px-4 pb-3">
                <div className="relative">
                  {state.phase === 'BETTING' ? (
                    <PlayingCard
                      value={null}
                      faceDown
                      size="md"
                      highlight={state.isMyTurn}
                      label="내 카드 (숨김)"
                    />
                  ) : (
                    <EmptyCardSlot size="md" label="내 카드" />
                  )}
                </div>
                <PlayerBadge
                  name="나"
                  chips={state.chips[me]}
                  bet={state.bets[me]}
                  active={state.isMyTurn}
                  align="right"
                  mine
                />
              </section>

              {/* 액션 */}
              <div className="shrink-0 px-3 pb-3">
                <ActionBar state={state} onAct={act} />
              </div>
            </>
          )}

          <ShowdownOverlay state={state} />
          <GameOverModal state={state} onRematch={rematch} onHome={leave} />
        </div>

        {/* 사이드 패널 (데스크톱) */}
        <aside className="hidden w-80 shrink-0 flex-col gap-3 border-l border-white/10 bg-black/25 p-3 lg:flex">
          <CountingPanel state={state} />
          <div className="min-h-0 flex-1">
            <ActionLog entries={state.log} />
          </div>
        </aside>
      </div>

      {/* 사이드 패널 (모바일 드로어) */}
      <AnimatePresence>
        {showLog && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setShowLog(false)}
            className="fixed inset-0 z-40 bg-black/70 lg:hidden"
          >
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', stiffness: 320, damping: 32 }}
              onClick={(e) => e.stopPropagation()}
              className="absolute right-0 top-0 flex h-full w-[85%] max-w-sm flex-col gap-3
                         border-l border-white/10 bg-table-900 p-3"
            >
              <CountingPanel state={state} />
              <div className="min-h-0 flex-1">
                <ActionLog entries={state.log} />
              </div>
              <button onClick={() => setShowLog(false)} className="btn-ghost">
                닫기
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

// ---------------------------------------------------------------------- //
function TurnBanner({ state }: { state: GameState }) {
  if (state.phase !== 'BETTING') return <div className="h-[52px]" />

  return (
    <div className="flex items-center gap-3">
      <motion.div
        key={state.isMyTurn ? 'mine' : 'theirs'}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        className={`rounded-full border px-4 py-2 text-sm font-bold ${
          state.isMyTurn
            ? 'border-gold-500/50 bg-gold-500/15 text-gold-300 shadow-gold'
            : 'border-white/10 bg-white/5 text-slate-400'
        }`}
      >
        {state.isMyTurn ? '내 차례입니다' : `${state.names[1 - state.you]} 님의 차례`}
      </motion.div>
      {state.isMyTurn && (
        <TurnTimer
          deadline={state.deadline}
          serverTime={state.serverTime}
          total={state.config.turnSeconds}
        />
      )}
    </div>
  )
}

function PlayerBadge({
  name,
  chips,
  bet,
  active,
  align,
  mine = false,
  disconnected = false,
}: {
  name: string
  chips: number
  bet: number
  active: boolean
  align: 'left' | 'right'
  mine?: boolean
  disconnected?: boolean
}) {
  return (
    <div className={`flex-1 ${align === 'right' ? 'text-right' : 'text-left'}`}>
      <div
        className={`inline-flex flex-col gap-1 rounded-2xl border px-4 py-3 transition-all ${
          active
            ? 'border-gold-500/50 bg-gold-500/10 shadow-gold'
            : 'border-white/10 bg-black/30'
        } ${align === 'right' ? 'items-end' : 'items-start'}`}
      >
        <div className="flex items-center gap-1.5">
          {disconnected && <WifiOff className="h-3.5 w-3.5 text-rose-400" />}
          <span
            className={`text-sm font-bold ${mine ? 'text-gold-300' : 'text-slate-200'}`}
          >
            {name}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <Layers className="h-4 w-4 text-gold-500/70" />
          <span className="font-display text-2xl text-gold-400 tnum">{chips}</span>
        </div>
        {bet > 0 && (
          <motion.span
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-slate-300 tnum"
          >
            이번 라운드 {bet}칩
          </motion.span>
        )}
      </div>
    </div>
  )
}

function RoomCodeChip({ roomId }: { roomId: string }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(roomId)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      /* 클립보드 권한 없음 */
    }
  }
  return (
    <button
      onClick={copy}
      className="flex items-center gap-1.5 rounded-full border border-sky-400/30 bg-sky-500/10
                 px-2.5 py-1 font-display tracking-widest text-sky-200 transition hover:bg-sky-500/20"
    >
      {roomId}
      {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
    </button>
  )
}

function WaitingRoom({ state }: { state: GameState }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(state.roomId)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      /* 무시 */
    }
  }

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 px-6 text-center">
      <Users className="h-10 w-10 text-slate-600" />
      <div>
        <h2 className="font-display text-2xl text-slate-200">상대를 기다리는 중</h2>
        <p className="mt-2 text-sm text-slate-500">
          아래 방 코드를 상대에게 전달하세요. 두 명이 모이면 자동으로 시작됩니다.
        </p>
      </div>

      <button
        onClick={copy}
        className="group rounded-2xl border border-gold-500/40 bg-gold-500/10 px-8 py-5 transition hover:bg-gold-500/20"
      >
        <div className="font-display text-5xl tracking-[0.25em] text-gold-300">{state.roomId}</div>
        <div className="mt-2 flex items-center justify-center gap-1.5 text-xs text-slate-400">
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? '복사되었습니다' : '눌러서 복사'}
        </div>
      </button>

      <div className="flex items-center gap-2 text-xs text-slate-600">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        시작 칩 {state.config.startChips} · 기본 칩 {state.config.ante} · 턴 제한{' '}
        {state.config.turnSeconds}초
      </div>
    </div>
  )
}

function ConnectingScreen({
  status,
  roomId,
  onCancel,
}: {
  status: string
  roomId: string | null
  onCancel: () => void
}) {
  return (
    <div className="felt flex h-full flex-col items-center justify-center gap-5 px-6 text-center">
      <Loader2 className="h-9 w-9 animate-spin text-gold-400" />
      <div>
        <h2 className="font-display text-2xl text-slate-200">
          {status === 'reconnecting' ? '다시 연결하는 중…' : '서버에 연결하는 중…'}
        </h2>
        <p className="mt-2 max-w-sm text-sm leading-relaxed text-slate-500">
          무료 호스팅(Render)은 일정 시간 사용이 없으면 잠들기 때문에, 첫 접속에 최대 1분 정도
          걸릴 수 있습니다.
        </p>
        {roomId && (
          <p className="mt-3 font-display tracking-widest text-gold-400">{roomId}</p>
        )}
      </div>
      <button onClick={onCancel} className="btn-ghost">
        취소하고 메인으로
      </button>
    </div>
  )
}

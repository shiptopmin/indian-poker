import { AnimatePresence, motion } from 'framer-motion'
import { Drama, Home, RotateCcw, Trophy } from 'lucide-react'
import type { GameState } from '../types'

interface Props {
  state: GameState
  onRematch: () => void
  onHome: () => void
}

export function GameOverModal({ state, onRematch, onHome }: Props) {
  const open = state.phase === 'GAME_OVER'
  const me = state.you
  const opp = 1 - me
  const iWon = state.winner === me
  const isDraw = state.winner === null

  const myRematch = state.seats[me]?.wantsRematch
  const waitingForOpponent = myRematch && state.mode === 'multi' && !state.seats[opp]?.wantsRematch

  const s = state.stats
  const rows: { label: string; mine: string; theirs: string }[] = [
    { label: '남은 칩', mine: `${state.chips[me]}`, theirs: `${state.chips[opp]}` },
    { label: '최고 보유 칩', mine: `${s.peakChips[me]}`, theirs: `${s.peakChips[opp]}` },
    { label: '다이 횟수', mine: `${s.folds[me]}회`, theirs: `${s.folds[opp]}회` },
    { label: '10 벌칙 지불', mine: `${s.penalties[me]}칩`, theirs: `${s.penalties[opp]}칩` },
  ]

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 z-40 flex items-center justify-center bg-black/85 p-5 backdrop-blur"
        >
          <motion.div
            initial={{ scale: 0.92, y: 24 }}
            animate={{ scale: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 280, damping: 24 }}
            className="panel w-full max-w-md p-7 text-center"
          >
            <motion.div
              initial={{ scale: 0, rotate: -25 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ delay: 0.1, type: 'spring', stiffness: 260, damping: 14 }}
              className={`mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full
                          ${iWon ? 'bg-gold-500/20 text-gold-400' : 'bg-slate-700/40 text-slate-400'}`}
            >
              <Trophy className="h-10 w-10" />
            </motion.div>

            <h2 className="font-display text-4xl">
              {isDraw ? (
                <span className="text-slate-200">무승부</span>
              ) : iWon ? (
                <span className="gold-text">최종 승리</span>
              ) : (
                <span className="text-rose-300">최종 패배</span>
              )}
            </h2>

            <p className="mt-3 text-sm leading-relaxed text-slate-400">
              {isDraw
                ? '양측 모두 칩을 소진했습니다.'
                : iWon
                  ? '상대 칩을 모두 획득하여 최종 승리했습니다!'
                  : `${state.names[opp]} 님에게 모든 칩을 잃었습니다.`}
            </p>

            {/* 이번 판 AI 성격 (싱글 전용, 끝난 뒤에만 공개) */}
            {state.opponentPersona && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.3 }}
                className="mt-5 rounded-xl border border-violet-400/30 bg-violet-500/10 p-4 text-left"
              >
                <div className="flex items-center gap-2">
                  <Drama className="h-4 w-4 shrink-0 text-violet-300" />
                  <span className="text-sm">
                    이번 상대는{' '}
                    <b className="text-violet-200">「{state.opponentPersona.label}」</b>
                    이었습니다
                  </span>
                </div>
                <p className="mt-1.5 pl-6 text-xs leading-relaxed text-slate-400">
                  {state.opponentPersona.description}
                </p>
              </motion.div>
            )}

            {/* 전적 */}
            <div className="mt-6 overflow-hidden rounded-xl border border-white/10">
              <div className="grid grid-cols-3 bg-white/5 px-4 py-2 text-[11px] font-bold text-slate-400">
                <span className="text-left">항목</span>
                <span className="text-gold-400">나</span>
                <span className="text-slate-300">{state.names[opp]}</span>
              </div>
              {rows.map((row) => (
                <div
                  key={row.label}
                  className="grid grid-cols-3 border-t border-white/5 px-4 py-2 text-sm"
                >
                  <span className="text-left text-slate-400">{row.label}</span>
                  <span className="font-semibold text-gold-300 tnum">{row.mine}</span>
                  <span className="text-slate-300 tnum">{row.theirs}</span>
                </div>
              ))}
              <div className="grid grid-cols-2 border-t border-white/5 bg-black/25 px-4 py-2 text-xs text-slate-500">
                <span className="text-left tnum">총 {s.rounds}라운드</span>
                <span className="text-right tnum">쇼다운 {s.showdowns}회 · 최대 팟 {s.biggestPot}칩</span>
              </div>
            </div>

            <div className="mt-6 flex gap-2">
              <button onClick={onHome} className="btn-ghost flex-1">
                <Home className="h-4 w-4" />
                메인 메뉴로
              </button>
              <button onClick={onRematch} disabled={waitingForOpponent} className="btn-gold flex-1">
                <RotateCcw className="h-4 w-4" />
                다시 하기
              </button>
            </div>

            {waitingForOpponent && (
              <p className="mt-3 text-xs text-slate-500">상대의 재대결 수락을 기다리는 중…</p>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

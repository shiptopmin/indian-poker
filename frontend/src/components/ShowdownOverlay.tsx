import { AnimatePresence, motion } from 'framer-motion'
import { AlertTriangle, Coins } from 'lucide-react'
import { PlayingCard } from './PlayingCard'
import type { GameState } from '../types'

export function ShowdownOverlay({ state }: { state: GameState }) {
  const result = state.lastResult
  const show = state.phase === 'ROUND_END' && result !== null

  if (!result) return <AnimatePresence />

  const me = state.you
  const opp = 1 - me
  const iWon = result.winner === me
  const isDraw = result.draw

  let headline: string
  let tone: string
  if (isDraw) {
    headline = '무승부'
    tone = 'text-slate-200'
  } else if (result.type === 'fold') {
    if (result.penalty > 0) {
      headline = result.folder === me ? '하필 10이었습니다' : '상대는 10을 들고 있었습니다'
      tone = result.folder === me ? 'text-rose-400' : 'text-gold-400'
    } else {
      headline = result.folder === me ? '다이 — 팟을 넘겼습니다' : '상대가 다이했습니다'
      tone = result.folder === me ? 'text-rose-300' : 'text-emerald-300'
    }
  } else {
    headline = iWon ? '승리' : '패배'
    tone = iWon ? 'text-gold-400' : 'text-rose-300'
  }

  const myPenalty = result.penalty > 0 && result.folder === me
  const oppPenalty = result.penalty > 0 && result.folder === opp

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key={`result-${state.roundNo}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          className="absolute inset-0 z-30 flex items-center justify-center bg-black/80 backdrop-blur-sm"
        >
          <motion.div
            initial={{ scale: 0.9, y: 20 }}
            animate={{ scale: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 300, damping: 26 }}
            className="w-full max-w-md px-6 text-center"
          >
            <div className="mb-1 text-xs font-bold tracking-[0.3em] text-slate-500">
              라운드 {state.roundNo}
            </div>
            <h2 className={`mb-6 font-display text-4xl ${tone}`}>{headline}</h2>

            <div className="mb-6 flex items-start justify-center gap-8">
              <div className="flex flex-col items-center gap-2">
                <PlayingCard
                  value={result.cards[opp]}
                  faceDown={result.cards[opp] === null}
                  size="md"
                  highlight={result.winner === opp || oppPenalty}
                  dimmed={result.winner === me && !oppPenalty}
                />
                <span className="text-xs text-slate-400">{state.names[opp]}</span>
                {oppPenalty && <PenaltyBadge amount={result.penalty} />}
              </div>

              <div className="pt-12 font-display text-2xl text-slate-600">VS</div>

              <div className="flex flex-col items-center gap-2">
                <PlayingCard
                  value={result.cards[me]}
                  faceDown={result.cards[me] === null}
                  size="md"
                  highlight={result.winner === me || myPenalty}
                  dimmed={result.winner === opp && !myPenalty}
                />
                <span className="text-xs text-gold-400">나</span>
                {myPenalty && <PenaltyBadge amount={result.penalty} />}
              </div>
            </div>

            {result.penalty > 0 ? (
              <p className="mb-4 text-xs leading-relaxed text-rose-300/80">
                벌칙으로 정체가 드러난 <b>10</b> 카드만 공개됩니다. 남은 카드 계산에도 반영됩니다.
              </p>
            ) : (
              !result.revealed && (
                <p className="mb-4 text-xs text-slate-500">
                  다이로 끝난 라운드의 카드는 양쪽 모두에게 공개되지 않습니다.
                </p>
              )
            )}

            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.25 }}
              className="inline-flex items-center gap-2 rounded-full border border-gold-500/30
                         bg-gold-500/10 px-5 py-2.5 font-display text-lg text-gold-300"
            >
              <Coins className="h-5 w-5" />
              {isDraw ? (
                <span className="tnum">팟 {result.carryover ?? 0}칩 다음 라운드로 이월</span>
              ) : (
                <span className="tnum">
                  {state.names[result.winner ?? 0]} +{result.potWon + result.penalty}칩
                </span>
              )}
            </motion.div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

function PenaltyBadge({ amount }: { amount: number }) {
  return (
    <motion.div
      initial={{ scale: 0.6, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ delay: 0.35, type: 'spring', stiffness: 400, damping: 18 }}
      className="flex items-center gap-1 rounded-full border border-rose-500/50 bg-rose-950/80
                 px-2.5 py-1 text-[11px] font-bold text-rose-200"
    >
      <AlertTriangle className="h-3 w-3" />
      10 벌칙 −{amount}
    </motion.div>
  )
}

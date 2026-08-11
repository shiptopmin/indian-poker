import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { Check, Coins, Flame, XCircle } from 'lucide-react'
import type { GameState } from '../types'

interface Props {
  state: GameState
  onAct: (action: 'bet' | 'call' | 'die', amount?: number) => void
}

export function ActionBar({ state, onAct }: Props) {
  const { isMyTurn, toCall, maxRaise, legalActions, pot, raisesUsed, maxRaises } = state
  const canRaise = legalActions.includes('bet') && maxRaise >= 1
  const [amount, setAmount] = useState(1)

  // 라운드/상황이 바뀌면 슬라이더를 적정 기본값으로 되돌린다.
  useEffect(() => {
    if (maxRaise < 1) return
    setAmount((prev) => Math.min(Math.max(prev, 1), maxRaise))
  }, [maxRaise])

  useEffect(() => {
    if (maxRaise >= 1) setAmount(Math.min(Math.max(1, Math.round(pot / 2)), maxRaise))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.roundNo])

  const presets: { label: string; value: number }[] = [
    { label: '1칩', value: 1 },
    { label: '½ 팟', value: Math.max(1, Math.round(pot / 2)) },
    { label: '팟', value: Math.max(1, pot) },
    { label: '올인', value: maxRaise },
  ]

  const disabled = !isMyTurn

  return (
    <div className="panel p-4">
      {/* 레이즈 슬라이더 */}
      {canRaise && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: disabled ? 0.45 : 1, height: 'auto' }}
          className="mb-3 overflow-hidden"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400">
              베팅 금액
              {toCall > 0 && (
                <span className="ml-1 text-slate-500">(콜 {toCall}칩에 더해서)</span>
              )}
            </span>
            <span className="font-display text-2xl text-gold-400 tnum">{amount}</span>
          </div>

          <input
            type="range"
            min={1}
            max={maxRaise}
            value={amount}
            disabled={disabled}
            onChange={(e) => setAmount(Number(e.target.value))}
            className="w-full accent-gold-500 disabled:opacity-50"
          />

          <div className="mt-2 grid grid-cols-4 gap-1.5">
            {presets.map((p) => (
              <button
                key={p.label}
                disabled={disabled || p.value > maxRaise || p.value < 1}
                onClick={() => setAmount(Math.min(p.value, maxRaise))}
                className="rounded-lg border border-white/10 bg-white/5 py-1.5 text-xs font-semibold
                           text-slate-300 transition hover:bg-white/10 disabled:opacity-30"
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="mt-1.5 text-right text-[11px] text-slate-500 tnum">
            레이즈 {raisesUsed} / {maxRaises}회 사용 · 최대 {maxRaise}칩
          </div>
        </motion.div>
      )}

      {/* 액션 버튼 */}
      <div className="grid grid-cols-3 gap-2">
        <button
          disabled={disabled}
          onClick={() => onAct('die')}
          className="btn-danger flex-col !gap-0.5 !px-2 py-3"
        >
          <XCircle className="h-5 w-5" />
          <span className="text-sm">다이</span>
        </button>

        <button
          disabled={disabled}
          onClick={() => onAct('call')}
          className="btn-ghost flex-col !gap-0.5 !px-2 py-3 !border-sky-400/40 !bg-sky-950/50 hover:!bg-sky-900/60"
        >
          <Check className="h-5 w-5 text-sky-300" />
          <span className="text-sm">
            {toCall > 0 ? (
              <>
                콜 <span className="tnum text-sky-300">{toCall}</span>
              </>
            ) : (
              '체크'
            )}
          </span>
        </button>

        <button
          disabled={disabled || !canRaise}
          onClick={() => onAct('bet', amount)}
          className="btn-gold flex-col !gap-0.5 !px-2 py-3"
        >
          {toCall > 0 ? <Flame className="h-5 w-5" /> : <Coins className="h-5 w-5" />}
          <span className="text-sm">
            {toCall > 0 ? '레이즈' : '베팅'} <span className="tnum">{canRaise ? amount : 0}</span>
          </span>
        </button>
      </div>

      {!isMyTurn && (
        <p className="mt-2.5 text-center text-xs text-slate-500">상대의 선택을 기다리는 중…</p>
      )}
      {isMyTurn && toCall > 0 && (
        <p className="mt-2.5 text-center text-xs text-rose-300/80">
          다이하면 팟을 넘겨줍니다. 내 카드가 10이라면 10칩을 추가로 잃습니다.
        </p>
      )}
    </div>
  )
}

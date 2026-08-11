import { AnimatePresence, motion } from 'framer-motion'

/** 칩 개수를 여러 색 스택으로 나눈다 (10 / 5 / 1 단위) */
function toStacks(amount: number): { color: string; count: number }[] {
  const tens = Math.floor(amount / 10)
  const fives = Math.floor((amount % 10) / 5)
  const ones = amount % 5
  return [
    { color: 'from-gold-400 to-gold-600', count: tens },
    { color: 'from-rose-400 to-rose-700', count: fives },
    { color: 'from-sky-300 to-sky-600', count: ones },
  ].filter((s) => s.count > 0)
}

interface Props {
  amount: number
  /** 한 기둥에 쌓아 보여줄 최대 칩 수 */
  max?: number
  size?: 'sm' | 'md'
}

export function ChipStack({ amount, max = 8, size = 'md' }: Props) {
  if (amount <= 0) return null

  const stacks = toStacks(amount)
  const dims = size === 'sm' ? { w: 'w-7', h: 'h-2', step: 4 } : { w: 'w-10', h: 'h-3', step: 6 }

  return (
    <div className="flex items-end gap-2">
      {stacks.map((stack, si) => {
        const visible = Math.min(stack.count, max)
        return (
          <div
            key={si}
            className="relative"
            style={{ height: (visible - 1) * dims.step + (size === 'sm' ? 8 : 12) }}
          >
            <AnimatePresence initial={false}>
              {Array.from({ length: visible }).map((_, i) => (
                <motion.div
                  key={i}
                  initial={{ opacity: 0, y: -14, scale: 0.85 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.85 }}
                  transition={{ delay: i * 0.025, type: 'spring', stiffness: 420, damping: 26 }}
                  className={`absolute ${dims.w} ${dims.h} rounded-full bg-gradient-to-b ${stack.color}
                              border border-black/30 shadow-[0_2px_4px_rgba(0,0,0,0.5)]`}
                  style={{ bottom: i * dims.step, left: 0 }}
                >
                  <div className="absolute inset-x-1.5 top-[1px] h-[1px] rounded-full bg-white/40" />
                </motion.div>
              ))}
            </AnimatePresence>
            {stack.count > max && (
              <span className="absolute -right-4 bottom-0 text-[10px] font-bold text-slate-400 tnum">
                ×{stack.count}
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
}

import { motion } from 'framer-motion'
import { HelpCircle } from 'lucide-react'

type Size = 'sm' | 'md' | 'lg'

const SIZES: Record<Size, string> = {
  sm: 'w-16 h-24 text-3xl rounded-lg',
  md: 'w-24 h-36 text-5xl rounded-xl',
  lg: 'w-32 h-48 text-7xl rounded-2xl',
}

interface Props {
  value: number | null
  /** true 면 뒷면(숫자 숨김) */
  faceDown: boolean
  size?: Size
  highlight?: boolean
  dimmed?: boolean
  label?: string
}

export function PlayingCard({
  value,
  faceDown,
  size = 'md',
  highlight = false,
  dimmed = false,
  label,
}: Props) {
  const box = SIZES[size]

  return (
    <div className="flex flex-col items-center gap-2">
      <div className={`relative ${box}`} style={{ perspective: 1000 }}>
        {highlight && (
          <div className="absolute -inset-2 rounded-2xl bg-gold-500/25 blur-xl animate-pulse-ring" />
        )}

        <motion.div
          className="relative h-full w-full"
          style={{ transformStyle: 'preserve-3d' }}
          initial={false}
          animate={{ rotateY: faceDown ? 180 : 0 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        >
          {/* 앞면 */}
          <div
            className={`card-face absolute inset-0 flex items-center justify-center border
                        border-black/20 shadow-card ${box} ${dimmed ? 'opacity-60' : ''}`}
            style={{ backfaceVisibility: 'hidden' }}
          >
            <span className="font-display leading-none text-slate-900">{value ?? '?'}</span>
            <span className="absolute left-1.5 top-1 text-[0.6em] font-bold text-slate-700">
              {value ?? '?'}
            </span>
            <span className="absolute bottom-1 right-1.5 rotate-180 text-[0.6em] font-bold text-slate-700">
              {value ?? '?'}
            </span>
          </div>

          {/* 뒷면 */}
          <div
            className={`card-back absolute inset-0 flex items-center justify-center border
                        border-gold-500/30 shadow-card ${box}`}
            style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}
          >
            <div className="flex flex-col items-center gap-1 text-gold-500/80">
              <HelpCircle className="h-[0.5em] w-[0.5em]" strokeWidth={1.5} />
            </div>
          </div>
        </motion.div>
      </div>

      {label && <span className="text-xs font-medium text-slate-400">{label}</span>}
    </div>
  )
}

/** 아직 카드가 배분되지 않았을 때 쓰는 빈 슬롯 */
export function EmptyCardSlot({ size = 'md', label }: { size?: Size; label?: string }) {
  return (
    <div className="flex flex-col items-center gap-2">
      <div
        className={`${SIZES[size]} flex items-center justify-center border-2 border-dashed
                    border-white/10 bg-white/[0.02]`}
      >
        <span className="text-xs text-slate-600">대기</span>
      </div>
      {label && <span className="text-xs font-medium text-slate-400">{label}</span>}
    </div>
  )
}

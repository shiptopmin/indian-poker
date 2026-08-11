import { useEffect, useRef } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import type { LogEntry } from '../types'

const KIND_STYLE: Record<string, string> = {
  round: 'text-gold-400/90 font-semibold',
  turn: 'text-slate-500',
  bet: 'text-gold-200',
  call: 'text-sky-200',
  check: 'text-slate-400',
  die: 'text-rose-300',
  penalty: 'text-rose-400 font-bold',
  showdown: 'text-violet-300 font-semibold',
  result: 'text-emerald-300 font-semibold',
  gameover: 'text-gold-300 font-bold',
  system: 'text-slate-500 italic',
}

export function ActionLog({ entries }: { entries: LogEntry[] }) {
  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    boxRef.current?.scrollTo({ top: boxRef.current.scrollHeight, behavior: 'smooth' })
  }, [entries.length])

  return (
    <div
      ref={boxRef}
      className="h-full max-h-full overflow-y-auto rounded-xl border border-white/10 bg-black/35 p-3"
    >
      <div className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-600">
        진행 기록
      </div>
      <div className="space-y-1">
        <AnimatePresence initial={false}>
          {entries.map((entry) => (
            <motion.p
              key={entry.id}
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              className={`text-xs leading-relaxed ${KIND_STYLE[entry.kind] ?? 'text-slate-300'}`}
            >
              {entry.text}
            </motion.p>
          ))}
        </AnimatePresence>
      </div>
    </div>
  )
}

import { useEffect } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { AlertCircle, X } from 'lucide-react'
import { useStore } from './store'
import { GameArena } from './components/GameArena'
import { Lobby } from './components/Lobby'

export default function App() {
  const { screen, toast, fatal, showToast, clearFatal } = useStore()

  // 토스트는 잠시 후 자동으로 사라진다.
  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => showToast(null), 3200)
    return () => window.clearTimeout(id)
  }, [toast, showToast])

  return (
    <div className="h-full w-full">
      {screen === 'game' ? <GameArena /> : <Lobby />}

      {/* 토스트 */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="pointer-events-none fixed inset-x-0 top-4 z-[60] flex justify-center px-4"
          >
            <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-rose-500/40
                            bg-rose-950/95 px-4 py-2.5 text-sm text-rose-100 shadow-lg backdrop-blur">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {toast}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 치명적 오류 */}
      <AnimatePresence>
        {fatal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-6 backdrop-blur"
          >
            <motion.div
              initial={{ scale: 0.94, y: 16 }}
              animate={{ scale: 1, y: 0 }}
              className="panel w-full max-w-sm p-6 text-center"
            >
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-rose-500/15 text-rose-300">
                <X className="h-7 w-7" />
              </div>
              <h2 className="mb-2 text-lg font-bold">연결에 실패했습니다</h2>
              <p className="text-sm leading-relaxed text-slate-400">{fatal}</p>
              <button onClick={clearFatal} className="btn-gold mt-6 w-full">
                확인
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

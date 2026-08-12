import type { GameState } from '../types'

/**
 * 남은 카드 분포. 쇼다운으로 공개된 카드만 반영되므로
 * 여기 보이는 정보는 양쪽 플레이어에게 완전히 동일하다.
 */
export function CountingPanel({ state }: { state: GameState }) {
  const numbers = Array.from({ length: 10 }, (_, i) => i + 1)
  const unseen = state.unseenCounts

  // 카운팅 표시를 끈 판에서는 서버가 데이터를 아예 보내지 않는다.
  if (!state.showCounting || !unseen) {
    return (
      <div className="rounded-xl border border-white/10 bg-black/35 p-3">
        <div className="mb-1 text-[10px] font-bold uppercase tracking-widest text-slate-600">
          카드 카운팅 · 비공개
        </div>
        <p className="text-[11px] leading-relaxed text-slate-500">
          이 판은 보조 표시가 꺼져 있습니다. 쇼다운 때 잠깐 보이는 카드를 직접 기억해야 합니다.
        </p>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-white/10 bg-black/35 p-3">
      <div className="mb-2 flex items-baseline justify-between">
        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-600">
          카드 카운팅
        </span>
        <span className="text-[10px] text-slate-500 tnum">덱 {state.deckRemaining}장</span>
      </div>

      <div className="grid grid-cols-10 gap-1">
        {numbers.map((n) => {
          const left = unseen[String(n)] ?? 0
          const isTen = n === 10
          return (
            <div key={n} className="flex flex-col items-center gap-1">
              <div className="flex h-8 w-full flex-col-reverse gap-[2px]">
                {[0, 1].map((slot) => (
                  <div
                    key={slot}
                    className={`h-[14px] w-full rounded-[3px] ${
                      slot < left
                        ? isTen
                          ? 'bg-rose-400/80'
                          : 'bg-gold-500/70'
                        : 'bg-white/[0.06]'
                    }`}
                  />
                ))}
              </div>
              <span
                className={`text-[10px] tnum ${isTen ? 'font-bold text-rose-300' : 'text-slate-500'}`}
              >
                {n}
              </span>
            </div>
          )
        })}
      </div>

      <p className="mt-2 text-[10px] leading-relaxed text-slate-600">
        지금까지 공개된 카드와 눈앞의 상대 카드를 제외한 분포입니다. 쇼다운으로 공개된 카드와
        10 벌칙으로 드러난 카드만 반영되며, 그냥 다이로 끝난 라운드의 카드는 반영되지 않습니다.
      </p>
    </div>
  )
}

import { AnimatePresence, motion } from 'framer-motion'
import { AlertTriangle, X } from 'lucide-react'

interface Props {
  open: boolean
  onClose: () => void
}

const SECTIONS: { title: string; items: string[] }[] = [
  {
    title: '덱과 카드',
    items: [
      '1~10 숫자 카드가 각 2장씩, 총 20장으로 진행합니다.',
      '남은 카드가 2장 미만이면 덱을 새로 섞고, 카운팅 정보도 함께 초기화됩니다.',
    ],
  },
  {
    title: '카드 공개 규칙',
    items: [
      '상대의 카드 숫자는 보이지만, 내 카드 숫자는 볼 수 없습니다.',
      '내 카드는 쇼다운으로 공개될 때만 확인할 수 있습니다.',
    ],
  },
  {
    title: '진행',
    items: [
      '라운드 시작 시 양쪽이 기본 칩(앤티)을 자동으로 냅니다.',
      '첫 라운드의 선은 무작위, 이후에는 직전 라운드 승자가 선입니다.',
      '자기 차례에는 베팅/레이즈, 콜(또는 체크), 다이 중 하나를 선택합니다.',
      '베팅 상한은 상대가 따라올 수 있는 만큼으로 제한되며, 라운드당 레이즈 횟수에도 한도가 있습니다.',
    ],
  },
  {
    title: '카드 세기',
    items: [
      '내가 본 카드는 전부 기억해 둘 만합니다. 매 라운드 상대 카드를 보게 되니까요.',
      '상대도 마찬가지로 내 카드를 봅니다. 두 사람이 아는 정보는 서로 다릅니다.',
      '설정에서 「카드 카운팅 표시」를 끄면 보조 표시가 사라지고, 진행 기록의 카드 숫자도 가려집니다. 직접 외워야 합니다.',
    ],
  },
  {
    title: '승패',
    items: [
      '콜이 나오면 쇼다운. 숫자가 큰 쪽이 팟을 전부 가져갑니다.',
      '숫자가 같으면 무승부이고, 팟은 다음 라운드로 이월됩니다.',
      '다이하면 상대가 팟을 가져가며, 이때 양쪽 카드는 뒤집지 않습니다.',
      '단, 10 벌칙이 발동하면 그 10 카드는 공개됩니다. 칩이 오가면서 이미 정체가 드러나기 때문입니다.',
      '상대의 칩을 모두 획득하면 최종 승리합니다.',
    ],
  },
]

export function RulesModal({ open, onClose }: Props) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-6"
        >
          <motion.div
            initial={{ y: 40, scale: 0.97 }}
            animate={{ y: 0, scale: 1 }}
            exit={{ y: 40, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 320, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="panel max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-b-none p-6 sm:rounded-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-2xl">
                <span className="gold-text">게임 규칙</span>
              </h2>
              <button
                onClick={onClose}
                className="rounded-lg p-2 text-slate-400 transition hover:bg-white/10"
                aria-label="닫기"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mb-5 flex gap-3 rounded-xl border border-rose-500/35 bg-rose-950/40 p-4">
              <AlertTriangle className="h-5 w-5 shrink-0 text-rose-300" />
              <div>
                <div className="font-bold text-rose-200">10 카드 다이 벌칙</div>
                <p className="mt-1 text-sm leading-relaxed text-rose-100/80">
                  <b>10</b> 카드를 들고 다이하면, 팟을 상대에게 넘기는 것에 더해{' '}
                  <b>10칩을 추가로</b> 지불합니다. 내 카드를 볼 수 없기 때문에, 모든 다이에는 이
                  위험이 따라붙습니다.
                </p>
              </div>
            </div>

            <div className="space-y-5">
              {SECTIONS.map((section) => (
                <div key={section.title}>
                  <h3 className="mb-2 text-sm font-bold tracking-wide text-gold-400">
                    {section.title}
                  </h3>
                  <ul className="space-y-1.5">
                    {section.items.map((item, i) => (
                      <li key={i} className="flex gap-2 text-sm leading-relaxed text-slate-300">
                        <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-slate-500" />
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            <button onClick={onClose} className="btn-gold mt-6 w-full">
              확인
            </button>

            <p className="mt-4 text-center text-[11px] leading-relaxed text-slate-600">
              tvN 「더 지니어스」의 인디언 포커 룰을 기반으로 제작한 팬 프로젝트입니다.
            </p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

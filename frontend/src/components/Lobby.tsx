import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowLeft,
  BookOpen,
  Bot,
  Brain,
  Calculator,
  Dices,
  DoorOpen,
  Loader2,
  LogIn,
  Settings2,
  Spade,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { useMuted } from '../hooks/useSound'
import { useStore } from '../store'
import { DIFFICULTY_META, type Difficulty } from '../types'
import { RulesModal } from './RulesModal'

type View = 'home' | 'single' | 'multi'

const DIFFICULTY_ICONS: Record<Difficulty, typeof Dices> = {
  easy: Dices,
  normal: Calculator,
  genius: Brain,
}

const DIFFICULTY_ACCENT: Record<Difficulty, string> = {
  easy: 'from-emerald-500/20 to-emerald-500/5 border-emerald-400/30 hover:border-emerald-400/60',
  normal: 'from-sky-500/20 to-sky-500/5 border-sky-400/30 hover:border-sky-400/60',
  genius: 'from-gold-500/25 to-gold-500/5 border-gold-500/40 hover:border-gold-400/80',
}

export function Lobby() {
  const [view, setView] = useState<View>('home')
  const [code, setCode] = useState('')
  const [showRules, setShowRules] = useState(false)
  const [showSettings, setShowSettings] = useState(false)

  const { nickname, setNickname, options, setOptions, busy, startSingle, hostRoom, joinRoom } =
    useStore()
  const [muted, toggleMute] = useMuted()

  return (
    <div className="felt felt-vignette relative min-h-full overflow-y-auto">
      <div className="relative z-10 mx-auto flex min-h-full w-full max-w-3xl flex-col items-center justify-center px-5 py-10">
        {/* 헤더 */}
        <motion.div
          initial={{ opacity: 0, y: -16 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-8 text-center"
        >
          <div className="mb-2 flex items-center justify-center gap-2 text-xs font-bold tracking-[0.4em] text-gold-500/70">
            <Spade className="h-3.5 w-3.5" />
            THE GENIUS
          </div>
          <h1 className="font-display text-5xl leading-tight sm:text-6xl">
            <span className="gold-text">인디언 포커</span>
          </h1>
          <p className="mt-3 text-sm text-slate-400">
            상대의 카드는 보이고, 내 카드는 보이지 않는다.
          </p>
        </motion.div>

        <div className="panel w-full p-5 sm:p-7">
          <AnimatePresence mode="wait">
            {view === 'home' && (
              <motion.div
                key="home"
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 12 }}
                transition={{ duration: 0.18 }}
                className="space-y-4"
              >
                <NicknameField value={nickname} onChange={setNickname} />

                <button
                  onClick={() => setView('single')}
                  className="group flex w-full items-center gap-4 rounded-2xl border border-white/10
                             bg-gradient-to-r from-white/[0.07] to-transparent p-5 text-left
                             transition-all hover:border-gold-500/50 hover:from-gold-500/10"
                >
                  <div className="rounded-xl bg-gold-500/15 p-3 text-gold-400">
                    <Bot className="h-6 w-6" />
                  </div>
                  <div className="flex-1">
                    <div className="text-lg font-bold">싱글 플레이 (Vs AI)</div>
                    <div className="text-sm text-slate-400">3단계 난이도의 AI와 대결합니다.</div>
                  </div>
                  <span className="text-slate-500 transition-transform group-hover:translate-x-1">
                    →
                  </span>
                </button>

                <button
                  onClick={() => setView('multi')}
                  className="group flex w-full items-center gap-4 rounded-2xl border border-white/10
                             bg-gradient-to-r from-white/[0.07] to-transparent p-5 text-left
                             transition-all hover:border-sky-400/50 hover:from-sky-500/10"
                >
                  <div className="rounded-xl bg-sky-500/15 p-3 text-sky-300">
                    <Users className="h-6 w-6" />
                  </div>
                  <div className="flex-1">
                    <div className="text-lg font-bold">실시간 멀티플레이</div>
                    <div className="text-sm text-slate-400">
                      방 코드를 공유해 친구와 1:1로 붙습니다.
                    </div>
                  </div>
                  <span className="text-slate-500 transition-transform group-hover:translate-x-1">
                    →
                  </span>
                </button>

                <div className="flex gap-2 pt-1">
                  <button onClick={() => setShowRules(true)} className="btn-ghost flex-1 text-sm">
                    <BookOpen className="h-4 w-4" />
                    규칙 보기
                  </button>
                  <button
                    onClick={() => setShowSettings((v) => !v)}
                    className="btn-ghost flex-1 text-sm"
                  >
                    <Settings2 className="h-4 w-4" />
                    게임 설정
                  </button>
                  <button
                    onClick={toggleMute}
                    className="btn-ghost !px-3 text-sm"
                    aria-label={muted ? '소리 켜기' : '소리 끄기'}
                    title={muted ? '소리 켜기' : '소리 끄기'}
                  >
                    {muted ? (
                      <VolumeX className="h-4 w-4 text-slate-500" />
                    ) : (
                      <Volume2 className="h-4 w-4" />
                    )}
                  </button>
                </div>

                <AnimatePresence>
                  {showSettings && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden"
                    >
                      <div className="mt-2 space-y-4 rounded-xl border border-white/10 bg-black/25 p-4">
                        <NumberField
                          label="시작 칩"
                          hint="각 플레이어가 들고 시작하는 칩"
                          value={options.startChips}
                          min={5}
                          max={200}
                          onChange={(v) => setOptions({ startChips: v })}
                        />
                        <NumberField
                          label="기본 칩 (앤티)"
                          hint="라운드 시작 시 자동으로 내는 칩"
                          value={options.ante}
                          min={1}
                          max={10}
                          onChange={(v) => setOptions({ ante: v })}
                        />
                        <NumberField
                          label="라운드당 레이즈 한도"
                          hint="무한 레이즈를 막기 위한 상한"
                          value={options.maxRaises}
                          min={1}
                          max={10}
                          onChange={(v) => setOptions({ maxRaises: v })}
                        />
                        <NumberField
                          label="턴 제한 시간 (초)"
                          hint="시간 초과 시 자동 처리됩니다"
                          value={options.turnSeconds}
                          min={10}
                          max={120}
                          step={5}
                          onChange={(v) => setOptions({ turnSeconds: v })}
                        />
                        <ToggleField
                          label="카드 카운팅 표시"
                          hint={
                            options.showCounting
                              ? '남은 카드 분포를 보여줍니다. 진행 기록에도 카드 숫자가 남습니다.'
                              : '아무것도 보여주지 않습니다. 쇼다운 때 잠깐 보이는 카드를 직접 외워야 합니다.'
                          }
                          value={options.showCounting}
                          onChange={(v) => setOptions({ showCounting: v })}
                        />
                        <p className="text-xs text-slate-500">
                          멀티플레이에서는 <b className="text-slate-300">방을 만든 사람</b>의 설정이
                          적용됩니다.
                        </p>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            )}

            {view === 'single' && (
              <motion.div
                key="single"
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -12 }}
                transition={{ duration: 0.18 }}
                className="space-y-4"
              >
                <BackButton onClick={() => setView('home')} label="난이도 선택" />

                <div className="grid gap-3">
                  {(Object.keys(DIFFICULTY_META) as Difficulty[]).map((key) => {
                    const meta = DIFFICULTY_META[key]
                    const Icon = DIFFICULTY_ICONS[key]
                    return (
                      <button
                        key={key}
                        disabled={busy}
                        onClick={() => startSingle(key)}
                        className={`flex items-center gap-4 rounded-2xl border bg-gradient-to-r p-5
                                    text-left transition-all disabled:opacity-50
                                    ${DIFFICULTY_ACCENT[key]}`}
                      >
                        <Icon className="h-7 w-7 shrink-0 text-slate-200" />
                        <div className="flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-lg font-bold">{meta.label}</span>
                            <span className="rounded-full border border-white/15 px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                              {meta.tagline}
                            </span>
                          </div>
                          <div className="mt-1 text-sm leading-relaxed text-slate-400">
                            {meta.description}
                          </div>
                        </div>
                      </button>
                    )
                  })}
                </div>

                {busy && <ConnectingNote />}
              </motion.div>
            )}

            {view === 'multi' && (
              <motion.div
                key="multi"
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -12 }}
                transition={{ duration: 0.18 }}
                className="space-y-4"
              >
                <BackButton onClick={() => setView('home')} label="실시간 멀티플레이" />

                <NicknameField value={nickname} onChange={setNickname} />

                <button
                  disabled={busy}
                  onClick={hostRoom}
                  className="flex w-full items-center gap-4 rounded-2xl border border-gold-500/40
                             bg-gradient-to-r from-gold-500/20 to-transparent p-5 text-left
                             transition-all hover:border-gold-400/80 disabled:opacity-50"
                >
                  <DoorOpen className="h-6 w-6 text-gold-400" />
                  <div className="flex-1">
                    <div className="text-lg font-bold">방 만들기</div>
                    <div className="text-sm text-slate-400">
                      6자리 방 코드를 만들어 상대에게 공유합니다.
                    </div>
                  </div>
                </button>

                <div className="rounded-2xl border border-white/10 bg-black/25 p-5">
                  <div className="mb-3 flex items-center gap-2 font-bold">
                    <LogIn className="h-5 w-5 text-sky-300" />방 참가하기
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={code}
                      onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 6))}
                      onKeyDown={(e) => e.key === 'Enter' && joinRoom(code)}
                      placeholder="ABC123"
                      inputMode="text"
                      autoCapitalize="characters"
                      className="w-full rounded-xl border border-white/15 bg-black/40 px-4 py-3
                                 text-center font-display text-2xl tracking-[0.35em] text-gold-300
                                 outline-none transition focus:border-gold-500/60"
                    />
                    <button
                      disabled={busy || code.length !== 6}
                      onClick={() => joinRoom(code)}
                      className="btn-gold shrink-0 px-6"
                    >
                      참가
                    </button>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">
                    상대에게 받은 6자리 코드를 입력하세요.
                  </p>
                </div>

                {busy && <ConnectingNote />}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <Epigraph />
      </div>

      <RulesModal open={showRules} onClose={() => setShowRules(false)} />
    </div>
  )
}

// ---------------------------------------------------------------------- //
function BackButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <div className="flex items-center gap-3">
      <button
        onClick={onClick}
        className="rounded-lg border border-white/10 p-2 text-slate-300 transition hover:bg-white/10"
        aria-label="뒤로 가기"
      >
        <ArrowLeft className="h-4 w-4" />
      </button>
      <h2 className="text-lg font-bold">{label}</h2>
    </div>
  )
}

function NicknameField({
  value,
  onChange,
}: {
  value: string
  onChange: (v: string) => void
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold text-slate-400">닉네임</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value.slice(0, 12))}
        placeholder="플레이어"
        className="w-full rounded-xl border border-white/15 bg-black/40 px-4 py-2.5 text-sm
                   outline-none transition focus:border-gold-500/60"
      />
    </label>
  )
}

function NumberField({
  label,
  hint,
  value,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string
  hint?: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (v: number) => void
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between">
        <span className="text-sm font-semibold text-slate-200">{label}</span>
        <span className="font-display text-lg text-gold-400 tnum">{value}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-gold-500"
      />
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  )
}

/** 접속할 때마다 둘 중 하나가 뜬다. */
const QUOTES = [
  {
    ko: '포커는 카드가 아니라, 사람과 상대하는 게임이다.',
    en: 'Poker is played with men, not with cards.',
    author: '도일 브런슨',
  },
  {
    ko: '인생은 좋은 카드를 잡는 것이 아니라, 때로는 나쁜 카드로도 게임을 멋지게 이끌어가는 것이다.',
    en: 'Life is not a matter of holding good cards, but sometimes, playing a poor hand well.',
    author: '잭 런던',
  },
]

function Epigraph() {
  // 마운트 시 한 번만 뽑는다. 리렌더마다 바뀌면 산만하다.
  const [quote] = useState(() => QUOTES[Math.floor(Math.random() * QUOTES.length)])

  return (
    <figure className="mx-auto mt-7 max-w-md text-center">
      <blockquote className="text-[13px] leading-relaxed text-slate-400">{quote.ko}</blockquote>
      <figcaption className="mt-1.5 text-[11px] italic leading-relaxed text-slate-600">
        {quote.en}
        <span className="not-italic"> — {quote.author}</span>
      </figcaption>
    </figure>
  )
}

function ToggleField({
  label,
  hint,
  value,
  onChange,
}: {
  label: string
  hint?: string
  value: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <div>
      <button
        onClick={() => onChange(!value)}
        className="flex w-full items-center justify-between gap-3 text-left"
      >
        <span className="text-sm font-semibold text-slate-200">{label}</span>
        <span
          className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
            value ? 'bg-gold-500' : 'bg-white/15'
          }`}
        >
          <span
            className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
              value ? 'translate-x-[22px]' : 'translate-x-0.5'
            }`}
          />
        </span>
      </button>
      {hint && <p className="mt-1 text-xs leading-relaxed text-slate-500">{hint}</p>}
    </div>
  )
}

function ConnectingNote() {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 p-3 text-sm text-slate-400">
      <Loader2 className="h-4 w-4 animate-spin text-gold-400" />
      서버를 깨우는 중입니다… 무료 호스팅은 첫 접속에 최대 1분이 걸릴 수 있습니다.
    </div>
  )
}

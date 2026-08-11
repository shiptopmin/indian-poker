/**
 * Web Audio API 로 효과음을 즉석에서 합성한다.
 *
 * 음원 파일을 쓰지 않는 이유:
 *  - 번들 용량이 늘지 않고, 저작권 문제가 없다
 *  - 로딩 지연이 없어 액션과 소리가 어긋나지 않는다
 *
 * 브라우저는 사용자 제스처 전에는 오디오를 막으므로,
 * AudioContext 는 첫 재생 시점(= 버튼 클릭 이후)에 만든다.
 */

const MUTE_KEY = 'indian-poker:muted'
const MASTER_VOLUME = 0.3

export type SoundName =
  | 'click'
  | 'deal'
  | 'chip'
  | 'raise'
  | 'check'
  | 'fold'
  | 'flip'
  | 'collect'
  | 'penalty'
  | 'win'
  | 'lose'
  | 'draw'
  | 'tick'

interface ToneOptions {
  type?: OscillatorType
  gain?: number
  delay?: number
  sweepTo?: number
  attack?: number
}

interface NoiseOptions {
  filter?: BiquadFilterType
  freq?: number
  sweepTo?: number
  q?: number
  gain?: number
  delay?: number
}

class SoundEngine {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private noiseBuffer: AudioBuffer | null = null
  private muted: boolean = readMuted()
  private listeners = new Set<(muted: boolean) => void>()

  // ------------------------------------------------------------------ //
  isMuted(): boolean {
    return this.muted
  }

  setMuted(value: boolean): void {
    this.muted = value
    try {
      localStorage.setItem(MUTE_KEY, value ? '1' : '0')
    } catch {
      /* 시크릿 모드 등에서 저장 실패해도 동작에는 지장 없음 */
    }
    this.listeners.forEach((fn) => fn(value))
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted)
    if (!this.muted) this.play('click')
    return this.muted
  }

  subscribe(fn: (muted: boolean) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  // ------------------------------------------------------------------ //
  private ensure(): AudioContext | null {
    if (this.muted) return null
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return null
      try {
        this.ctx = new Ctor()
      } catch {
        return null
      }
      this.master = this.ctx.createGain()
      this.master.gain.value = MASTER_VOLUME
      this.master.connect(this.ctx.destination)
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
    return this.ctx
  }

  private getNoise(ctx: AudioContext): AudioBuffer {
    if (!this.noiseBuffer) {
      const length = Math.floor(ctx.sampleRate * 0.5)
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
      const data = buffer.getChannelData(0)
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1
      this.noiseBuffer = buffer
    }
    return this.noiseBuffer
  }

  /** 사인/삼각/사각파 한 음 */
  private tone(freq: number, duration: number, opts: ToneOptions = {}): void {
    const ctx = this.ensure()
    if (!ctx || !this.master) return

    const { type = 'sine', gain = 0.5, delay = 0, sweepTo, attack = 0.004 } = opts
    const start = ctx.currentTime + delay

    const osc = ctx.createOscillator()
    osc.type = type
    osc.frequency.setValueAtTime(freq, start)
    if (sweepTo !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(1, sweepTo), start + duration)
    }

    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, start)
    env.gain.exponentialRampToValueAtTime(gain, start + attack)
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration)

    osc.connect(env).connect(this.master)
    osc.start(start)
    osc.stop(start + duration + 0.02)
  }

  /** 필터를 통과시킨 노이즈 — 칩, 카드 등 타격/마찰음 */
  private noise(duration: number, opts: NoiseOptions = {}): void {
    const ctx = this.ensure()
    if (!ctx || !this.master) return

    const { filter = 'bandpass', freq = 1500, sweepTo, q = 1, gain = 0.5, delay = 0 } = opts
    const start = ctx.currentTime + delay

    const src = ctx.createBufferSource()
    src.buffer = this.getNoise(ctx)

    const biquad = ctx.createBiquadFilter()
    biquad.type = filter
    biquad.frequency.setValueAtTime(freq, start)
    if (sweepTo !== undefined) {
      biquad.frequency.exponentialRampToValueAtTime(Math.max(20, sweepTo), start + duration)
    }
    biquad.Q.value = q

    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, start)
    env.gain.exponentialRampToValueAtTime(gain, start + 0.005)
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration)

    src.connect(biquad).connect(env).connect(this.master)
    src.start(start)
    src.stop(start + duration + 0.02)
  }

  /** 칩 하나가 테이블에 떨어지는 소리 */
  private chipHit(delay: number, pitch = 1): void {
    this.noise(0.06, { freq: 2200 * pitch, q: 5, gain: 0.35, delay })
    this.tone(320 * pitch, 0.05, { type: 'triangle', gain: 0.18, delay })
  }

  // ------------------------------------------------------------------ //
  play(name: SoundName): void {
    if (this.muted) return

    switch (name) {
      case 'click':
        this.noise(0.03, { filter: 'highpass', freq: 2000, gain: 0.2 })
        break

      case 'deal': // 카드 두 장 배분
        this.noise(0.13, { filter: 'highpass', freq: 700, sweepTo: 3200, gain: 0.3 })
        this.noise(0.13, { filter: 'highpass', freq: 700, sweepTo: 3200, gain: 0.3, delay: 0.11 })
        break

      case 'chip': // 콜
        this.chipHit(0)
        this.chipHit(0.055, 0.94)
        break

      case 'raise': // 베팅 / 레이즈 — 칩을 더 쌓는 느낌
        this.chipHit(0)
        this.chipHit(0.05, 0.96)
        this.chipHit(0.1, 1.06)
        this.chipHit(0.15, 0.9)
        break

      case 'check': // 테이블을 두 번 두드림
        this.noise(0.05, { filter: 'lowpass', freq: 500, gain: 0.4 })
        this.noise(0.05, { filter: 'lowpass', freq: 500, gain: 0.35, delay: 0.13 })
        break

      case 'fold': // 카드를 내려놓음
        this.noise(0.2, { filter: 'lowpass', freq: 900, sweepTo: 250, gain: 0.35 })
        this.tone(150, 0.16, { type: 'sine', gain: 0.16, sweepTo: 90 })
        break

      case 'flip': // 쇼다운 카드 뒤집기
        this.noise(0.18, { filter: 'bandpass', freq: 900, sweepTo: 4200, q: 1.2, gain: 0.45 })
        break

      case 'collect': // 팟을 쓸어담음
        this.noise(0.4, { filter: 'bandpass', freq: 1600, sweepTo: 500, q: 1.5, gain: 0.3 })
        for (let i = 0; i < 5; i++) {
          this.chipHit(0.03 + i * 0.055, 0.88 + Math.random() * 0.3)
        }
        break

      case 'penalty': // 10 벌칙 — 묵직하게 내리꽂는 소리
        this.tone(190, 0.55, { type: 'sawtooth', gain: 0.3, sweepTo: 48 })
        this.tone(95, 0.5, { type: 'sine', gain: 0.35, sweepTo: 40 })
        this.noise(0.3, { filter: 'lowpass', freq: 1400, sweepTo: 180, gain: 0.4 })
        break

      case 'win': // 상승 아르페지오
        ;[523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
          this.tone(f, 0.3, { type: 'triangle', gain: 0.3, delay: i * 0.09 })
        })
        break

      case 'lose': // 하강
        ;[440, 392, 329.63, 261.63].forEach((f, i) => {
          this.tone(f, 0.34, { type: 'triangle', gain: 0.26, delay: i * 0.11 })
        })
        break

      case 'draw': // 무승부 — 같은 음 두 번
        this.tone(440, 0.2, { type: 'triangle', gain: 0.24 })
        this.tone(440, 0.26, { type: 'triangle', gain: 0.24, delay: 0.16 })
        break

      case 'tick': // 시간 촉박
        this.tone(1250, 0.035, { type: 'square', gain: 0.12 })
        break
    }
  }
}

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1'
  } catch {
    return false
  }
}

export const sound = new SoundEngine()

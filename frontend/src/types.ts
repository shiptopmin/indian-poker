export type Phase = 'WAITING' | 'BETTING' | 'ROUND_END' | 'GAME_OVER'
export type Difficulty = 'easy' | 'normal' | 'genius'
export type Mode = 'single' | 'multi'

export interface LogEntry {
  id: number
  kind: string
  text: string
  seat: number | null
  round: number
  amount?: number
}

export interface LastResult {
  type: 'fold' | 'showdown'
  winner: number | null
  folder: number | null
  potWon: number
  penalty: number
  revealed: boolean
  cards: [number | null, number | null]
  draw: boolean
  carryover?: number
}

export interface SeatInfo {
  index: number
  name: string
  occupied: boolean
  connected: boolean
  isBot: boolean
  wantsRematch: boolean
}

export interface GameStats {
  rounds: number
  showdowns: number
  folds: [number, number]
  penalties: [number, number]
  biggestPot: number
  peakChips: [number, number]
}

export interface GameConfig {
  startChips: number
  ante: number
  maxRaises: number
  penaltyCard: number
  penaltyChips: number
  turnSeconds: number
  showCounting: boolean
}

export interface Persona {
  key: string
  label: string
  description: string
}

export interface GameState {
  phase: Phase
  roundNo: number
  you: number
  names: string[]
  chips: number[]
  bets: number[]
  pot: number
  turn: number | null
  isMyTurn: boolean
  firstPlayer: number
  myCard: number | null
  opponentCard: number | null
  toCall: number
  minRaise: number
  maxRaise: number
  raisesUsed: number
  maxRaises: number
  legalActions: string[]
  /** 카운팅 표시를 끄면 서버가 아예 보내지 않는다 */
  showCounting: boolean
  deckRemaining: number | null
  unseenCounts: Record<string, number> | null
  lastResult: LastResult | null
  winner: number | null
  log: LogEntry[]
  stats: GameStats
  config: GameConfig
  deadline: number | null
  serverTime: number
  roomId: string
  mode: Mode
  difficulty: Difficulty | null
  /** 게임이 끝난 뒤에만 내려온다 (싱글 플레이 전용) */
  opponentPersona: Persona | null
  seats: SeatInfo[]
}

export interface RoomOptions {
  startChips: number
  ante: number
  maxRaises: number
  turnSeconds: number
  showCounting: boolean
}

export const DEFAULT_OPTIONS: RoomOptions = {
  startChips: 20,
  ante: 1,
  maxRaises: 4,
  turnSeconds: 30,
  showCounting: true,
}

export const DIFFICULTY_META: Record<
  Difficulty,
  { label: string; tagline: string; description: string }
> = {
  easy: {
    label: '쉬움',
    tagline: '입문',
    description: '거의 무작위로 플레이합니다. 블러프는 드뭅니다.',
  },
  normal: {
    label: '보통',
    tagline: '계산형',
    description: '상대 카드와 남은 덱을 계산해 손해 보는 판은 접습니다.',
  },
  genius: {
    label: '지니어스',
    tagline: '심리전',
    description: '카드 카운팅 · 기대값 최적화 · 블러프 · 상대 성향 학습까지 수행합니다.',
  },
}

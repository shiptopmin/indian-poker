import type { RoomOptions } from '../types'

const rawApi = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:8000'
export const API_URL = rawApi.replace(/\/+$/, '')

const rawWs = import.meta.env.VITE_WS_URL as string | undefined
export const WS_URL = (rawWs ?? API_URL.replace(/^http/, 'ws')).replace(/\/+$/, '')

const PLAYER_ID_KEY = 'indian-poker:playerId'
const NICKNAME_KEY = 'indian-poker:nickname'

export function getPlayerId(): string {
  let id = localStorage.getItem(PLAYER_ID_KEY)
  if (!id) {
    id =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `p-${Math.random().toString(36).slice(2)}-${Date.now()}`
    localStorage.setItem(PLAYER_ID_KEY, id)
  }
  return id
}

export function loadNickname(): string {
  return localStorage.getItem(NICKNAME_KEY) ?? ''
}

export function saveNickname(name: string): void {
  localStorage.setItem(NICKNAME_KEY, name)
}

/** Render 무료 티어는 콜드 스타트가 있어 첫 요청이 느릴 수 있다. */
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  })
  if (!res.ok) {
    throw new Error(`서버 오류 (${res.status})`)
  }
  return (await res.json()) as T
}

export async function createRoom(options: RoomOptions): Promise<{ roomId: string }> {
  return request('/api/rooms', { method: 'POST', body: JSON.stringify(options) })
}

export async function checkRoom(code: string): Promise<{
  exists: boolean
  full?: boolean
  started?: boolean
  message?: string
}> {
  return request(`/api/rooms/${encodeURIComponent(code)}`)
}

export async function wakeServer(): Promise<boolean> {
  try {
    await request('/healthz')
    return true
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------- //

export interface SocketHandlers {
  onMessage: (data: any) => void
  onStatus: (status: 'connecting' | 'open' | 'reconnecting' | 'closed') => void
  onFatal: (message: string) => void
}

const MAX_RETRIES = 12

export class GameSocket {
  private ws: WebSocket | null = null
  private retries = 0
  private manualClose = false
  private retryTimer: number | null = null

  constructor(
    private readonly url: string,
    private readonly handlers: SocketHandlers,
  ) {}

  connect(): void {
    this.handlers.onStatus(this.retries === 0 ? 'connecting' : 'reconnecting')

    let socket: WebSocket
    try {
      socket = new WebSocket(this.url)
    } catch {
      this.scheduleRetry()
      return
    }
    this.ws = socket

    socket.onopen = () => {
      this.retries = 0
      this.handlers.onStatus('open')
    }

    socket.onmessage = (event) => {
      try {
        this.handlers.onMessage(JSON.parse(event.data as string))
      } catch {
        /* 파싱 실패한 프레임은 무시 */
      }
    }

    socket.onerror = () => {
      /* onclose 에서 함께 처리 */
    }

    socket.onclose = () => {
      this.ws = null
      if (this.manualClose) {
        this.handlers.onStatus('closed')
        return
      }
      this.scheduleRetry()
    }
  }

  private scheduleRetry(): void {
    if (this.retries >= MAX_RETRIES) {
      this.handlers.onStatus('closed')
      this.handlers.onFatal(
        '서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요. (무료 호스팅은 첫 접속에 최대 1분이 걸릴 수 있습니다)',
      )
      return
    }
    this.retries += 1
    this.handlers.onStatus('reconnecting')
    const delay = Math.min(1000 * this.retries, 5000)
    this.retryTimer = window.setTimeout(() => this.connect(), delay)
  }

  send(message: Record<string, unknown>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false
    this.ws.send(JSON.stringify(message))
    return true
  }

  close(): void {
    this.manualClose = true
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer)
      this.retryTimer = null
    }
    if (this.ws) {
      try {
        this.ws.send(JSON.stringify({ type: 'leave' }))
      } catch {
        /* 이미 닫힌 경우 무시 */
      }
      this.ws.close()
      this.ws = null
    }
    this.handlers.onStatus('closed')
  }
}

export function buildSingleUrl(
  difficulty: string,
  options: RoomOptions,
  nickname: string,
): string {
  const params = new URLSearchParams({
    difficulty,
    playerId: getPlayerId(),
    name: nickname || '나',
    startChips: String(options.startChips),
    ante: String(options.ante),
    maxRaises: String(options.maxRaises),
    turnSeconds: String(options.turnSeconds),
    showCounting: String(options.showCounting),
  })
  return `${WS_URL}/ws/single?${params.toString()}`
}

export function buildMultiUrl(roomId: string, nickname: string): string {
  const params = new URLSearchParams({
    playerId: getPlayerId(),
    name: nickname || '플레이어',
  })
  return `${WS_URL}/ws/game/${encodeURIComponent(roomId)}?${params.toString()}`
}

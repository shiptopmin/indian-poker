import { create } from 'zustand'
import {
  GameSocket,
  buildMultiUrl,
  buildSingleUrl,
  checkRoom,
  createRoom,
  loadNickname,
  saveNickname,
  wakeServer,
} from './lib/net'
import { DEFAULT_OPTIONS, type Difficulty, type GameState, type RoomOptions } from './types'

type Screen = 'lobby' | 'game'
type Status = 'idle' | 'connecting' | 'reconnecting' | 'open' | 'closed'

let socket: GameSocket | null = null

interface Store {
  screen: Screen
  status: Status
  state: GameState | null
  toast: string | null
  fatal: string | null
  busy: boolean
  nickname: string
  options: RoomOptions
  pendingRoomId: string | null

  setNickname: (name: string) => void
  setOptions: (patch: Partial<RoomOptions>) => void
  showToast: (message: string | null) => void
  clearFatal: () => void

  startSingle: (difficulty: Difficulty) => Promise<void>
  hostRoom: () => Promise<void>
  joinRoom: (code: string) => Promise<void>
  act: (action: 'bet' | 'call' | 'die', amount?: number) => void
  rematch: () => void
  leave: () => void
}

const useStoreImpl = create<Store>((set, get) => {
  const connect = (url: string, roomId: string | null) => {
    socket?.close()
    socket = new GameSocket(url, {
      onMessage: (data) => {
        if (data?.type === 'state') {
          set({ state: data.state as GameState, screen: 'game' })
        } else if (data?.type === 'error') {
          if (data.fatal) {
            socket?.close()
            socket = null
            set({ fatal: data.message, screen: 'lobby', status: 'closed', busy: false })
          } else {
            set({ toast: data.message })
          }
        }
      },
      onStatus: (status) => set({ status }),
      onFatal: (message) => set({ fatal: message, screen: 'lobby', busy: false }),
    })
    set({ pendingRoomId: roomId, screen: 'game', state: null, toast: null, fatal: null })
    socket.connect()
  }

  return {
    screen: 'lobby',
    status: 'idle',
    state: null,
    toast: null,
    fatal: null,
    busy: false,
    nickname: loadNickname(),
    options: { ...DEFAULT_OPTIONS },
    pendingRoomId: null,

    setNickname: (name) => {
      saveNickname(name)
      set({ nickname: name })
    },

    setOptions: (patch) => set((s) => ({ options: { ...s.options, ...patch } })),

    showToast: (message) => set({ toast: message }),

    clearFatal: () => set({ fatal: null }),

    // ------------------------------------------------------------------ //
    startSingle: async (difficulty) => {
      set({ busy: true, fatal: null })
      // Render 무료 티어 콜드 스타트 대비: WS 연결 전에 서버를 한 번 깨운다.
      await wakeServer()
      connect(buildSingleUrl(difficulty, get().options, get().nickname), null)
      set({ busy: false })
    },

    hostRoom: async () => {
      set({ busy: true, fatal: null })
      try {
        await wakeServer()
        const { roomId } = await createRoom(get().options)
        connect(buildMultiUrl(roomId, get().nickname), roomId)
      } catch {
        set({ fatal: '방을 만들지 못했습니다. 백엔드 서버 주소를 확인해 주세요.' })
      } finally {
        set({ busy: false })
      }
    },

    joinRoom: async (code) => {
      const roomId = code.trim().toUpperCase()
      if (roomId.length !== 6) {
        set({ toast: '방 코드는 6자리입니다.' })
        return
      }
      set({ busy: true, fatal: null })
      try {
        await wakeServer()
        const info = await checkRoom(roomId)
        if (!info.exists) {
          set({ toast: '존재하지 않는 방 코드입니다.' })
          return
        }
        if (info.full) {
          set({ toast: '이미 두 명이 참가 중인 방입니다.' })
          return
        }
        connect(buildMultiUrl(roomId, get().nickname), roomId)
      } catch {
        set({ fatal: '서버에 연결하지 못했습니다. 백엔드 주소를 확인해 주세요.' })
      } finally {
        set({ busy: false })
      }
    },

    // ------------------------------------------------------------------ //
    act: (action, amount = 0) => {
      const ok = socket?.send({ type: 'action', action, amount })
      if (!ok) set({ toast: '서버와 연결이 끊겼습니다. 재연결 중입니다…' })
    },

    rematch: () => {
      socket?.send({ type: 'rematch' })
    },

    leave: () => {
      socket?.close()
      socket = null
      set({
        screen: 'lobby',
        state: null,
        status: 'idle',
        pendingRoomId: null,
        toast: null,
      })
    },
  }
})

export const useStore = useStoreImpl

// 개발 모드에서만 콘솔/자동화로 스토어를 조작할 수 있게 노출한다.
// 프로덕션 번들에서는 이 블록이 통째로 제거된다.
if (import.meta.env.DEV) {
  ;(window as unknown as Record<string, unknown>).__gameStore = useStoreImpl
}

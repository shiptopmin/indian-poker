import { useEffect, useRef, useState } from 'react'
import { sound, type SoundName } from '../lib/sound'
import type { GameState } from '../types'

/** 음소거 상태를 컴포넌트에 연결한다. */
export function useMuted(): [boolean, () => void] {
  const [muted, setMuted] = useState(sound.isMuted())
  useEffect(() => sound.subscribe(setMuted), [])
  return [muted, () => sound.toggleMute()]
}

/** 서버 로그 종류 → 효과음 */
function soundForLog(kind: string): SoundName | null {
  switch (kind) {
    case 'round':
      return 'deal'
    case 'bet':
      return 'raise'
    case 'call':
      return 'chip'
    case 'check':
      return 'check'
    case 'die':
      return 'fold'
    case 'penalty':
      return 'penalty'
    case 'showdown':
      return 'flip'
    default:
      return null
  }
}

/**
 * 진행 기록에 새로 추가된 항목을 보고 효과음을 낸다.
 *
 * 서버가 보내는 로그를 그대로 쓰기 때문에, 내 액션과 상대 액션이
 * 같은 방식으로 소리 난다. 클라이언트가 따로 판단할 게 없다.
 */
export function useGameSounds(state: GameState | null): void {
  const lastIdRef = useRef<number | null>(null)
  const gameOverRef = useRef(false)

  useEffect(() => {
    if (!state) {
      lastIdRef.current = null
      gameOverRef.current = false
      return
    }

    const log = state.log
    if (log.length === 0) return

    const newestId = log[log.length - 1].id

    // 첫 렌더(또는 재접속)에서는 밀린 로그를 한꺼번에 재생하지 않는다.
    if (lastIdRef.current === null) {
      lastIdRef.current = newestId
      return
    }
    // 재대결하면 서버가 엔진을 새로 만들어 id 가 1부터 다시 시작한다.
    // 기준을 갱신하지 않으면 "새 로그 없음"으로 판단해 소리가 영영 멎는다.
    if (newestId < lastIdRef.current) {
      lastIdRef.current = 0
    }
    if (newestId <= lastIdRef.current) return

    const fresh = log.filter((entry) => entry.id > lastIdRef.current!)
    lastIdRef.current = newestId

    fresh.forEach((entry, i) => {
      const name = soundForLog(entry.kind)
      if (!name) return
      // 한 번에 여러 건이 도착하면 겹치지 않게 살짝 어긋나게 재생
      window.setTimeout(() => sound.play(name), i * 90)
    })

    // 라운드 정산 결과
    const result = fresh.find((entry) => entry.kind === 'result')
    if (result) {
      window.setTimeout(
        () => sound.play(state.lastResult?.draw ? 'draw' : 'collect'),
        fresh.length * 90 + 120,
      )
    }
  }, [state])

  // 게임 종료 팡파르는 한 번만
  useEffect(() => {
    if (!state) return
    if (state.phase !== 'GAME_OVER') {
      gameOverRef.current = false
      return
    }
    if (gameOverRef.current) return
    gameOverRef.current = true
    window.setTimeout(() => {
      sound.play(state.winner === state.you ? 'win' : state.winner === null ? 'draw' : 'lose')
    }, 500)
  }, [state])
}

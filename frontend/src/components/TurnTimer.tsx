import { useEffect, useRef, useState } from 'react'
import { sound } from '../lib/sound'

interface Props {
  /** 서버 기준 마감 시각(unix 초). null 이면 타이머 없음 */
  deadline: number | null
  /** 서버가 이 상태를 만든 시각(unix 초). 시계 오차 보정용 */
  serverTime: number
  total: number
}

export function TurnTimer({ deadline, serverTime, total }: Props) {
  // 서버-클라이언트 시계 차이를 피하려고, 남은 시간을 받은 뒤 로컬에서 센다.
  const startedAt = useRef(0)
  const initial = useRef(0)
  const lastTick = useRef(-1)
  const [remaining, setRemaining] = useState(0)

  useEffect(() => {
    if (deadline === null) {
      setRemaining(0)
      return
    }
    initial.current = Math.max(0, deadline - serverTime)
    startedAt.current = performance.now()
    lastTick.current = -1
    setRemaining(initial.current)

    const id = window.setInterval(() => {
      const elapsed = (performance.now() - startedAt.current) / 1000
      const left = Math.max(0, initial.current - elapsed)
      setRemaining(left)

      // 마지막 5초는 매초 초침 소리로 압박을 준다
      const whole = Math.ceil(left)
      if (whole <= 5 && whole >= 1 && whole !== lastTick.current) {
        lastTick.current = whole
        sound.play('tick')
      }
    }, 100)
    return () => window.clearInterval(id)
  }, [deadline, serverTime])

  if (deadline === null) return null

  const ratio = Math.max(0, Math.min(1, remaining / total))
  const urgent = remaining <= 10
  const size = 44
  const stroke = 4
  const r = (size - stroke) / 2
  const circumference = 2 * Math.PI * r

  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="rgba(255,255,255,0.12)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={urgent ? '#fb7185' : '#eab308'}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - ratio)}
          style={{ transition: 'stroke-dashoffset 0.1s linear' }}
        />
      </svg>
      <span
        className={`absolute inset-0 flex items-center justify-center font-display text-sm tnum
                    ${urgent ? 'text-rose-300' : 'text-gold-400'}`}
      >
        {Math.ceil(remaining)}
      </span>
    </div>
  )
}

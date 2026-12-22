import { useCallback, useEffect, useRef, useState } from 'react'
import { chooseAction, type Level } from '../ai'
import {
  applyAction,
  createGame,
  forcedAction,
  SEATS,
  timeoutAction,
  viewFor,
  type Action,
  type NewGameOptions,
  type Seat,
  type SeatView,
} from '../engine'
import { startCountdown } from './countdown'
import type { TableSession } from './types'

const PLAYER: Seat = 0

export interface LocalSessionOptions {
  seed: number
  /** 電腦出牌（與聽牌後自動打牌）前的停頓。 */
  delayMs: number
  /** 電腦難度；省略為一般。 */
  level?: Level
  rules?: NewGameOptions['rules']
  setup?: NewGameOptions['setup']
  /** 玩家每次決定的秒數，時間到代打；省略或 0 代表不限時（練習模式）。 */
  thinkSeconds?: number
}

export function useLocalSession({ seed, delayMs, level, rules, setup, thinkSeconds = 0 }: LocalSessionOptions): TableSession {
  const [game, setGame] = useState(() => createGame({ seed, rules, setup }))
  const act = useCallback((action: Action) => setGame((state) => applyAction(state, action)), [])

  useEffect(() => {
    for (const seat of SEATS) {
      const view = viewFor(game, seat)
      const action = seat === PLAYER ? forcedAction(view) : chooseAction(view, level)
      if (!action) continue
      const timer = setTimeout(() => act(action), delayMs)
      return () => clearTimeout(timer)
    }
  }, [game, delayMs, level, act])

  const view = viewFor(game, PLAYER)
  const secondsLeft = useThinkingTime(view, thinkSeconds, act)

  return { view, act, secondsLeft }
}

/** 輪到玩家決定時倒數，時間到代打。 */
function useThinkingTime(view: SeatView, seconds: number, act: (action: Action) => void): number | null {
  const [left, setLeft] = useState<{ decision: string; seconds: number } | null>(null)
  const action = seconds > 0 && !forcedAction(view) ? timeoutAction(view) : null
  // 別家回應時牌局物件會換，但玩家面對的還是同一個決定，不能重算時間。
  const decision = action
    ? JSON.stringify([view.legalActions, view.wallRemaining, view.players.map((p) => p.river.length)])
    : null

  const expired = useRef(action)
  expired.current = action

  useEffect(() => {
    if (decision === null) return
    return startCountdown(seconds, {
      onTick: (value) => setLeft({ decision, seconds: value }),
      onExpire: () => act(expired.current!),
    })
  }, [decision, seconds, act])

  return left && left.decision === decision ? left.seconds : null
}

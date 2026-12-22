import { useCallback, useEffect, useState } from 'react'
import { chooseAction, type Level } from '../ai'
import {
  applyAction,
  createGame,
  forcedAction,
  SEATS,
  viewFor,
  type Action,
  type NewGameOptions,
  type Seat,
} from '../engine'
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
}

export function useLocalSession({ seed, delayMs, level, rules, setup }: LocalSessionOptions): TableSession {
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

  return { view: viewFor(game, PLAYER), act }
}

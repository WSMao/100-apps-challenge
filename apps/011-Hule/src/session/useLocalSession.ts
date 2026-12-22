import { useCallback, useEffect, useState } from 'react'
import { chooseAction } from '../ai'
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
  rules?: NewGameOptions['rules']
  setup?: NewGameOptions['setup']
}

export function useLocalSession({ seed, delayMs, rules, setup }: LocalSessionOptions): TableSession {
  const [game, setGame] = useState(() => createGame({ seed, rules, setup }))
  const act = useCallback((action: Action) => setGame((state) => applyAction(state, action)), [])

  useEffect(() => {
    for (const seat of SEATS) {
      const view = viewFor(game, seat)
      const action = seat === PLAYER ? forcedAction(view) : chooseAction(view)
      if (!action) continue
      const timer = setTimeout(() => act(action), delayMs)
      return () => clearTimeout(timer)
    }
  }, [game, delayMs, act])

  return { view: viewFor(game, PLAYER), act }
}

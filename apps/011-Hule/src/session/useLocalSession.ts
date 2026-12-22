import { useCallback, useEffect, useState } from 'react'
import { chooseAction } from '../ai'
import { applyAction, createGame, SEATS, viewFor, type Action, type Seat } from '../engine'
import type { TableSession } from './types'

const PLAYER: Seat = 0

export interface LocalSessionOptions {
  seed: number
  /** 電腦出牌前的停頓。 */
  delayMs: number
}

export function useLocalSession({ seed, delayMs }: LocalSessionOptions): TableSession {
  const [game, setGame] = useState(() => createGame({ seed }))
  const act = useCallback((action: Action) => setGame((state) => applyAction(state, action)), [])

  useEffect(() => {
    for (const seat of SEATS) {
      if (seat === PLAYER) continue
      const action = chooseAction(viewFor(game, seat))
      if (!action) continue
      const timer = setTimeout(() => act(action), delayMs)
      return () => clearTimeout(timer)
    }
  }, [game, delayMs, act])

  return { view: viewFor(game, PLAYER), act }
}

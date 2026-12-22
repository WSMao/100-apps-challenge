import type { Action } from './actions'
import type { Seat } from './seats'
import type { GameState } from './state'
import { sortTiles } from './tiles'

/** seat 現在可以做的所有動作。新增動作種類時在這裡加入產生規則。 */
export function legalActions(state: GameState, seat: Seat): Action[] {
  if (state.result) return [{ type: 'next-hand' }]
  if (seat !== state.turn) return []
  return [...new Set(sortTiles(state.players[seat]!.hand))].map((tile) => ({ type: 'discard', seat, tile }))
}

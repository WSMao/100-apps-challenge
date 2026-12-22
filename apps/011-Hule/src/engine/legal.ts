import type { Action } from './actions'
import { pendingOptions } from './claims'
import { isWinningHand, readyDiscards } from './hand'
import type { Seat } from './seats'
import type { GameState } from './state'
import { sortTiles } from './tiles'

/** seat 現在可以做的所有動作。新增動作種類時在這裡加入產生規則。 */
export function legalActions(state: GameState, seat: Seat): Action[] {
  if (state.result) return [{ type: 'next-hand' }]
  if (state.claim) {
    const { tile } = state.claim
    const options = pendingOptions(state.claim, seat)
    if (options.length === 0) return []
    return [...options, 'pass' as const].map((type) => ({ type, seat, tile }))
  }
  if (seat !== state.turn) return []

  const { hand, ready } = state.players[seat]!
  const actions: Action[] = []
  if (canSelfDraw(state)) {
    actions.push({ type: 'hu', seat, tile: state.drawn! }, { type: 'pass', seat, tile: state.drawn! })
  }
  const discards = ready ? [state.drawn!] : [...new Set(sortTiles(hand))]
  actions.push(...discards.map((tile) => ({ type: 'discard' as const, seat, tile })))
  if (!ready) {
    actions.push(...readyDiscards(hand).map((tile) => ({ type: 'declare-ready' as const, seat, tile })))
  }
  return actions
}

/** 輪到的座位能否自摸。按過之後 passedWin 為真，直到下次摸牌。 */
export function canSelfDraw(state: GameState): boolean {
  const player = state.players[state.turn]!
  return state.drawn !== null && !player.passedWin && isWinningHand(player.hand)
}

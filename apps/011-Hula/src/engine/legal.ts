import type { Action } from './actions'
import { chowChoices, pendingOptions } from './claims'
import { isWinningHand, kongKeepsWaits, readyDiscards } from './hand'
import { isMatchOver } from './match'
import { isOpeningReady } from './scoring'
import type { Seat } from './seats'
import type { GameState } from './state'
import { removeTiles, sortTiles, type Tile } from './tiles'
import { canDrawReplacement } from './wall'

/** seat 現在可以做的所有動作。新增動作種類時在這裡加入產生規則。 */
export function legalActions(state: GameState, seat: Seat): Action[] {
  if (state.result) return isMatchOver(state) ? [] : [{ type: 'next-hand' }]
  if (state.claim) {
    const { tile } = state.claim
    const options = pendingOptions(state.claim, seat)
    if (options.length === 0) return []
    const calls = options.flatMap((type): Action[] =>
      type === 'chow'
        ? chowChoices(state.players[seat]!.hand, tile).map((using) => ({ type, seat, tile, using }))
        : [{ type, seat, tile }],
    )
    // 天聽、地聽不得過水：能胡時沒有「過」。
    return mustWin(state, seat) && options.includes('hu') ? calls : [...calls, { type: 'pass', seat, tile }]
  }
  if (seat !== state.turn) return []

  const { hand, melds, ready } = state.players[seat]!
  const actions: Action[] = []
  const selfDraw = canSelfDraw(state)
  if (selfDraw && mustWin(state, seat)) return [{ type: 'hu', seat, tile: state.drawn! }]
  const kongs = kongChoices(state).map((tile) => ({ type: 'kong' as const, seat, tile }))
  if (selfDraw) actions.push({ type: 'hu', seat, tile: state.drawn! })
  actions.push(...kongs)
  if (selfDraw || kongs.length > 0) actions.push({ type: 'pass', seat, tile: state.drawn! })
  const discards = ready ? [state.drawn!] : [...new Set(sortTiles(hand))]
  actions.push(...discards.map((tile) => ({ type: 'discard' as const, seat, tile })))
  if (!ready) {
    actions.push(...readyDiscards(hand, melds.flatMap((meld) => meld.tiles)).map((tile) => ({ type: 'declare-ready' as const, seat, tile })))
  }
  return actions
}

const mustWin = (state: GameState, seat: Seat) => isOpeningReady(state.players[seat]!.readyAt)

/** 輪到的座位可以暗槓或加槓的牌：只限摸牌後；宣告聽牌後只能槓剛摸到且不改變聽牌的牌。 */
function kongChoices(state: GameState): Tile[] {
  const { hand, melds, ready } = state.players[state.turn]!
  const { drawn } = state
  if (drawn === null || state.kongDeclined || !canDrawReplacement(state)) return []
  const kongs = [...new Set(sortTiles(hand))].filter(
    (tile) =>
      hand.filter((other) => other === tile).length === 4 ||
      melds.some((meld) => meld.type === 'pung' && meld.claimed === tile),
  )
  if (!ready || !kongs.includes(drawn)) return ready ? [] : kongs
  const before = removeTiles(hand, [drawn])
  return kongKeepsWaits(before, melds.flatMap((meld) => meld.tiles), drawn) ? [drawn] : []
}

/** 輪到的座位能否自摸。按過之後 passedWin 為真，直到下次摸牌。 */
export function canSelfDraw(state: GameState): boolean {
  const player = state.players[state.turn]!
  return state.drawn !== null && !player.passedWin && isWinningHand(player.hand)
}

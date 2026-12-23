/** 高手做大台的目標：手上大半是同一門加字牌時，改做混一色（或清一色）。 */
import { SUITS, type SeatView, type Suit, type Tile } from '../engine'

/** 手牌與副露裡同一門加字牌要有這麼多張才值得做。 */
const ENOUGH = 14

export const offSuit = (tile: Tile, suit: Suit) => tile.length === 2 && tile[0] !== suit

export function flushTarget(view: SeatView): Suit | null {
  // 牌牆快見底時來不及換牌。
  if (view.wallRemaining < 40) return null
  const melded = view.players[view.seat]!.melds.flatMap((meld) => meld.tiles ?? [])
  return (
    SUITS.find(
      (suit) =>
        !melded.some((tile) => offSuit(tile, suit)) &&
        [...view.hand, ...melded].filter((tile) => !offSuit(tile, suit)).length >= ENOUGH,
    ) ?? null
  )
}

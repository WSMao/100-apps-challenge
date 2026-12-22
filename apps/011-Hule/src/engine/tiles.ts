/** 牌以字串代碼表示：m 萬、p 筒、s 索，字牌 E S W N（風）、Z 中、F 發、P 白。 */
export const SUITS = ['m', 'p', 's'] as const
export const RANKS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const
export const WINDS = ['E', 'S', 'W', 'N'] as const
export const DRAGONS = ['Z', 'F', 'P'] as const

export type Suit = (typeof SUITS)[number]
export type Rank = (typeof RANKS)[number]
export type Wind = (typeof WINDS)[number]
export type Dragon = (typeof DRAGONS)[number]
export type Tile = `${Suit}${Rank}` | Wind | Dragon

/** 34 種牌，依理牌順序。 */
export const TILE_KINDS: readonly Tile[] = [
  ...SUITS.flatMap((suit) => RANKS.map((rank): Tile => `${suit}${rank}`)),
  ...WINDS,
  ...DRAGONS,
]

export function sortTiles(tiles: readonly Tile[]): Tile[] {
  return [...tiles].sort((a, b) => TILE_KINDS.indexOf(a) - TILE_KINDS.indexOf(b))
}

/** 牌以字串代碼表示：m 萬、p 筒、s 索，字牌 E S W N（風）、Z 中、F 發、P 白；h1–h8 花牌（春夏秋冬梅蘭竹菊）。 */
export const SUITS = ['m', 'p', 's'] as const
export const RANKS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const
export const WINDS = ['E', 'S', 'W', 'N'] as const
export const DRAGONS = ['Z', 'F', 'P'] as const

export type Suit = (typeof SUITS)[number]
export type Rank = (typeof RANKS)[number]
export type Wind = (typeof WINDS)[number]
export type Dragon = (typeof DRAGONS)[number]
export const FLOWERS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h8'] as const
export type Flower = (typeof FLOWERS)[number]
export type Tile = `${Suit}${Rank}` | Wind | Dragon | Flower

/** 門風：莊家是東，依下家順序南、西、北。 */
export function seatWind(seat: number, dealer: number): Wind {
  return WINDS[(seat - dealer + 4) % 4]!
}

export function isFlower(tile: Tile): tile is Flower {
  return tile[0] === 'h'
}

/** 可留在手牌的 34 種牌（不含花牌），依理牌順序。 */
export const TILE_KINDS: readonly Tile[] = [
  ...SUITS.flatMap((suit) => RANKS.map((rank): Tile => `${suit}${rank}`)),
  ...WINDS,
  ...DRAGONS,
]

export function sortTiles(tiles: readonly Tile[]): Tile[] {
  return [...tiles].sort((a, b) => TILE_KINDS.indexOf(a) - TILE_KINDS.indexOf(b))
}

/** 從 tiles 各拿掉一張 taken。 */
export function removeTiles(tiles: readonly Tile[], taken: readonly Tile[]): Tile[] {
  const rest = [...tiles]
  for (const tile of taken) rest.splice(rest.indexOf(tile), 1)
  return rest
}

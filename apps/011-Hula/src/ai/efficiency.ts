/** 從座位可見狀態算看得到幾張、還有多少進張。 */
import { TILE_KINDS, waitingTiles, type SeatView, type Tile } from '../engine'
import { shanten } from './shanten'

/** 自己看得到的各牌張數：手牌、四家牌河與亮出的副露。 */
export function seenCounts(view: SeatView): (tile: Tile) => number {
  const seen = new Map<Tile, number>()
  const add = (tile: Tile) => seen.set(tile, (seen.get(tile) ?? 0) + 1)
  view.hand.forEach(add)
  for (const player of view.players) {
    player.river.forEach(add)
    for (const meld of player.melds) meld.tiles?.forEach(add)
  }
  return (tile) => seen.get(tile) ?? 0
}

/** 進張數：再摸到哪些沒看過的牌能更接近聽牌或胡牌，合計幾張。tiles 是 3n+1 張。 */
export function acceptance(tiles: readonly Tile[], melds: number, seen: (tile: Tile) => number): number {
  const current = shanten(tiles, melds)
  return TILE_KINDS.reduce((sum, kind) => {
    const left = 4 - seen(kind)
    // 手上沒有同張或鄰張的牌不可能讓手牌前進，不必算。
    if (left <= 0 || !tiles.some((tile) => touches(tile, kind))) return sum
    return shanten([...tiles, kind], melds) < current ? sum + left : sum
  }, 0)
}

const touches = (a: Tile, b: Tile) =>
  a === b || (a.length === 2 && a[0] === b[0] && Math.abs(Number(a[1]) - Number(b[1])) <= 2)

/** 聽牌手牌（3n+1 張）聽的牌還有幾張沒看到。 */
export function waitsLeft(tiles: readonly Tile[], melded: readonly Tile[], seen: (tile: Tile) => number): number {
  return waitingTiles(tiles, melded).reduce((sum, kind) => sum + Math.max(0, 4 - seen(kind)), 0)
}

/** 延展性：手牌的同張與鄰張（隔一張內）還有多少沒看到。 */
export function shape(tiles: readonly Tile[], seen: (tile: Tile) => number): number {
  return TILE_KINDS.reduce((sum, kind) => (tiles.some((tile) => touches(tile, kind)) ? sum + 4 - seen(kind) : sum), 0)
}

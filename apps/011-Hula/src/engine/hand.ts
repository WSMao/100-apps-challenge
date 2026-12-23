/**
 * 胡牌拆解與聽牌判定。牌局、台數、提示、猜聽牌、教學共用。
 * 只看「未亮出的牌」：副露後手牌較短，仍是若干組面子加一對將眼。
 */
import { sortTiles, TILE_KINDS, type Tile } from './tiles'

export interface Meld {
  type: 'chow' | 'pung'
  tiles: [Tile, Tile, Tile]
}

export interface Decomposition {
  pair: Tile
  melds: Meld[]
}

/** 這手牌（含胡的那張，3n+2 張）的所有拆法；不能胡時是空陣列。 */
export function decomposeHand(tiles: readonly Tile[]): Decomposition[] {
  if (tiles.length % 3 !== 2) return []
  const sorted = sortTiles(tiles)
  const found = new Map<string, Decomposition>()
  for (const pair of new Set(sorted)) {
    const rest = without(sorted, [pair, pair])
    if (!rest) continue
    for (const melds of meldSets(rest)) {
      const key = [pair, ...melds.map((meld) => meld.tiles.join('')).sort()].join()
      found.set(key, { pair, melds })
    }
  }
  return [...found.values()]
}

/** 和 decomposeHand 有沒有結果同義，但只數張數、不列出拆法（每次叫牌判斷都要問很多次）。 */
export function isWinningHand(tiles: readonly Tile[]): boolean {
  if (tiles.length % 3 !== 2) return false
  const counts = new Array<number>(TILE_KINDS.length).fill(0)
  for (const tile of tiles) counts[KIND_INDEX.get(tile)!]!++
  return counts.some((count, pair) => {
    if (count < 2) return false
    const rest = [...counts]
    rest[pair]! -= 2
    return allMelds(rest)
  })
}

const KIND_INDEX = new Map(TILE_KINDS.map((tile, index) => [tile, index]))

/** 張數能否全部分成面子：每種由小到大，湊不成刻子的餘數只能當順子的第一張。會改動 counts。 */
function allMelds(counts: number[]): boolean {
  return counts.every((count, index) => {
    const left = count % 3
    if (left === 0) return true
    // 前 27 種是數牌，每 9 種一門；8、9 與字牌不能起順子。
    if (index >= 27 || index % 9 > 6 || counts[index + 1]! < left || counts[index + 2]! < left) return false
    counts[index + 1]! -= left
    counts[index + 2]! -= left
    return true
  })
}

/** 聽牌：tiles（3n+1 張）再進哪些牌可以胡。依理牌順序。melded 是自己副露的牌，四張用完的不算。 */
export function waitingTiles(tiles: readonly Tile[], melded: readonly Tile[] = []): Tile[] {
  const held = [...tiles, ...melded]
  return TILE_KINDS.filter(
    (kind) => held.filter((tile) => tile === kind).length < 4 && isWinningHand([...tiles, kind]),
  )
}

/** 打掉後會聽牌的牌（tiles 為 3n+2 張）。 */
export function readyDiscards(tiles: readonly Tile[], melded: readonly Tile[] = []): Tile[] {
  return [...new Set(sortTiles(tiles))].filter((tile) => waitingTiles(without(tiles, [tile])!, melded).length > 0)
}

/** 聽牌中的 tiles（不含剛摸到的牌）把 kind 槓掉後，聽的牌是否完全不變。 */
export function kongKeepsWaits(tiles: readonly Tile[], melded: readonly Tile[], kind: Tile): boolean {
  const before = waitingTiles(tiles, melded)
  const after = waitingTiles(
    tiles.filter((tile) => tile !== kind),
    [...melded.filter((tile) => tile !== kind), kind, kind, kind, kind],
  )
  return before.join() === after.join()
}

/** 從 tiles 各拿掉一張 taken；不夠拿時回傳 null。 */
function without(tiles: readonly Tile[], taken: readonly Tile[]): Tile[] | null {
  const rest = [...tiles]
  for (const tile of taken) {
    const index = rest.indexOf(tile)
    if (index < 0) return null
    rest.splice(index, 1)
  }
  return rest
}

/** 把理好的牌全部分成面子的所有分法：最小的那張一定屬於某個刻子或順子。 */
function meldSets(tiles: readonly Tile[]): Meld[][] {
  const [first] = tiles
  if (!first) return [[]]
  const candidates: Meld[] = [{ type: 'pung', tiles: [first, first, first] }]
  if (first.length === 2) {
    const rank = Number(first[1])
    if (rank <= 7) {
      const second = `${first[0]}${rank + 1}` as Tile
      const third = `${first[0]}${rank + 2}` as Tile
      candidates.push({ type: 'chow', tiles: [first, second, third] })
    }
  }
  return candidates.flatMap((meld) => {
    const rest = without(tiles, meld.tiles)
    return rest ? meldSets(rest).map((others) => [meld, ...others]) : []
  })
}

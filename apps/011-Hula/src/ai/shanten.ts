import { TILE_KINDS, type Tile } from '../engine'

const KIND_INDEX = new Map(TILE_KINDS.map((tile, index) => [tile, index]))

/**
 * 向聽數：未亮出的牌距離聽牌還差幾張。0 是聽牌，-1 是已胡。
 * melds 是已副露的組數。3n+2 張時等於打掉最好那張後的結果。
 */
export function shanten(tiles: readonly Tile[], melds: number): number {
  const counts = new Array<number>(TILE_KINDS.length).fill(0)
  for (const tile of tiles) counts[KIND_INDEX.get(tile)!]!++
  const need = 5 - melds
  // 四組花色各自拆好再合併：shapes[面子數, 有無將眼] = 最多幾個搭子。
  let total: Shapes = new Map([[0, 0]])
  for (const [start, end] of [[0, 9], [9, 18], [18, 27], [27, 34]] as const) {
    const merged: Shapes = new Map()
    for (const [a, partialsA] of total) {
      for (const [b, partialsB] of shapesOf(counts.slice(start, end), start < 27)) {
        if ((a & 1) + (b & 1) > 1) continue
        keep(merged, a + b, partialsA + partialsB)
      }
    }
    total = merged
  }
  let best = 2 * need
  for (const [key, partials] of total) {
    const sets = Math.min(key >> 1, need)
    best = Math.min(best, 2 * need - 2 * sets - Math.min(partials, need - sets) - (key & 1))
  }
  return best
}

/** 鍵是 面子數 × 2 + 有無將眼。 */
type Shapes = Map<number, number>

const cache = new Map<string, Shapes>()

function keep(shapes: Shapes, key: number, partials: number) {
  if (partials > (shapes.get(key) ?? -1)) shapes.set(key, partials)
}

/** 一組花色（或字牌）的所有拆法：由最小的牌開始，拆面子、搭子、將眼或當孤張。 */
function shapesOf(counts: number[], sequences: boolean): Shapes {
  const key = `${sequences}${counts.join('')}`
  const cached = cache.get(key)
  if (cached) return cached

  const shapes: Shapes = new Map()
  cache.set(key, shapes)
  const index = counts.findIndex((count) => count > 0)
  if (index < 0) {
    shapes.set(0, 0)
    return shapes
  }
  const branch = (offsets: number[], sets: number, partials: number, pair: number) => {
    const rest = [...counts]
    for (const offset of offsets) {
      if (!rest[index + offset]) return
      rest[index + offset]!--
    }
    for (const [other, found] of shapesOf(rest, sequences)) {
      if (pair && other & 1) continue
      keep(shapes, other + sets * 2 + pair, found + partials)
    }
  }
  branch([0], 0, 0, 0)
  branch([0, 0, 0], 1, 0, 0)
  branch([0, 0], 0, 0, 1)
  branch([0, 0], 0, 1, 0)
  if (sequences) {
    branch([0, 1, 2], 1, 0, 0)
    branch([0, 1], 0, 1, 0)
    branch([0, 2], 0, 1, 0)
  }
  return shapes
}

/**
 * 找出「離目前手牌最近的成牌」：在指定的台型限制下，湊成面子與將眼最少要再進幾張。
 * 牌用 TILE_KINDS 順序的張數陣列表示。
 */
import { TILE_KINDS, type Tile } from '../engine'

/** 萬、筒、索、字牌在張數陣列裡的起訖。 */
const GROUPS = [[0, 9], [9, 18], [18, 27], [27, 34]] as const

export interface Shape {
  /** 可以用的花色群（0 萬、1 筒、2 索、3 字牌）。 */
  groups: readonly number[]
  chows: boolean
  pungs: boolean
  /** 一定要有的字牌刻子。 */
  triplets?: readonly Tile[]
  /** 將眼一定是這幾種字牌之一。 */
  pairs?: readonly Tile[]
}

export interface Target {
  /** 還要進幾張。 */
  missing: number
  /** 成牌時未亮出的牌。 */
  tiles: Tile[]
}

interface Partial {
  cost: number
  picks: number[]
}

/**
 * have 是手上各牌張數，limit 是最多拿得到幾張（手上加上還沒看到的），sets 是還需要幾組面子。
 * 湊不出來時回傳 null。
 */
export function closestTarget(have: readonly number[], limit: readonly number[], sets: number, shape: Shape): Target | null {
  let total = new Map<number, Partial>([[0, { cost: 0, picks: [] }]])
  GROUPS.forEach(([start, end], group) => {
    const found = cachedShapes(have, limit, start, end, sets, shape, shape.groups.includes(group))
    const merged = new Map<number, Partial>()
    for (const [a, left] of total) {
      for (const [b, right] of found) {
        if ((a & 1) + (b & 1) > 1 || (a >> 1) + (b >> 1) > sets) continue
        keep(merged, a + b, { cost: left.cost + right.cost, picks: [...left.picks, ...right.picks] })
      }
    }
    total = merged
  })
  const best = total.get(sets * 2 + 1)
  if (!best) return null
  return { missing: best.cost, tiles: best.picks.flatMap((count, i) => Array<Tile>(count).fill(TILE_KINDS[i]!)) }
}

function keep<K>(map: Map<K, Partial>, key: K, next: Partial) {
  const current = map.get(key)
  if (!current || next.cost < current.cost) map.set(key, next)
}

const cache = new Map<string, Map<number, Partial>>()
const CACHE_LIMIT = 20000

/** 同一群牌在不同台型、不同打法之間大多一樣，算過就記著。 */
function cachedShapes(...args: Parameters<typeof groupShapes>): Map<number, Partial> {
  const [have, limit, start, end, sets, shape, allowed] = args
  const within = (tiles: readonly Tile[] = []) => tiles.join('')
  const honors = start === 27
  const key = [
    start,
    have.slice(start, end).join(''),
    limit.slice(start, end).join(''),
    sets,
    allowed,
    allowed && shape.chows && !honors,
    allowed && shape.pungs,
    honors ? within(shape.triplets) : '',
    shape.pairs ? (honors ? within(shape.pairs) : 'none') : 'any',
  ].join()
  let found = cache.get(key)
  if (!found) {
    if (cache.size >= CACHE_LIMIT) cache.clear()
    cache.set(key, (found = groupShapes(...args)))
  }
  return found
}

/** 一群牌的拆法。鍵是 面子數 × 2 + 有無將眼，值是最少缺幾張與用了哪些牌。 */
function groupShapes(
  have: readonly number[],
  limit: readonly number[],
  start: number,
  end: number,
  sets: number,
  shape: Shape,
  allowed: boolean,
): Map<number, Partial> {
  const honors = start === 27
  // 狀態：前兩張各起了幾組順子、面子數、有無將眼。
  type State = Partial & { previous: number; before: number; count: number; pair: number }
  let states = new Map<string, State>([['', { previous: 0, before: 0, count: 0, pair: 0, cost: 0, picks: [] }]])
  for (let i = start; i < end; i++) {
    const tile = TILE_KINDS[i]!
    const canChow = allowed && !honors && shape.chows && i - start <= 6
    const required = shape.triplets?.includes(tile) ?? false
    const canPair = allowed && (!shape.pairs || shape.pairs.includes(tile))
    const next = new Map<string, State>()
    for (const state of states.values()) {
      for (let chows = 0; chows <= (canChow ? 4 : 0); chows++) {
        for (let pung = required ? 1 : 0; pung <= (allowed && (shape.pungs || required) ? 1 : 0); pung++) {
          for (let pair = 0; pair <= (canPair && !state.pair ? 1 : 0); pair++) {
            const used = chows + state.previous + state.before + 3 * pung + 2 * pair
            const count = state.count + chows + pung
            if (used > limit[i]! || count > sets) continue
            const entry = {
              previous: chows,
              before: state.previous,
              count,
              pair: state.pair + pair,
              cost: state.cost + Math.max(0, used - have[i]!),
              picks: [...state.picks, used],
            }
            const key = `${entry.previous},${entry.before},${entry.count},${entry.pair}`
            const current = next.get(key)
            if (!current || entry.cost < current.cost) next.set(key, entry)
          }
        }
      }
    }
    states = next
  }
  const shapes = new Map<number, Partial>()
  for (const state of states.values()) keep(shapes, state.count * 2 + state.pair, state)
  return shapes
}

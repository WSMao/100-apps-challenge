/**
 * 各打法可能做到的台型與台數：逐一找出各台型最近的成牌，交給引擎的 scoreHand 算台。
 * 一律以放槍胡計，不含自摸、莊家台與連莊台。
 */
import {
  DRAGONS,
  scoreHand,
  sortTiles,
  TILE_KINDS,
  WINDS,
  type HandScore,
  type ScoreItem,
  type SeatView,
  type Tile,
} from '../engine'
import { closestTarget, type Shape } from './targets'

/** 一種可能胡成的牌型。 */
export interface Prospect {
  items: ScoreItem[]
  tai: number
  /** 還要進幾張才胡得到。 */
  missing: number
  /** 聽牌時是胡哪一張。 */
  tile?: Tile
}

/** 聽牌中的 rest 胡 tile 值幾台。 */
export function waitProspect(score1: Scorer, rest: readonly Tile[], tile: Tile): Prospect[] {
  const score = score1([...rest, tile], tile)
  return score ? [{ ...score, missing: 1, tile }] : []
}

/** 比最快的胡法多繞超過這麼多張的台型不列。 */
const DETOUR = 4

/**
 * 還沒聽牌的 rest 可能做到的台型，由近到遠；較遠的只在台數更高時列出。
 * unseen 是各牌還沒看到的張數。
 */
export function reachableProspects(
  view: SeatView,
  score1: Scorer,
  rest: readonly Tile[],
  unseen: readonly number[],
): Prospect[] {
  const me = view.players[view.seat]!
  const have = TILE_KINDS.map((kind) => rest.filter((tile) => tile === kind).length)
  const limit = have.map((count, i) => count + unseen[i]!)
  const sets = 5 - me.melds.length
  const exposed = me.melds.map((meld) => meld.tiles![0]!)

  const targets = shapesFor(view, exposed).flatMap((shape) => closestTarget(have, limit, sets, shape) ?? [])
  const nearest = Math.min(...targets.map((target) => target.missing))
  // 算台很花時間：繞太遠的不算，同一副牌只算一次。
  const near = new Map(
    targets.filter((target) => target.missing <= nearest + DETOUR).map((target) => [target.tiles.join(), target]),
  )
  const found = [...near.values()].flatMap((target): Prospect[] => {
    // 最後進哪一張會影響獨聽、暗刻：取台數最高的。
    const scores = TILE_KINDS.flatMap((kind, i) => {
      if (target.tiles.filter((tile) => tile === kind).length <= have[i]!) return []
      return score1(target.tiles, kind) ?? []
    })
    const best = scores.sort((a, b) => b.tai - a.tai)[0]
    return best ? [{ ...best, missing: target.missing }] : []
  })

  found.sort((a, b) => a.missing - b.missing || b.tai - a.tai)
  const ladder: Prospect[] = []
  for (const prospect of found) {
    if (ladder.length === 0 || prospect.tai > ladder.at(-1)!.tai) ladder.push(prospect)
  }
  return ladder
}

/** 要試的台型限制。exposed 是每組副露的第一張。 */
function shapesFor(view: SeatView, exposed: readonly Tile[]): Shape[] {
  const melds = view.players[view.seat]!.melds
  const all = [0, 1, 2, 3]
  const groupOf = (tile: Tile) => Math.floor(TILE_KINDS.indexOf(tile) / 9)
  const fits = (groups: number[]) => exposed.every((tile) => groups.includes(groupOf(tile)))

  const flushes = [[0], [1], [2], [3], [0, 3], [1, 3], [2, 3]].filter(fits)
  const shapes: Shape[] = [
    { groups: all, chows: true, pungs: true },
    ...flushes.map((groups) => ({ groups, chows: true, pungs: true })),
  ]
  if (melds.every((meld) => meld.type !== 'chow')) {
    shapes.push(...[all, ...flushes].map((groups) => ({ groups, chows: false, pungs: true })))
  }
  if (melds.every((meld) => meld.type === 'chow')) shapes.push({ groups: [0, 1, 2], chows: true, pungs: false })

  // 字牌台：指定刻子；已經碰出來的不用再湊。
  const honor = (triplets: readonly Tile[], pairs?: readonly Tile[]): Shape => ({
    groups: all,
    chows: true,
    pungs: true,
    triplets: triplets.filter((tile) => !exposed.includes(tile)),
    pairs,
  })
  const allBut = (kinds: readonly Tile[]) => kinds.map((left) => honor(kinds.filter((k) => k !== left), [left]))
  shapes.push(...[...DRAGONS, ...WINDS].map((tile) => honor([tile])))
  shapes.push(...allBut(DRAGONS), honor(DRAGONS), ...allBut(WINDS), honor(WINDS))
  return shapes
}

export type Scorer = (tiles: readonly Tile[], winningTile: Tile) => HandScore | null

/** 這個座位胡 tiles 值幾台。各打法常湊到同一副牌，同一次分析裡只算一次。 */
export function scorer(view: SeatView): Scorer {
  const me = view.players[view.seat]!
  const scored = new Map<string, HandScore | null>()
  return (tiles, winningTile) => {
    const key = `${sortTiles(tiles).join()}:${winningTile}`
    let score = scored.get(key)
    if (score === undefined) {
      score = scoreHand({
        hand: tiles,
        winningTile,
        selfDraw: false,
        // 自己的副露一定看得到牌。
        melds: me.melds.map((meld) => ({ ...meld, tiles: meld.tiles! })),
        seatWind: me.wind,
        roundWind: view.roundWind,
        flowers: me.flowers,
        flowerRule: view.rules.flowerRule,
        // 只要知道有宣告；天聽、地聽的時機這裡看不出來，一律當一般聽牌。
        readyAt: me.ready ? { discards: 1, tableDiscards: 8, called: true } : null,
      })
      scored.set(key, score)
    }
    return score
  }
}

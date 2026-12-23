/** 猜聽牌出題：隨機組一副胡牌、抽掉主花色的一張，不合難度就重抽。同一個種子出同一題。 */
import { RANKS, sortTiles, SUITS, TILE_KINDS, waitingTiles, type Suit, type Tile } from '../engine'
import { nextRandom } from '../engine/rng'

export type Level = 'easy' | 'medium' | 'hard'

interface LevelRule {
  id: Level
  name: string
  description: string
  /** 胡牌型裡有幾組面子來自主花色（將眼一律是主花色）。 */
  focusMelds: number[]
  /** 題目手牌中最長花色的張數範圍。 */
  suit: [min: number, max: number]
  /** 聽幾種牌。 */
  waits: [min: number, max: number]
}

export const LEVELS: LevelRule[] = [
  { id: 'easy', name: '初級', description: '聽 1–2 張', focusMelds: [1], suit: [0, 7], waits: [1, 2] },
  { id: 'medium', name: '中級', description: '聽 2–4 張', focusMelds: [2], suit: [7, 9], waits: [2, 4] },
  { id: 'hard', name: '高級', description: '近清一色，聽 3 張以上', focusMelds: [4, 5], suit: [13, 16], waits: [3, 34] },
]

export interface Puzzle {
  /** 理好的 16 張聽牌。 */
  tiles: Tile[]
  /** 全部的聽牌，依理牌順序。 */
  waits: Tile[]
  /** 出下一題用的種子。 */
  nextSeed: number
}

const within = (value: number, [min, max]: [number, number]) => value >= min && value <= max
const inSuit = (tiles: readonly Tile[], suit: Suit) => tiles.filter((tile) => tile.startsWith(suit))

export function generatePuzzle(level: Level, seed: number): Puzzle {
  const rule = LEVELS.find((entry) => entry.id === level)!
  let rng = seed
  const pick = <T>(items: readonly T[]): T => {
    const [value, next] = nextRandom(rng)
    rng = next
    return items[Math.floor(value * items.length)]!
  }

  for (;;) {
    const focus = pick(SUITS)
    const focusKinds = RANKS.map((rank): Tile => `${focus}${rank}`)
    const otherKinds = TILE_KINDS.filter((kind) => !focusKinds.includes(kind))
    const winning: Tile[] = []
    /** 湊一組面子：數牌一半機率出順子。超過四張就放棄，下次再抽。 */
    const addMeld = (kinds: readonly Tile[]) => {
      const first = pick(kinds)
      const rank = Number(first[1])
      const chow = rank <= 7 && pick([true, false])
      const meld = chow ? [0, 1, 2].map((i) => `${first[0]}${rank + i}` as Tile) : [first, first, first]
      const fits = meld.every((kind) => [...winning, ...meld].filter((tile) => tile === kind).length <= 4)
      if (fits) winning.push(...meld)
    }

    const focusSize = pick(rule.focusMelds) * 3
    while (winning.length < focusSize) addMeld(focusKinds)
    while (winning.length < 15) addMeld(otherKinds)
    const pair = pick(focusKinds)
    if (winning.filter((tile) => tile === pair).length > 2) continue
    winning.push(pair, pair)
    winning.splice(winning.indexOf(pick(inSuit(winning, focus))), 1)

    const tiles = sortTiles(winning)
    if (!within(Math.max(...SUITS.map((suit) => inSuit(tiles, suit).length)), rule.suit)) continue
    const waits = waitingTiles(tiles)
    if (within(waits.length, rule.waits)) return { tiles, waits, nextSeed: rng }
  }
}

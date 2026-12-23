import { describe, expect, it } from 'vitest'
import { isWinningHand, TILE_KINDS, type Tile } from '../engine'
import { generatePuzzle, LEVELS } from './puzzle'

const SEEDS = Array.from({ length: 200 }, (_, i) => i * 7919 + 1)
const copies = (tiles: readonly Tile[], kind: Tile) => tiles.filter((tile) => tile === kind).length

describe('猜聽牌出題', () => {
  it.each(LEVELS)('$name：每題都是合法的 16 張聽牌，答案不多不少', ({ id }) => {
    for (const seed of SEEDS) {
      const { tiles, waits } = generatePuzzle(id, seed)

      expect(tiles).toHaveLength(16)
      for (const kind of TILE_KINDS) {
        expect(copies(tiles, kind)).toBeLessThanOrEqual(4)
        const completes = copies(tiles, kind) < 4 && isWinningHand([...tiles, kind])
        expect(waits.includes(kind)).toBe(completes)
      }
      expect(waits.length).toBeGreaterThan(0)
    }
  })
})

/** 最多的那一門花色有幾張。 */
const longestSuit = (tiles: readonly Tile[]) =>
  Math.max(...['m', 'p', 's'].map((suit) => tiles.filter((tile) => tile.startsWith(suit)).length))

describe('難度與出題', () => {
  it('初級聽 1–2 張、單一花色不超過 7 張', () => {
    for (const seed of SEEDS) {
      const { tiles, waits } = generatePuzzle('easy', seed)
      expect([1, 2]).toContain(waits.length)
      expect(longestSuit(tiles)).toBeLessThanOrEqual(7)
    }
  })

  it('中級聽 2–4 張、主花色 7–9 張', () => {
    for (const seed of SEEDS) {
      const { tiles, waits } = generatePuzzle('medium', seed)
      expect([2, 3, 4]).toContain(waits.length)
      expect(longestSuit(tiles)).toBeGreaterThanOrEqual(7)
      expect(longestSuit(tiles)).toBeLessThanOrEqual(9)
    }
  })

  it('高級聽 3 張以上、主花色至少 13 張', () => {
    for (const seed of SEEDS) {
      const { tiles, waits } = generatePuzzle('hard', seed)
      expect(waits.length).toBeGreaterThanOrEqual(3)
      expect(longestSuit(tiles)).toBeGreaterThanOrEqual(13)
    }
  })

  it('同一個種子出同一題，下一個種子換一題', () => {
    const first = generatePuzzle('medium', 5)
    expect(generatePuzzle('medium', 5)).toEqual(first)
    expect(generatePuzzle('medium', first.nextSeed).tiles).not.toEqual(first.tiles)
  })
})

import { describe, expect, it } from 'vitest'
import { decomposeHand, isWinningHand, waitingTiles } from './hand'
import { shuffle } from './rng'
import { TILE_KINDS } from './tiles'

/** 快速判定要和完整拆解永遠一致；只從萬子和部分字牌抽牌，胡牌型才夠多。 */
describe('胡牌快速判定', () => {
  const pool = TILE_KINDS.filter((tile) => tile[0] === 'm' || tile === 'E' || tile === 'Z').flatMap((tile) => [tile, tile, tile, tile])

  it('和完整拆解的結果一致，聽牌清單也一樣', () => {
    let rng = 1
    let wins = 0
    for (let i = 0; i < 3000; i++) {
      const [tiles, next] = shuffle(pool, rng)
      rng = next
      const sample = tiles.slice(0, [2, 5, 8, 11][i % 4])
      const expected = decomposeHand(sample).length > 0
      if (expected) wins++
      expect(isWinningHand(sample)).toBe(expected)
      const waiting = sample.slice(1)
      expect(waitingTiles(waiting)).toEqual(
        TILE_KINDS.filter((kind) => waiting.filter((t) => t === kind).length < 4 && decomposeHand([...waiting, kind]).length > 0),
      )
    }
    expect(wins).toBeGreaterThan(50)
  })
})

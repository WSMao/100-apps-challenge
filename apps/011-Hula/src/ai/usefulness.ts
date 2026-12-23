import type { Tile } from '../engine'

/** 這張牌跟手上其他牌的關聯：對子、相鄰、隔一張。越低越該打。 */
export function usefulness(tile: Tile, hand: readonly Tile[]): number {
  const copies = hand.filter((other) => other === tile).length - 1
  let score = copies * 4
  if (tile.length === 2) {
    const rank = Number(tile[1])
    for (const other of hand) {
      if (other[0] !== tile[0] || other.length !== 2) continue
      const gap = Math.abs(Number(other[1]) - rank)
      if (gap === 1) score += 2
      else if (gap === 2) score += 1
    }
    // 同樣孤立時，先丟么九。
    score += (4 - Math.abs(5 - rank)) * 0.1
  }
  return score
}

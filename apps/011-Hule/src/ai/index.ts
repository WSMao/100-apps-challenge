import type { Action, SeatView, Tile } from '../engine'

/** 電腦對手：只看座位可見狀態，回傳一個合法動作；沒有事要做時回傳 null。 */
export function chooseAction(view: SeatView): Action | null {
  const hu = view.legalActions.find((action) => action.type === 'hu')
  if (hu) return hu

  let best: Action | null = null
  let bestScore = Infinity
  for (const action of view.legalActions) {
    if (action.type !== 'discard') continue
    const score = usefulness(action.tile, view.hand)
    if (score < bestScore) [best, bestScore] = [action, score]
  }
  return best
}

/** 這張牌跟手上其他牌的關聯：對子、相鄰、隔一張。越低越該打。 */
function usefulness(tile: Tile, hand: readonly Tile[]): number {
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

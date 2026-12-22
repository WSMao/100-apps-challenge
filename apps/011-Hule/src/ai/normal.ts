import { removeTiles, type Action, type SeatView, type Tile } from '../engine'
import { shanten } from './shanten'
import { usefulness } from './usefulness'

/** 一般：只追求牌效（離聽牌越近越好），不看別家。 */
export function chooseNormal(view: SeatView): Action | null {
  const hu = view.legalActions.find((action) => action.type === 'hu')
  if (hu) return hu

  const call = chooseCall(view)
  if (call) return call

  return chooseDiscard(view) ?? view.legalActions.find((action) => action.type === 'pass') ?? null
}

/** 先求打完離聽牌最近，一樣近的打跟其他牌最沒關聯的。 */
function chooseDiscard(view: SeatView): Action | null {
  const melds = view.players[view.seat]!.melds.length
  let best: Action | null = null
  let bestScore: [number, number] = [Infinity, Infinity]
  for (const action of view.legalActions) {
    if (action.type !== 'discard') continue
    const score: [number, number] = [
      shanten(removeTiles(view.hand, [action.tile]), melds),
      usefulness(action.tile, view.hand),
    ]
    if (score[0] < bestScore[0] || (score[0] === bestScore[0] && score[1] < bestScore[1])) {
      ;[best, bestScore] = [action, score]
    }
  }
  return best
}

/** 吃、碰、槓：吃碰要讓手牌更接近聽牌，槓只要沒有更遠；挑叫完最接近的。 */
function chooseCall(view: SeatView): Action | null {
  const melds = view.players[view.seat]!.melds.length
  const current = shanten(view.hand, melds)

  let best: Action | null = null
  let bestShanten = Infinity
  for (const action of view.legalActions) {
    if (action.type !== 'chow' && action.type !== 'pung' && action.type !== 'kong') continue
    const after = shantenAfter(view.hand, melds, action)
    const worthIt = action.type === 'kong' ? after <= current : after < current
    // 一樣近時槓優先：多摸一張。
    if (worthIt && (after < bestShanten || (after === bestShanten && action.type === 'kong'))) {
      ;[best, bestShanten] = [action, after]
    }
  }
  return best
}

function shantenAfter(
  hand: readonly Tile[],
  melds: number,
  action: Extract<Action, { type: 'chow' | 'pung' | 'kong' }>,
): number {
  if (action.type === 'chow') return shanten(removeTiles(hand, action.using), melds + 1)
  if (action.type === 'pung') return shanten(removeTiles(hand, [action.tile, action.tile]), melds + 1)
  const rest = hand.filter((tile) => tile !== action.tile)
  // 加槓只少手上那一張，副露組數不變；明槓、暗槓多一組。
  return shanten(rest, hand.length - rest.length === 1 ? melds : melds + 1)
}

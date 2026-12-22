import type { Action, SeatView } from '../engine'
import { usefulness } from './usefulness'

/** 新手：能胡就胡、看到能叫就叫，打牌只看手邊有沒有鄰居，不算離聽牌多遠。 */
export function chooseEasy(view: SeatView): Action | null {
  const first = (type: Action['type']) => view.legalActions.find((action) => action.type === type)
  const call = first('hu') ?? first('kong') ?? first('pung') ?? first('chow')
  if (call) return call

  let best: Action | null = null
  let bestScore = Infinity
  for (const action of view.legalActions) {
    if (action.type !== 'discard') continue
    const score = usefulness(action.tile, view.hand)
    if (score < bestScore) [best, bestScore] = [action, score]
  }
  return best ?? first('pass') ?? null
}

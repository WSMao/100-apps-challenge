import type { Action } from './actions'
import type { SeatView } from './view'

/**
 * 思考時間到時代打的動作：能胡就胡；輪到自己就打出剛摸到的牌（叫牌後沒有摸牌就打最右邊那張）；
 * 別人打的牌一律過。沒有要決定的事回傳 null。
 */
export function timeoutAction({ legalActions, drawn }: SeatView): Action | null {
  const hu = legalActions.find((action) => action.type === 'hu')
  if (hu) return hu
  const discards = legalActions.filter((action) => action.type === 'discard')
  return (
    discards.find((action) => action.tile === drawn) ??
    discards.at(-1) ??
    legalActions.find((action) => action.type === 'pass') ??
    null
  )
}

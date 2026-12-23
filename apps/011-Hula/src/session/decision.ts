/** 單機與裁判伺服器共用：辨認玩家面對的是哪一個決定，倒數才不會被別家的動作重置。 */
import { forcedAction, timeoutAction, type SeatView } from '../engine'

/** 需要計時的決定回傳穩定的識別字串；沒事要決定（或會自動執行）回傳 null。 */
export function decisionKey(view: SeatView): string | null {
  if (forcedAction(view) || !timeoutAction(view)) return null
  return JSON.stringify([view.legalActions, view.wallRemaining, view.players.map((p) => p.river.length)])
}

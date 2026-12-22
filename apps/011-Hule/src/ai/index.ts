import type { Action, SeatView } from '../engine'
import { chooseEasy } from './easy'
import { chooseHard } from './hard'
import type { Level } from './level'
import { chooseNormal } from './normal'

export { LEVELS, type Level } from './level'

const STRATEGIES: Record<Level, (view: SeatView) => Action | null> = {
  easy: chooseEasy,
  normal: chooseNormal,
  hard: chooseHard,
}

/** 電腦對手：只看座位可見狀態，回傳一個合法動作；沒有事要做時回傳 null。 */
export function chooseAction(view: SeatView, level: Level = 'normal'): Action | null {
  return STRATEGIES[level](view)
}

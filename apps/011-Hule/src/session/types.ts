import type { Action, SeatView } from '../engine'

/** 介面看到的一桌牌。單機由本機引擎實作，遠端由裁判伺服器的連線實作。 */
export interface TableSession {
  view: SeatView
  act: (action: Action) => void
}

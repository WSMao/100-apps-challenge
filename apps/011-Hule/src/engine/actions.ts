import type { Seat } from './seats'
import type { Tile } from './tiles'

/** 之後的胡、吃、碰、槓、宣告聽牌在此加入新的成員。 */
export type Action =
  | { type: 'discard'; seat: Seat; tile: Tile }
  /** 一局結束後開下一局，任何座位都可提出。 */
  | { type: 'next-hand' }

export class IllegalActionError extends Error {
  constructor(action: Action) {
    super(`不合法的動作：${JSON.stringify(action)}`)
    this.name = 'IllegalActionError'
  }
}

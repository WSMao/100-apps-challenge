import type { Seat } from './seats'
import type { Tile } from './tiles'

/** 之後的吃、碰、槓在此加入新的成員。 */
export type Action =
  | { type: 'discard'; seat: Seat; tile: Tile }
  /** 打出這張並宣告聽牌，之後自動打出摸到的牌。 */
  | { type: 'declare-ready'; seat: Seat; tile: Tile }
  /** tile 是胡的那張：自摸為剛摸到的牌，否則為別家打出的牌。 */
  | { type: 'hu'; seat: Seat; tile: Tile }
  /** 吃上家打出的 tile；using 是手上要湊成順子的兩張。 */
  | { type: 'chow'; seat: Seat; tile: Tile; using: readonly [Tile, Tile] }
  /** 明槓（叫別家打出的 tile）、暗槓或加槓（輪到自己時），由當下局面決定是哪一種。 */
  | { type: 'kong'; seat: Seat; tile: Tile }
  | { type: 'pung'; seat: Seat; tile: Tile }
  /** 放棄對 tile 胡、吃、碰、槓的機會。 */
  | { type: 'pass'; seat: Seat; tile: Tile }
  /** 一局結束後開下一局，任何座位都可提出。 */
  | { type: 'next-hand' }

export class IllegalActionError extends Error {
  constructor(action: Action) {
    super(`不合法的動作：${JSON.stringify(action)}`)
    this.name = 'IllegalActionError'
  }
}

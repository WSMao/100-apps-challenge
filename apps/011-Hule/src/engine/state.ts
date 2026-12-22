import type { Seat } from './seats'
import type { Tile, Wind } from './tiles'

export interface PlayerState {
  hand: readonly Tile[]
  river: readonly Tile[]
}

/** 胡牌結果之後在此加入。 */
export type HandResult = { type: 'draw'; reason: 'wall-exhausted' }

/** 裁判手上的完整牌局。只在引擎與伺服器內流動；給玩家、介面、電腦的一律用 viewFor。 */
export interface GameState {
  rng: number
  wall: readonly Tile[]
  players: readonly PlayerState[]
  dealer: Seat
  /** 連莊次數。 */
  dealerStreak: number
  roundWind: Wind
  turn: Seat
  /** turn 座位剛摸到、尚未打出的牌。 */
  drawn: Tile | null
  lastDiscard: { seat: Seat; tile: Tile } | null
  /** 非 null 表示這局已結束。 */
  result: HandResult | null
}

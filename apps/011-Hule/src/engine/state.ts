import type { RuleSettings } from './rules'
import type { Seat } from './seats'
import type { Flower, Tile, Wind } from './tiles'

export interface PlayerState {
  hand: readonly Tile[]
  river: readonly Tile[]
  flowers: readonly Flower[]
  /** 已宣告聽牌。 */
  ready: boolean
  /** 過水：放棄胡牌後，到自己下次摸牌前不能胡他人打出的牌。 */
  passedWin: boolean
}

export type ClaimType = 'hu'

/** 某張打出的牌正在等人回應。 */
export interface Claim {
  from: Seat
  tile: Tile
  options: Partial<Record<Seat, readonly ClaimType[]>>
  responses: Partial<Record<Seat, ClaimType | 'pass'>>
}

export interface Winner {
  seat: Seat
  /** 胡牌者的手牌，含胡的那張。 */
  hand: Tile[]
}

export type HandResult =
  | { type: 'draw'; reason: 'wall-exhausted' }
  /** from 是放槍者；null 表示自摸。 */
  | { type: 'win'; from: Seat | null; tile: Tile; winners: Winner[] }

/** 裁判手上的完整牌局。只在引擎與伺服器內流動；給玩家、介面、電腦的一律用 viewFor。 */
export interface GameState {
  rules: RuleSettings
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
  /** 非 null 時在等別家回應，下家尚未摸牌。 */
  claim: Claim | null
  /** 非 null 表示這局已結束。 */
  result: HandResult | null
}

import type { RuleSettings } from './rules'
import type { HandScore, ScoreItem } from './scoring'
import type { Seat } from './seats'
import type { Flower, Tile, Wind } from './tiles'

export interface ReadyAt {
  /** 宣告那張打出之前，自己已經打過幾張。 */
  discards: number
  /** 宣告那張打出之前，全桌已經打過幾張（地聽用）。 */
  tableDiscards: number
  /** 當時是否已有人吃、碰、槓（含暗槓）。 */
  called: boolean
}

export interface PlayerState {
  hand: readonly Tile[]
  river: readonly Tile[]
  melds: readonly CalledMeld[]
  flowers: readonly Flower[]
  /** 已宣告聽牌。 */
  ready: boolean
  /** 宣告聽牌當下的情況（天聽、地聽用）；沒宣告是 null。 */
  readyAt: ReadyAt | null
  /** 這局打過幾張牌；被叫走的也算。 */
  discards: number
  /** 過水：放棄胡牌後，到自己下次摸牌前不能胡他人打出的牌。 */
  passedWin: boolean
}

/** 一次打牌的公開紀錄：在場的人都看得到的先後順序（被叫走的也留著）。 */
export interface DiscardRecord {
  seat: Seat
  tile: Tile
  /** 打牌前摸過牌；false 表示是吃、碰之後直接打。 */
  drew: boolean
  /** 打這張的同時宣告聽牌。 */
  declared: boolean
}

export type ClaimType = 'hu' | 'kong' | 'pung' | 'chow'

/** 叫來的牌：claimed 是哪一張，from 是打出它的座位。 */
interface Taken {
  claimed: Tile
  from: Seat
}

/** 副露：吃、碰、槓後亮在桌面的牌組。加槓的 from 是當初被碰的座位。 */
export type CalledMeld =
  | ({ type: 'chow' | 'pung'; tiles: Tile[] } & Taken)
  | ({ type: 'kong'; kind: 'exposed' | 'added'; tiles: Tile[] } & Taken)
  | { type: 'kong'; kind: 'concealed'; tiles: Tile[] }

/** 某張打出的牌（或正要加槓的牌）在等人回應。 */
export interface Claim {
  from: Seat
  tile: Tile
  options: Partial<Record<Seat, readonly ClaimType[]>>
  responses: Partial<Record<Seat, ClaimType | 'pass'>>
  /** 喊吃的人選的手上兩張（只有下家能吃，所以最多一組）。 */
  chowUsing?: readonly [Tile, Tile]
  /** from 正在用 tile 加槓，只能搶胡。 */
  robbing: boolean
}

export interface WinningSeat {
  seat: Seat
  /** 胡牌者未亮出的手牌，含胡的那張。 */
  hand: Tile[]
  melds: CalledMeld[]
  discards: number
  readyAt: ReadyAt | null
}

/** 胡牌者與他的結算。 */
export interface Winner extends WinningSeat {
  /** 牌型台數（不含莊家台）。 */
  score: HandScore
  /** 莊家台與連莊台：只加在與莊家之間的付款；與莊家無關時是空的。 */
  dealerItems: ScoreItem[]
  /** 每一家付給他多少；tai 是那筆付款實際計的台數。 */
  payments: { from: Seat; tai: number; amount: number }[]
}

/** 胡牌當下的牌局情況，台數結算用。 */
export interface WinContext {
  /** 四家這局打出的總張數（天胡、地胡用）。 */
  totalDiscards: number
  /** 這局是否有人吃、碰、槓（含暗槓）。 */
  called: boolean
  /** 胡的是槓後補的牌（槓上開花）。 */
  afterKong: boolean
  /** 胡的是摸到花之後補的牌（同樣算槓上開花）。 */
  afterFlower: boolean
  /** 可摸的牌已經摸完：自摸為海底撈月。 */
  lastTile: boolean
  /** 搶槓胡。 */
  robbingKong: boolean
}

export type HandResult =
  | { type: 'draw'; reason: 'wall-exhausted' }
  /** from 是放槍者；null 表示自摸。deltas 是四家增減，依座位編號。 */
  | ({ type: 'win'; from: Seat | null; tile: Tile; winners: Winner[]; deltas: number[] } & WinContext)

/** 裁判手上的完整牌局。只在引擎與伺服器內流動；給玩家、介面、電腦的一律用 viewFor。 */
export interface GameState {
  rules: RuleSettings
  rng: number
  wall: readonly Tile[]
  players: readonly PlayerState[]
  dealer: Seat
  /** 開局的第一位莊家；莊位轉回他時換圈。 */
  firstDealer: Seat
  /** 連莊次數。 */
  dealerStreak: number
  roundWind: Wind
  turn: Seat
  /** turn 座位剛摸到、尚未打出的牌。 */
  drawn: Tile | null
  /** drawn 是槓後由牌尾補的牌（槓上開花用）。 */
  afterKong: boolean
  /** drawn 是摸到花之後補的牌。 */
  afterFlower: boolean
  /** 四家累計分數，依座位編號。 */
  scores: readonly number[]
  /** 輪到的人按過，這次摸牌不再提示胡與槓。 */
  kongDeclined: boolean
  lastDiscard: { seat: Seat; tile: Tile } | null
  /** 這局依序打出的牌。 */
  discardLog: readonly DiscardRecord[]
  /** 非 null 時在等別家回應，下家尚未摸牌。 */
  claim: Claim | null
  /** 非 null 表示這局已結束。 */
  result: HandResult | null
}

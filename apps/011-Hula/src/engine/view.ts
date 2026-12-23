import type { Action } from './actions'
import { legalActions } from './legal'
import { isMatchOver } from './match'
import type { RuleSettings } from './rules'
import { SEATS, type Seat } from './seats'
import type { CalledMeld, DiscardRecord, GameState, HandResult } from './state'
import { seatWind, sortTiles, type Flower, type Tile, type Wind } from './tiles'

/** 別家的暗槓只看得出有一組，tiles 為 null。 */
export type PublicMeld =
  | Exclude<CalledMeld, { kind: 'concealed' }>
  | { type: 'kong'; kind: 'concealed'; tiles: Tile[] | null }

/** 四家都看得到的資訊。 */
export interface PublicPlayer {
  seat: Seat
  /** 門風。 */
  wind: Wind
  handCount: number
  river: Tile[]
  melds: PublicMeld[]
  flowers: Flower[]
  ready: boolean
  /** 這桌到目前為止累計的分數。 */
  score: number
}

/** 某座位看得到的狀態。不得放入他人手牌、牌牆內容或亂數狀態。 */
export interface SeatView {
  seat: Seat
  /** 這桌的規則，開房時公開。 */
  rules: RuleSettings
  hand: Tile[]
  dealer: Seat
  dealerStreak: number
  roundWind: Wind
  turn: Seat
  wallRemaining: number
  /** 自己剛摸到的牌（包含在 hand 中）；不是自己摸的一律為 null。 */
  drawn: Tile | null
  lastDiscard: { seat: Seat; tile: Tile } | null
  /** 這局依序打出的牌，四家都看得到。 */
  discardLog: DiscardRecord[]
  /** 有人正在加槓、等別家決定要不要搶胡時的那張牌。 */
  robbing: { seat: Seat; tile: Tile } | null
  /** 自己是否在過水中。 */
  passedWin: boolean
  /** 依座位編號排列。 */
  players: PublicPlayer[]
  /** 這個座位現在可以做的動作。 */
  legalActions: Action[]
  result: HandResult | null
  /** 這局結束後一將也打完了，不再有下一局。 */
  matchOver: boolean
}

export function viewFor(state: GameState, seat: Seat): SeatView {
  return {
    seat,
    rules: state.rules,
    hand: sortTiles(state.players[seat]!.hand),
    dealer: state.dealer,
    dealerStreak: state.dealerStreak,
    roundWind: state.roundWind,
    turn: state.turn,
    wallRemaining: state.wall.length,
    drawn: state.turn === seat ? state.drawn : null,
    lastDiscard: state.lastDiscard && { ...state.lastDiscard },
    discardLog: [...state.discardLog],
    robbing: state.claim?.robbing ? { seat: state.claim.from, tile: state.claim.tile } : null,
    passedWin: state.players[seat]!.passedWin,
    players: SEATS.map((other) => ({
      seat: other,
      wind: seatWind(other, state.dealer),
      score: state.scores[other]!,
      handCount: state.players[other]!.hand.length,
      river: [...state.players[other]!.river],
      melds: state.players[other]!.melds.map((meld) =>
        other !== seat && meld.type === 'kong' && meld.kind === 'concealed' ? { ...meld, tiles: null } : meld,
      ),
      flowers: [...state.players[other]!.flowers],
      ready: state.players[other]!.ready,
    })),
    legalActions: legalActions(state, seat),
    result: state.result,
    matchOver: isMatchOver(state),
  }
}

/** 不需要玩家決定、應自動執行的動作：宣告聽牌後不能胡時打出摸到的牌。 */
export function forcedAction(view: SeatView): Action | null {
  const [only, ...others] = view.legalActions
  const ready = view.players[view.seat]!.ready
  return ready && others.length === 0 && only?.type === 'discard' ? only : null
}

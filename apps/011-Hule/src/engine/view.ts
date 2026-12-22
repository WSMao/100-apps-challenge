import type { Action } from './actions'
import { legalActions } from './legal'
import { SEATS, type Seat } from './seats'
import type { GameState, HandResult } from './state'
import { sortTiles, WINDS, type Tile, type Wind } from './tiles'

/** 四家都看得到的資訊。 */
export interface PublicPlayer {
  seat: Seat
  /** 門風。 */
  wind: Wind
  handCount: number
  river: Tile[]
}

/** 某座位看得到的狀態。不得放入他人手牌、牌牆內容或亂數狀態。 */
export interface SeatView {
  seat: Seat
  hand: Tile[]
  dealer: Seat
  dealerStreak: number
  roundWind: Wind
  turn: Seat
  wallRemaining: number
  /** 自己剛摸到的牌（包含在 hand 中）；不是自己摸的一律為 null。 */
  drawn: Tile | null
  lastDiscard: { seat: Seat; tile: Tile } | null
  /** 依座位編號排列。 */
  players: PublicPlayer[]
  /** 這個座位現在可以做的動作。 */
  legalActions: Action[]
  result: HandResult | null
}

export function viewFor(state: GameState, seat: Seat): SeatView {
  return {
    seat,
    hand: sortTiles(state.players[seat]!.hand),
    dealer: state.dealer,
    dealerStreak: state.dealerStreak,
    roundWind: state.roundWind,
    turn: state.turn,
    wallRemaining: state.wall.length,
    drawn: state.turn === seat ? state.drawn : null,
    lastDiscard: state.lastDiscard && { ...state.lastDiscard },
    players: SEATS.map((other) => ({
      seat: other,
      wind: WINDS[(other - state.dealer + 4) % 4]!,
      handCount: state.players[other]!.hand.length,
      river: [...state.players[other]!.river],
    })),
    legalActions: legalActions(state, seat),
    result: state.result,
  }
}

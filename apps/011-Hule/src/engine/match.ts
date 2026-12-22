/** 一將的流程：誰做莊、打到哪一圈、何時結束與名次。 */
import { nextSeat, SEATS, type Seat } from './seats'
import type { GameState, HandResult } from './state'
import { WINDS, type Wind } from './tiles'

/** 流局或莊家胡牌由莊家連莊，否則換下家做莊。 */
export function dealerStays(result: HandResult, dealer: Seat): boolean {
  return result.type === 'draw' || result.winners.some((winner) => winner.seat === dealer)
}

/** 下一局的莊家、連莊數與圈風。莊位轉回開局莊家就換下一圈。 */
export function nextDealership(state: GameState): { dealer: Seat; dealerStreak: number; roundWind: Wind } {
  const { dealer, dealerStreak, roundWind, firstDealer, result } = state
  if (dealerStays(result!, dealer)) return { dealer, dealerStreak: dealerStreak + 1, roundWind }
  const next = nextSeat(dealer)
  const wind = next === firstDealer ? WINDS[(WINDS.indexOf(roundWind) + 1) % WINDS.length]! : roundWind
  return { dealer: next, dealerStreak: 0, roundWind: wind }
}

/** 最後一圈的最後一個莊家下莊，這一將就打完了。 */
export function isMatchOver({ result, dealer, firstDealer, roundWind, rules }: GameState): boolean {
  return (
    result !== null &&
    !dealerStays(result, dealer) &&
    nextSeat(dealer) === firstDealer &&
    WINDS.indexOf(roundWind) >= rules.rounds - 1
  )
}

export interface Standing {
  seat: Seat
  score: number
  /** 第幾名；同分同名次。 */
  rank: number
}

/** 依總分由高到低排名，scores 依座位編號。 */
export function standings(scores: readonly number[]): Standing[] {
  return SEATS.map((seat) => ({
    seat,
    score: scores[seat]!,
    rank: 1 + scores.filter((other) => other > scores[seat]!).length,
  })).sort((a, b) => a.rank - b.rank || a.seat - b.seat)
}

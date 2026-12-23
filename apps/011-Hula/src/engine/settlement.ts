/** 胡牌後的結算：每位胡牌者的台數、向誰收多少、四家增減。 */
import { scoreHand, type ScoreItem } from './scoring'
import { SEATS, type Seat } from './seats'
import type { GameState, WinContext, Winner, WinningSeat } from './state'
import { seatWind, type Tile } from './tiles'

/** 連莊最多算這麼多次。 */
const MAX_STREAK = 10

/** 只算在與莊家之間的台：莊家，加上連 N 拉 N 的 2N。 */
export function dealerTaiItems(dealerStreak: number): ScoreItem[] {
  const streak = Math.min(dealerStreak, MAX_STREAK)
  const dealer = { name: '莊家', tai: 1 }
  return streak > 0 ? [dealer, { name: `連${streak}拉${streak}`, tai: streak * 2 }] : [dealer]
}

export function settle(
  state: GameState,
  from: Seat | null,
  tile: Tile,
  seated: readonly WinningSeat[],
  context: WinContext,
): { winners: Winner[]; deltas: number[] } {
  const { base, perTai } = state.rules
  const deltas = SEATS.map(() => 0)
  const winners = seated.map((winner): Winner => {
    const score = scoreHand({
      hand: winner.hand,
      winningTile: tile,
      selfDraw: from === null,
      melds: winner.melds,
      flowers: state.players[winner.seat]!.flowers,
      seatWind: seatWind(winner.seat, state.dealer),
      roundWind: state.roundWind,
      flowerRule: state.rules.flowerRule,
      readyAt: winner.readyAt,
      untouched: winner.discards === 0 && !context.called,
      replacement: context.afterKong || context.afterFlower,
      lastTile: context.lastTile,
      robbingKong: context.robbingKong,
    })!
    const losers = from === null ? SEATS.filter((seat) => seat !== winner.seat) : [from]
    const withDealer = winner.seat === state.dealer || losers.includes(state.dealer)
    const dealerItems = withDealer ? dealerTaiItems(state.dealerStreak) : []
    const dealerTai = dealerItems.reduce((sum, item) => sum + item.tai, 0)
    const payments = losers.map((loser) => {
      const involvesDealer = winner.seat === state.dealer || loser === state.dealer
      const tai = score.tai + (involvesDealer ? dealerTai : 0)
      return { from: loser, tai, amount: base + tai * perTai }
    })
    for (const payment of payments) {
      deltas[payment.from]! -= payment.amount
      deltas[winner.seat]! += payment.amount
    }
    return { ...winner, score, dealerItems, payments }
  })
  return { winners, deltas }
}

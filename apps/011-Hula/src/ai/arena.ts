/** 讓不同級別的電腦同桌對打（測試用）。 */
import { applyAction, createGame, SEATS, viewFor, type Action, type SeatView } from '../engine'
import { chooseAction, type Level } from './index'

type Decide = (view: SeatView, level: Level) => Action | null

/**
 * 兩個級別各坐兩家、交錯入座。每個種子打兩局、兩邊互換座位，同一副牌兩邊都拿過：
 * 座位與發牌的運氣完全抵消，打法相同時兩邊勝局必定相等。回傳各自胡牌的次數。
 */
export function duel(first: Level, second: Level, from: number, seeds: number, decide: Decide = chooseAction): [number, number] {
  const wins: [number, number] = [0, 0]
  for (let seed = from; seed < from + seeds; seed++) {
    for (const side of [0, 1]) {
      const sideOf = (seat: number) => (seat + side) % 2
      let game = createGame({ seed })
      for (;;) {
        const { result } = viewFor(game, 0)
        if (result) {
          if (result.type === 'win') for (const winner of result.winners) wins[sideOf(winner.seat)]!++
          break
        }
        let action: Action | null = null
        for (const seat of SEATS) if ((action = decide(viewFor(game, seat), sideOf(seat) === 0 ? first : second))) break
        game = applyAction(game, action!)
      }
    }
  }
  return wins
}

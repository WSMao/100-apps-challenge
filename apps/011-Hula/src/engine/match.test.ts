/** 一將的流程：連莊、換莊、換圈、打完結束與名次。 */
import { describe, expect, it } from 'vitest'
import { discard, hand, JUNK, perform, WAITS_N } from './fixtures'
import { applyAction, createGame, stackWall, standings, viewFor, type GameState, type Seat, type Wind } from './index'

interface Position {
  dealer: Seat
  firstDealer?: Seat
  roundWind?: Wind
  rounds?: number
}

/** 莊家打北風，下家胡：這一局莊家下莊。 */
function dealerLoses({ dealer, firstDealer, roundWind, rounds }: Position): GameState {
  const hands: (typeof WAITS_N)[] = [JUNK[0], WAITS_N, JUNK[1], JUNK[2]]
  const wall = stackWall({ dealer, hands: [0, 1, 2, 3].map((seat) => hands[(seat - dealer + 4) % 4]!), draws: hand('N') })
  const game = createGame({ seed: 1, rules: rounds ? { rounds } : {}, setup: { dealer, firstDealer, roundWind, wall } })
  return perform(discard(game, 'N'), ((dealer + 1) % 4) as Seat, 'hu')
}

const next = (game: GameState) => viewFor(applyAction(game, { type: 'next-hand' }), 0)

describe('一將', () => {
  it('莊家沒胡就換下家做莊，圈風不變', () => {
    expect(next(dealerLoses({ dealer: 0 }))).toMatchObject({ dealer: 1, dealerStreak: 0, roundWind: 'E' })
  })

  it('莊位轉回開局莊家時換下一圈', () => {
    expect(next(dealerLoses({ dealer: 1, firstDealer: 2 }))).toMatchObject({ dealer: 2, roundWind: 'S' })
    expect(next(dealerLoses({ dealer: 3, firstDealer: 0, roundWind: 'W' }))).toMatchObject({
      dealer: 0,
      roundWind: 'N',
    })
  })

  it.each([
    [1, 'E'],
    [2, 'S'],
    [4, 'N'],
  ] as const)('打 %i 圈時，%s 風圈最後一個莊家下莊就結束，不能再開下一局', (rounds, roundWind) => {
    const last = dealerLoses({ dealer: 3, firstDealer: 0, roundWind, rounds })

    expect(viewFor(last, 0)).toMatchObject({ matchOver: true, legalActions: [] })
    expect(() => applyAction(last, { type: 'next-hand' })).toThrow('不合法')
  })

  it('還有圈數沒打完時繼續', () => {
    const view = viewFor(dealerLoses({ dealer: 3, firstDealer: 0, rounds: 2 }), 0)

    expect(view).toMatchObject({ matchOver: false, legalActions: [{ type: 'next-hand' }] })
  })

  it('預設打 4 圈', () => {
    const view = viewFor(dealerLoses({ dealer: 3, firstDealer: 0, roundWind: 'W' }), 0)

    expect(view.matchOver).toBe(false)
  })

  it('名次依總分由高到低，同分同名次', () => {
    expect(standings([-100, 250, -250, 100])).toEqual([
      { seat: 1, score: 250, rank: 1 },
      { seat: 3, score: 100, rank: 2 },
      { seat: 0, score: -100, rank: 3 },
      { seat: 2, score: -250, rank: 4 },
    ])
    expect(standings([100, -100, 100, -100]).map(({ seat, rank }) => [seat, rank])).toEqual([
      [0, 1],
      [2, 1],
      [1, 3],
      [3, 3],
    ])
  })
})

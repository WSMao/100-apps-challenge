/** 天聽、地聽不得過水：能胡就只能胡。 */
import { describe, expect, it } from 'vitest'
import { discard, fixedGame, hand, JUNK, passAll, perform, WAITS_N } from './fixtures'
import { viewFor, type GameState, type Seat } from './index'

const actions = (game: GameState, seat: Seat) => viewFor(game, seat).legalActions.map((action) => action.type)

describe('天聽、地聽不得過水', () => {
  /** 莊家第一張就宣告聽北風。 */
  const declared = (draws: string) =>
    passAll(perform(fixedGame({ hands: [WAITS_N, ...JUNK], draws: hand(draws) }), 0, 'declare-ready', 'm9'))

  it('天聽者自摸時只能胡，不能過也不能打掉', () => {
    let game = declared('m9 p7 p7 p7 N')
    for (const tile of hand('p7 p7 p7')) game = passAll(discard(game, tile))

    expect(actions(game, 0)).toEqual(['hu'])
  })

  it('地聽者遇到別人打出聽的牌時只能胡', () => {
    let game = fixedGame({ hands: [JUNK[0], WAITS_N, JUNK[1], JUNK[2]], draws: hand('s2 m9 p7 p7 N') })
    game = passAll(discard(game, 's2'))
    game = passAll(perform(game, 1, 'declare-ready', 'm9'))
    for (const tile of hand('p7 p7')) game = passAll(discard(game, tile))
    game = discard(game, 'N')

    expect(actions(game, 1)).toEqual(['hu'])
    expect(viewFor(perform(game, 1, 'hu'), 0).result).toMatchObject({ winners: [{ seat: 1 }] })
  })

  it('一般宣告聽牌仍可過水', () => {
    let game = fixedGame({ hands: [WAITS_N, ...JUNK], draws: hand('s2 p7 p7 p7 m9 p8 p8 p8 N') })
    game = passAll(discard(game, 's2'))
    for (const tile of hand('p7 p7 p7')) game = passAll(discard(game, tile))
    game = passAll(perform(game, 0, 'declare-ready', 'm9'))
    for (const tile of hand('p8 p8 p8')) game = passAll(discard(game, tile))

    expect(actions(game, 0)).toEqual(['hu', 'pass', 'discard'])
  })
})

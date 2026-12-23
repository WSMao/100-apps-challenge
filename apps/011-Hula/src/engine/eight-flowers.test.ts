/** 八仙過海：集滿八張花牌本身就是胡牌。 */
import { describe, expect, it } from 'vitest'
import { discard, hand, JUNK, WAITS_N } from './fixtures'
import { createGame, stackWall, viewFor, type GameState, type StackedDeal } from './index'

const game = (deal: Omit<StackedDeal, 'dealer'>): GameState =>
  createGame({ seed: 1, setup: { dealer: 0, wall: stackWall({ dealer: 0, ...deal }) } })

const seven = 'h1 h2 h3 h4 h5 h6 h7'
/** 起手就有七張花的莊家手牌。 */
const flowered = hand(`${seven} m1 m4 m7 p1 p4 p7 s1 s4 s7`)
const rest = [hand(`m2 m5 m8 p2 p5 p8 s2 s5 s8 S S W W F P p9`), JUNK[2], hand('m1 m4 m7 p1 p4 p7 s1 s4 s7 S S W W F P m9')]
const replacements = hand('m2 m3 m3 m5 m6 m6 m8')

describe('八仙過海', () => {
  it('摸到第八張花立即胡牌，三家各付', () => {
    const won = game({ hands: [flowered, ...rest], draws: ['h8'], replacements: [...replacements, 'E'] })
    const { result } = viewFor(won, 0)

    expect(result).toMatchObject({
      type: 'win',
      from: null,
      winners: [{ seat: 0, score: { items: [{ name: '八仙過海', tai: 8 }], tai: 8 } }],
      // 8 台加莊家 1 台。
      deltas: [840, -280, -280, -280],
    })
    expect(viewFor(won, 1).legalActions).toEqual([{ type: 'next-hand' }])
  })

  it('還沒集滿八張時照常行牌', () => {
    const playing = game({ hands: [flowered, ...rest], draws: ['m9'], replacements })

    expect(viewFor(playing, 0).result).toBeNull()
  })

  it('補花後手牌剛好成牌型，牌型台照算', () => {
    const almost = hand(`${seven} m1 m2 m3 p1 p2 p3 E E E`)
    // 補花依序摸到 s1 s2 s3 Z Z Z N，第八張花的補牌是 N。
    const won = game({ hands: [almost, ...rest], draws: ['h8'], replacements: hand('s1 s2 s3 Z Z Z N N') })
    const winner = viewFor(won, 0).result

    expect(winner).toHaveProperty('winners.0.hand.length', 17)
    const names = winner?.type === 'win' ? winner.winners[0]!.score.items.map((item) => item.name) : []
    expect(names).toEqual(expect.arrayContaining(['八仙過海', '門清自摸', '三元牌（中）', '天胡']))
    // 這些補花都在配牌時，不算槓上開花。
    expect(names).not.toContain('槓上開花')
  })

  it('打牌後下家摸齊八張花，由下家胡', () => {
    const next = hand(`${seven} m2 m5 m8 p2 p5 p8 s2 s5 s8`)
    const before = game({
      hands: [WAITS_N, next, rest[1]!, rest[2]!],
      draws: ['m9', 'h8'],
      replacements: [...hand('s9 s9 p9 p9 m8 m8 s6'), 'm7'],
    })

    expect(viewFor(discard(before, 'm9'), 0).result).toMatchObject({ winners: [{ seat: 1 }] })
  })
})

import { describe, expect, it } from 'vitest'
import { applyAction, createGame, stackWall, viewFor, type Tile } from './index'

const hand = (codes: string) => codes.split(' ') as Tile[]
const A = hand('p1 p1 p1 p2 p2 p2 p3 p3 p3 p4 p4 p4 s9 s9 s9 N')
const B = hand('s4 s4 s4 s5 s5 s5 s6 s6 s6 s7 s7 s7 W W W F')
const C = hand('m5 m5 m5 m6 m6 m6 m7 m7 m7 m8 m8 m8 S S S N')

describe('補花', () => {
  it('起手的花牌亮出並由牌尾補牌，補到花再補', () => {
    const mine = hand('m1 m1 m2 m3 m4 p5 p6 p7 s1 s2 s3 E E Z h1 h2')
    const game = createGame({
      seed: 1,
      setup: {
        dealer: 0,
        wall: stackWall({
          dealer: 0,
          hands: [mine, A, B, C],
          draws: ['m9'],
          replacements: ['h3', 'P', 'Z'],
        }),
      },
    })
    const view = viewFor(game, 0)

    expect(view.players[0]!.flowers).toEqual(['h1', 'h2', 'h3'])
    expect(view.hand).toEqual(hand('m1 m1 m2 m3 m4 m9 p5 p6 p7 s1 s2 s3 E E Z Z P'))
    expect(view.wallRemaining).toBe(144 - 64 - 3 - 1)
  })

  it('摸到花牌立即亮出並補牌，四家都看得到', () => {
    const mine = hand('m1 m1 m2 m3 m4 p5 p6 p7 s1 s2 s3 E E Z Z P')
    const game = createGame({
      seed: 1,
      setup: {
        dealer: 0,
        wall: stackWall({ dealer: 0, hands: [mine, A, B, C], draws: ['m9', 'h8'], replacements: ['P'] }),
      },
    })
    const after = applyAction(game, { type: 'discard', seat: 0, tile: 'm9' })

    expect(viewFor(after, 0).players[1]!.flowers).toEqual(['h8'])
    expect(viewFor(after, 1).drawn).toBe('P')
    expect(viewFor(after, 1).hand).toHaveLength(17)
  })
})

describe('天胡與補花', () => {
  /** 莊家起手 16 張聽北風。 */
  const WAITS = hand('m1 m2 m3 p1 p2 p3 s1 s2 s3 E E E Z Z Z N')
  const others = [
    hand('m4 m4 m7 p4 p4 p7 s4 s4 s7 S S W W F P m9'),
    hand('m5 m5 m8 p5 p5 p8 s5 s5 s8 S S W W F P p9'),
    hand('m6 m6 m9 p6 p6 p9 s6 s6 s9 m2 m5 m8 p2 p5 F P'),
  ]

  it('莊家配牌的第 17 張是花、補進胡牌：只算天胡，不加槓上開花', () => {
    const game = createGame({
      seed: 1,
      setup: {
        dealer: 0,
        wall: stackWall({ dealer: 0, hands: [WAITS, ...others], draws: ['h1'], replacements: ['N'] }),
      },
    })
    const hu = viewFor(game, 0).legalActions.find((a) => a.type === 'hu')!
    const result = viewFor(applyAction(game, hu), 0).result!
    const names = result.type === 'win' ? result.winners[0]!.score.items.map((item) => item.name) : []

    expect(names).toContain('天胡')
    expect(names).not.toContain('槓上開花')
  })
})

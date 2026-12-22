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

import { describe, expect, it } from 'vitest'
import { applyAction, createGame, stackWall, viewFor, type Tile } from '../engine'
import { discard, fixedGame, JUNK, WAITS_N } from '../engine/fixtures'
import { chooseAction } from './index'

const hand = (codes: string) => codes.split(' ') as Tile[]

describe('電腦對手', () => {
  it('打掉跟其他牌搭不上的孤張', () => {
    const mine = hand('m1 m2 m3 m4 m5 m6 p2 p3 p4 s6 s7 s8 E E Z Z')
    const others = [
      hand('p1 p1 p1 p1 p5 p5 p5 p5 p9 p9 p9 p9 s1 s1 s1 s1'),
      hand('s2 s2 s2 s2 s3 s3 s3 s3 s4 s4 s4 s4 W W W W'),
      hand('m7 m7 m7 m7 m8 m8 m8 m8 m9 m9 m9 m9 S S S S'),
    ]
    const game = createGame({
      seed: 1,
      setup: { dealer: 0, wall: stackWall({ dealer: 0, hands: [mine, ...others], draws: ['N'] }) },
    })

    expect(chooseAction(viewFor(game, 0))).toEqual({ type: 'discard', seat: 0, tile: 'N' })
  })

  it('沒輪到時不做事', () => {
    const game = createGame({ seed: 1 })
    const waiting = viewFor(game, viewFor(game, 0).turn === 0 ? 1 : 0)

    expect(chooseAction(waiting)).toBeNull()
  })

  it('不替玩家開下一局', () => {
    let game = createGame({ seed: 3 })
    for (let i = 0; i < 200 && !viewFor(game, 0).result; i++) {
      game = applyAction(game, chooseAction(viewFor(game, viewFor(game, 0).turn))!)
    }

    expect(viewFor(game, 0).result).not.toBeNull()
    expect(chooseAction(viewFor(game, 0))).toBeNull()
  })

  it('能自摸就胡', () => {
    const game = fixedGame({ hands: [WAITS_N, ...JUNK], draws: ['N'] })

    expect(chooseAction(viewFor(game, 0))).toEqual({ type: 'hu', seat: 0, tile: 'N' })
  })

  it('別家放槍就胡', () => {
    const game = discard(fixedGame({ hands: [JUNK[0], WAITS_N, JUNK[1], JUNK[2]], draws: ['N'] }), 'N')

    expect(chooseAction(viewFor(game, 1))).toEqual({ type: 'hu', seat: 1, tile: 'N' })
  })
})

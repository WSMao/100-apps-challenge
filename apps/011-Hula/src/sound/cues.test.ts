import { describe, expect, it } from 'vitest'
import { applyAction, stackWall, createGame, viewFor, type GameState } from '../engine'
import { ALSO_WAITS_N, discard, fixedGame, hand, JUNK, passAll, perform, WAITS_N } from '../engine/fixtures'
import { soundCue } from './cues'

const cue = (before: GameState, after: GameState) => soundCue(viewFor(before, 0), viewFor(after, 0))

describe('哪個變化該出聲', () => {
  const game = fixedGame({ hands: [JUNK[0], JUNK[1], JUNK[2], ALSO_WAITS_N], draws: hand('Z Z Z Z') })

  it('有人打牌', () => {
    expect(cue(game, passAll(discard(game, 'm9')))).toBe('discard')
  })

  it('局面沒變就不出聲', () => {
    expect(cue(game, game)).toBeNull()
  })

  /** 座位 0（你）打出第一張後，別家叫牌。 */
  const claimed = (mine: string, caller: string, seat: 1 | 2, tile: 'm3' | 'm5', type: 'chow' | 'pung' | 'kong') => {
    const [a, b] = [hand('p3 p3 p6 p6 p9 p9 s3 s3 s6 s6 s9 s9 m8 m8 m9 m9'), hand('m4 m4 m6 m6 p1 p1 s1 s1 W W N N F F Z Z')]
    const hands = seat === 1 ? [hand(mine), hand(caller), a, b] : [hand(mine), a, hand(caller), b]
    const before = discard(fixedGame({ hands, draws: hand('s9') }), tile)
    return cue(before, perform(before, seat, type))
  }

  it('吃、碰、槓各有自己的聲音', () => {
    const mine = 'm3 m5 m7 p1 p4 p7 s1 s4 s7 S S W W F P m9'
    expect(claimed(mine, 'm1 m2 p2 p5 p8 s2 s5 s8 E E N N F P Z Z', 1, 'm3', 'chow')).toBe('chow')
    expect(claimed(mine, 'm5 m5 p2 p5 p8 s2 s5 s8 E E N N F P m1 m2', 2, 'm5', 'pung')).toBe('pung')
    expect(claimed(mine, 'm5 m5 m5 p2 p5 p8 s2 s5 s8 E E N N F P', 2, 'm5', 'kong')).toBe('kong')
  })

  it('胡牌', () => {
    const before = discard(fixedGame({ hands: [JUNK[0], WAITS_N, JUNK[2], JUNK[1]], draws: hand('N') }), 'N')
    expect(cue(before, perform(before, 1, 'hu'))).toBe('hu')
  })

  it('開下一局不出聲', () => {
    const setup = { dealer: 0, wall: stackWall({ dealer: 0, hands: [JUNK[0], WAITS_N, JUNK[2], JUNK[1]], draws: hand('N') }) } as const
    const over = perform(discard(createGame({ seed: 1, setup }), 'N'), 1, 'hu')
    expect(cue(over, applyAction(over, { type: 'next-hand' }))).toBeNull()
  })
})

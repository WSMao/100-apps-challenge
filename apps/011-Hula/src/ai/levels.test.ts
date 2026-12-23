import { describe, expect, it } from 'vitest'
import { viewFor, type Tile } from '../engine'
import { discard, fixedGame, hand, JUNK, perform, WAITS_N } from '../engine/fixtures'
import { chooseAction, LEVELS } from './index'

/** 座位 2 已聽牌、m5 是唯一的對子，座位 0 打出 m5：碰了沒有更接近胡牌。 */
function uselessPung() {
  const tenpai = hand('m1 m2 m3 p1 p2 p3 s1 s2 s3 p7 p8 p9 p4 p5 m5 m5')
  const plain = [
    hand('m4 m7 p4 p6 s4 s7 s9 E S W N Z F P m9 p5'),
    hand('m1 m8 p2 p5 p8 s2 s5 s8 E S W N Z F P m3'),
    hand('m2 m8 p2 p5 p8 s2 s5 s8 E S W N Z F P m9'),
  ]
  return discard(fixedGame({ hands: [plain[0]!, plain[1]!, tenpai, plain[2]!], draws: ['m5'] }), 'm5')
}

describe('新手', () => {
  it('看到能碰就碰，不管牌型有沒有變好', () => {
    const view = viewFor(uselessPung(), 2)

    expect(chooseAction(view, 'easy')).toEqual({ type: 'pung', seat: 2, tile: 'm5' })
    expect(chooseAction(view, 'normal')).toEqual({ type: 'pass', seat: 2, tile: 'm5' })
  })
})

/** 座位 0 第一張打西風就宣告聽牌；下家拿一手離聽牌很遠、有西風的爛牌。 */
function facingReady() {
  const junk = hand('m1 m4 m7 m9 p2 p5 p8 s1 s4 s7 S N Z F W m5')
  const others = [
    hand('m2 m5 m8 p1 p4 p7 p9 s2 s5 s8 S N F F P m9'),
    hand('m3 m6 m9 p3 p6 p9 s3 s6 s9 m2 m8 p2 p5 S P P'),
  ]
  const game = fixedGame({ hands: [WAITS_N, junk, ...others], draws: ['W', 'P'] as Tile[] })
  return perform(game, 0, 'declare-ready', 'W')
}

describe('高手防守', () => {
  it('別家聽牌而自己還很遠時，打那家牌河裡有的牌', () => {
    const view = viewFor(facingReady(), 1)

    expect(chooseAction(view, 'normal')).not.toEqual({ type: 'discard', seat: 1, tile: 'W' })
    expect(chooseAction(view, 'hard')).toEqual({ type: 'discard', seat: 1, tile: 'W' })
  })
})

describe('高手牌效', () => {
  it('一樣近時留進張多的：兩面八張勝過雙碰四張', () => {
    const game = fixedGame({
      hands: [hand('s1 s2 s3 p1 p2 p3 m7 m8 m9 Z Z Z m4 m5 m5 E'), ...JUNK],
      draws: ['E'],
    })
    const view = viewFor(game, 0)

    expect(chooseAction(view, 'normal')).toMatchObject({ tile: 'm4' })
    expect(chooseAction(view, 'hard')).toMatchObject({ tile: 'm5' })
  })
})

describe('高手做大台', () => {
  it('起手就聽牌時宣告，拿天聽', () => {
    const view = viewFor(fixedGame({ hands: [WAITS_N, ...JUNK], draws: ['F'] }), 0)

    expect(chooseAction(view, 'normal')).toMatchObject({ type: 'discard' })
    expect(chooseAction(view, 'hard')).toMatchObject({ type: 'declare-ready' })
  })

  it('手上幾乎是一門加字牌時，拆掉另一門的順子去做混一色', () => {
    const game = fixedGame({
      hands: [
        hand('m1 m2 m3 m5 m6 m8 m9 m9 E E Z Z W p3 p4 p5'),
        hand('s1 s1 s2 s2 s3 s3 s4 s4 s5 s5 s6 s6 s7 s7 s8 s8'),
        hand('p5 p5 p6 p6 p7 p7 p8 p8 p9 p9 S S W W N N'),
        hand('p1 p1 s9 s9 F F P P S W N F m5 m5 m5 m6'),
      ],
      draws: ['N'],
    })
    const view = viewFor(game, 0)

    expect((chooseAction(view, 'normal') as { tile: Tile }).tile).not.toMatch(/^p/)
    expect((chooseAction(view, 'hard') as { tile: Tile }).tile).toMatch(/^p/)
  })
})

describe('公平', () => {
  it('看得到的一樣，各級電腦的決定就一樣，跟別家手牌與牌牆無關', () => {
    const mine = hand('m1 m2 m3 m5 m7 p2 p4 p6 s3 s4 s8 E N Z F P')
    const first = viewFor(fixedGame({ hands: [mine, ...JUNK], draws: ['N'] }), 0)
    const second = viewFor(fixedGame({ hands: [mine, JUNK[2], JUNK[0], JUNK[1]], draws: ['N', 'm9', 's9'] }), 0)

    expect(second).toEqual(first)
    for (const level of LEVELS) expect(chooseAction(second, level)).toEqual(chooseAction(first, level))
  })
})

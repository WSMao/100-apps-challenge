import { describe, expect, it } from 'vitest'
import { decomposeHand, isWinningHand, waitingTiles, type Tile } from './index'

const hand = (codes: string) => codes.split(' ') as Tile[]

describe('胡牌拆解', () => {
  it('五組面子加一對將眼才算胡', () => {
    expect(isWinningHand(hand('m1 m2 m3 p4 p5 p6 s7 s8 s9 E E E Z Z Z N N'))).toBe(true)
    expect(isWinningHand(hand('m1 m2 m3 p4 p5 p6 s7 s8 s9 E E E Z Z F N N'))).toBe(false)
  })

  it('順子只能是同一花色的三張連號，字牌不成順', () => {
    expect(isWinningHand(hand('m8 m9 p1 E E'))).toBe(false)
    expect(isWinningHand(hand('E S W N N'))).toBe(false)
  })

  it('副露後手牌較短一樣可判定', () => {
    expect(isWinningHand(hand('p9 p9'))).toBe(true)
  })

  it('列出所有拆法，供台數與圖解使用', () => {
    const found = decomposeHand(hand('m1 m1 m1 m2 m2 m2 m3 m3 m3 p5 p5'))

    expect(found).toHaveLength(2)
    expect(found).toContainEqual({
      pair: 'p5',
      melds: [
        { type: 'chow', tiles: ['m1', 'm2', 'm3'] },
        { type: 'chow', tiles: ['m1', 'm2', 'm3'] },
        { type: 'chow', tiles: ['m1', 'm2', 'm3'] },
      ],
    })
    expect(found).toContainEqual({
      pair: 'p5',
      melds: [
        { type: 'pung', tiles: ['m1', 'm1', 'm1'] },
        { type: 'pung', tiles: ['m2', 'm2', 'm2'] },
        { type: 'pung', tiles: ['m3', 'm3', 'm3'] },
      ],
    })
  })
})

describe('聽牌', () => {
  it('列出能讓手牌胡的每一種牌', () => {
    expect(waitingTiles(hand('m1 m2 m3 m4 m5 m6 m7 p1 p1 p1 s1 s1 s1 Z Z Z'))).toEqual([
      'm1',
      'm4',
      'm7',
    ])
  })

  it('單吊', () => {
    expect(waitingTiles(hand('m1 m2 m3 p1 p2 p3 s1 s2 s3 E E E Z Z Z N'))).toEqual(['N'])
  })

  it('沒聽牌時是空的', () => {
    expect(waitingTiles(hand('m1 m4 m7 p1 p4 p7 s1 s4 s7 E S W N Z F P'))).toEqual([])
  })

  it('手上已有四張的牌不算聽', () => {
    expect(waitingTiles(hand('m1 m1 m1 m1'))).toEqual([])
  })
})

describe('副露後的聽牌', () => {
  it('副露已用掉四張的牌不算聽', () => {
    const concealed = 'm5'.split(' ') as Tile[]

    expect(waitingTiles(concealed)).toEqual(['m5'])
    expect(waitingTiles(concealed, ['m5', 'm5', 'm5', 'm5'])).toEqual([])
  })
})

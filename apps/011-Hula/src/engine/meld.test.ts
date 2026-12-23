import { describe, expect, it } from 'vitest'
import { discard, fixedGame, hand, perform } from './fixtures'
import { applyAction, IllegalActionError, viewFor, type GameState, type Seat } from './index'

/** 四家沒有聽牌、彼此吃碰不到 m5 的底子；各測試換掉需要的座位。 */
const PLAIN = [
  hand('m2 m8 p2 p5 p8 s2 s5 s8 E S W N Z F P m9'),
  hand('m3 m6 p3 p6 p9 s3 s6 s9 E S W N Z F P p1'),
  hand('m1 m7 p1 p4 p7 s1 s4 s7 E S W N Z F P m9'),
  hand('m1 m8 p2 p5 p8 s2 s5 s8 E S W N Z F P m3'),
] as const

const actions = (game: GameState, seat: Seat) => viewFor(game, seat).legalActions.map((a) => a.type)

describe('碰', () => {
  const PAIR = hand('m5 m5 p1 p4 p7 s1 s4 s7 E S W N Z F P m1')
  const claiming = () => discard(fixedGame({ hands: [PLAIN[0], PLAIN[1], PAIR, PLAIN[3]], draws: ['m5'] }), 'm5')

  it('手上有兩張相同牌時可以碰或過', () => {
    expect(viewFor(claiming(), 2).legalActions).toEqual([
      { type: 'pung', seat: 2, tile: 'm5' },
      { type: 'pass', seat: 2, tile: 'm5' },
    ])
  })

  it('碰後亮出副露、牌離開牌河、輪到碰的人直接打牌不摸牌', () => {
    const before = claiming()
    const view = viewFor(perform(before, 2, 'pung'), 2)

    expect(view.players[2]!.melds).toEqual([{ type: 'pung', tiles: ['m5', 'm5', 'm5'], claimed: 'm5', from: 0 }])
    expect(view.hand).toHaveLength(14)
    expect(view.players[0]!.river).toEqual([])
    expect([view.turn, view.drawn, view.lastDiscard]).toEqual([2, null, null])
    expect(view.wallRemaining).toBe(viewFor(before, 2).wallRemaining)
    expect(new Set(view.legalActions.map((a) => a.type))).toEqual(new Set(['discard']))
  })

  it('只能過碰時不算過水', () => {
    const passed = perform(claiming(), 2, 'pass')

    expect(viewFor(passed, 2).passedWin).toBe(false)
    expect(viewFor(passed, 1).turn).toBe(1)
  })
})

describe('吃', () => {
  // 座位 1 是莊家下家：m3 m4 m6 m7，可用三種組法吃 m5。
  const SHAPES = hand('m3 m4 m6 m7 p1 p4 p7 s1 s4 s7 E S W N Z F')
  const claiming = () => discard(fixedGame({ hands: [PLAIN[0], SHAPES, PLAIN[2], PLAIN[3]], draws: ['m5'] }), 'm5')

  it('下家每種組法各一個吃的選項', () => {
    expect(viewFor(claiming(), 1).legalActions).toEqual([
      { type: 'chow', seat: 1, tile: 'm5', using: ['m3', 'm4'] },
      { type: 'chow', seat: 1, tile: 'm5', using: ['m4', 'm6'] },
      { type: 'chow', seat: 1, tile: 'm5', using: ['m6', 'm7'] },
      { type: 'pass', seat: 1, tile: 'm5' },
    ])
  })

  it('只能吃上家', () => {
    const acrossHolds = discard(
      fixedGame({ hands: [PLAIN[0], PLAIN[1], SHAPES, PLAIN[3]], draws: ['m5'] }),
      'm5',
    )

    expect(actions(acrossHolds, 2)).toEqual([])
  })

  it('照選的組法亮出順子，叫來的牌記在副露裡', () => {
    const view = viewFor(perform(claiming(), 1, 'chow', 'm4 m6'), 1)

    expect(view.players[1]!.melds).toEqual([{ type: 'chow', tiles: ['m4', 'm5', 'm6'], claimed: 'm5', from: 0 }])
    expect(view.hand).toEqual(hand('m3 m7 p1 p4 p7 s1 s4 s7 E S W N Z F'))
    expect([view.turn, view.drawn]).toEqual([1, null])
    expect(view.players[0]!.river).toEqual([])
  })

  it('不在選項裡的組法會被拒絕', () => {
    expect(() =>
      applyAction(claiming(), { type: 'chow', seat: 1, tile: 'm5', using: ['m3', 'm6'] }),
    ).toThrow(IllegalActionError)
  })
})

describe('優先順序', () => {
  const CHOWER = hand('m3 m4 p1 p4 p7 s1 s4 s7 E S W N Z F P p9')
  const PUNGER = hand('m5 m5 p2 p5 p8 s2 s5 s8 E S W N Z F P p9')
  // 單吊 m5。
  const WINNER = hand('m1 m1 m1 p3 p3 p3 s3 s3 s3 s6 s6 s6 p6 p6 p6 m5')
  const claiming = (third: typeof PLAIN[number] | string[] = PLAIN[3]) =>
    discard(fixedGame({ hands: [PLAIN[0], CHOWER, PUNGER, third as never], draws: ['m5'] }), 'm5')

  it('碰優先於吃，且要等兩家都回應', () => {
    const first = perform(claiming(), 1, 'chow')
    expect(viewFor(first, 1).players[1]!.melds).toEqual([])

    const view = viewFor(perform(first, 2, 'pung'), 1)

    expect(view.players[1]!.melds).toEqual([])
    expect(view.players[2]!.melds).toHaveLength(1)
    expect(view.turn).toBe(2)
  })

  it('碰的人按過，吃才成立', () => {
    const view = viewFor(perform(perform(claiming(), 2, 'pass'), 1, 'chow'), 1)

    expect(view.players[1]!.melds).toHaveLength(1)
    expect(view.turn).toBe(1)
  })

  it('胡優先於碰', () => {
    const game = perform(perform(perform(claiming(WINNER), 1, 'pass'), 2, 'pung'), 3, 'hu')

    expect(viewFor(game, 0).result).toMatchObject({ type: 'win', winners: [{ seat: 3 }] })
  })

  it('能胡卻改碰，進入過水', () => {
    const game = discard(fixedGame({ hands: [PLAIN[0], PLAIN[1], hand('m1 m1 m1 p3 p3 p3 s3 s3 s3 s6 s6 s6 m5 m5 p6 p6'), PLAIN[3]], draws: ['m5'] }), 'm5')

    const view = viewFor(perform(game, 2, 'pung'), 2)

    expect(view.players[2]!.melds).toHaveLength(1)
    expect(view.passedWin).toBe(true)
  })
})

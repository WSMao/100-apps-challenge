import { describe, expect, it } from 'vitest'
import { discard, hand, passAll, perform } from './fixtures'
import { createGame, stackWall, viewFor, type GameState, type Seat, type Tile } from './index'

const PLAIN = [
  hand('m2 m8 p2 p5 p8 s2 s5 s8 E S W N Z F P m9'),
  hand('m3 m6 p3 p6 p9 s3 s6 s9 E S W N Z F P p1'),
  hand('m1 m7 p1 p4 p7 s1 s4 s7 E S W N Z F P m9'),
  hand('m1 m8 p2 p5 p8 s2 s5 s8 E S W N Z F P m3'),
] as const

const actions = (game: GameState, seat: Seat) => viewFor(game, seat).legalActions.map((a) => a.type)

/** 座位 0 做莊、補牌依序由 replacements 給的牌局。 */
const table = (hands: readonly (readonly Tile[])[], draws: Tile[], replacements: Tile[] = []) =>
  createGame({ seed: 1, setup: { dealer: 0, wall: stackWall({ dealer: 0, hands, draws, replacements }) } })

describe('明槓', () => {
  const TRIPLE = hand('m5 m5 m5 p1 p4 p7 s1 s4 s7 E S W N Z F P')
  const claiming = () => discard(table([PLAIN[0], PLAIN[1], TRIPLE, PLAIN[3]], ['m5'], ['p9']), 'm5')

  it('手上有三張時可以碰、槓或過', () => {
    expect(actions(claiming(), 2)).toEqual(['pung', 'kong', 'pass'])
  })

  it('槓後亮出四張、由牌尾補一張再打牌', () => {
    const before = claiming()
    const view = viewFor(perform(before, 2, 'kong'), 2)

    expect(view.players[2]!.melds).toEqual([
      { type: 'kong', kind: 'exposed', tiles: ['m5', 'm5', 'm5', 'm5'], claimed: 'm5', from: 0 },
    ])
    expect([view.turn, view.drawn]).toEqual([2, 'p9'])
    expect(view.hand).toHaveLength(14)
    expect(view.players[0]!.river).toEqual([])
    expect(view.wallRemaining).toBe(viewFor(before, 2).wallRemaining - 1)
  })
})

describe('暗槓', () => {
  const FOUR = hand('m5 m5 m5 p1 p4 p7 s1 s4 s7 E S W N Z F P')
  const game = () => table([FOUR, PLAIN[1], PLAIN[2], PLAIN[3]], ['m5'], ['h1', 'p9'])

  it('手上湊到四張時可以槓、過或照常打牌', () => {
    expect(viewFor(game(), 0).legalActions.slice(0, 2)).toEqual([
      { type: 'kong', seat: 0, tile: 'm5' },
      { type: 'pass', seat: 0, tile: 'm5' },
    ])
    expect(actions(game(), 0)).toContain('discard')
  })

  it('槓後補牌，補到花再補', () => {
    const view = viewFor(perform(game(), 0, 'kong'), 0)

    expect(view.players[0]!.melds).toEqual([{ type: 'kong', kind: 'concealed', tiles: ['m5', 'm5', 'm5', 'm5'] }])
    expect(view.players[0]!.flowers).toContain('h1')
    expect(view.drawn).toBe('p9')
    expect(view.hand).toHaveLength(14)
  })

  it('別家只看得到有暗槓，看不到是什麼牌', () => {
    const view = viewFor(perform(game(), 0, 'kong'), 1)

    expect(view.players[0]!.melds).toEqual([{ type: 'kong', kind: 'concealed', tiles: null }])
  })

  it('按過之後不再提示槓，也不算過水', () => {
    const view = viewFor(perform(game(), 0, 'pass'), 0)

    expect(view.legalActions.map((a) => a.type)).not.toContain('kong')
    expect(view.legalActions.map((a) => a.type)).not.toContain('pass')
    expect(view.passedWin).toBe(false)
  })
})

describe('加槓', () => {
  const PAIR = hand('m5 m5 p1 p4 p7 s1 s4 s7 E S W N Z F P m1')
  /** 座位 2 碰 m5 後打出 m1，之後摸到第四張 m5。 */
  const punged = () => {
    const game = table([PLAIN[0], PLAIN[1], PAIR, PLAIN[3]], ['m5', 'p6', 'p6', 'p6', 'm5'], ['p9'])
    return perform(discard(game, 'm5'), 2, 'pung')
  }
  const drawnFourth = () => {
    let state = passAll(discard(punged(), 'm1'))
    for (const tile of hand('p6 p6 p6')) state = passAll(discard(state, tile))
    return state
  }

  it('剛碰完沒摸牌不能槓', () => {
    expect(actions(punged(), 2)).not.toContain('kong')
  })

  it('摸到第四張可以加在碰上，補一張牌', () => {
    const view = viewFor(perform(drawnFourth(), 2, 'kong'), 2)

    expect(view.players[2]!.melds).toEqual([
      { type: 'kong', kind: 'added', tiles: ['m5', 'm5', 'm5', 'm5'], claimed: 'm5', from: 0 },
    ])
    expect(view.drawn).toBe('p9')
  })
})

describe('牌尾', () => {
  it('牌牆只剩 16 張時不能槓', () => {
    const TRIPLE = hand('m5 m5 m5 p1 p4 p7 s1 s4 s7 E S W N Z F P')
    let state = table([PLAIN[0], PLAIN[1], TRIPLE, PLAIN[3]], [])
    // 一路打到最後一張可摸的牌。
    while (viewFor(state, 0).wallRemaining > 16) {
      const view = viewFor(state, viewFor(state, 0).turn)
      state = passAll(discard(state, view.drawn!))
    }
    const last = viewFor(state, viewFor(state, 0).turn)

    expect(last.legalActions.map((a) => a.type)).not.toContain('kong')
  })
})

describe('搶槓', () => {
  const PAIR = hand('m5 m5 p1 p4 p7 s1 s4 s7 E S W N Z F P m1')
  // 嵌張聽 m5。
  const WINNER = hand('m1 m1 m1 p3 p3 p3 s3 s3 s3 s6 s6 s6 p6 p6 m4 m6')
  /** 座位 2 碰 m5 後摸到第四張，加槓時座位 3 嵌張聽 m5。 */
  const adding = () => {
    let state = table([PLAIN[0], PLAIN[1], PAIR, WINNER], ['m5', 'p7', 'p7', 'p7', 'm5'], ['p9'])
    state = perform(perform(discard(state, 'm5'), 3, 'pass'), 2, 'pung')
    state = passAll(discard(state, 'm1'))
    for (const tile of hand('p7 p7 p7')) state = passAll(discard(state, tile))
    return perform(state, 2, 'kong')
  }

  it('加槓時能胡的人可以搶胡或過，回應前不補牌', () => {
    const state = adding()

    expect(viewFor(state, 3).legalActions).toEqual([
      { type: 'hu', seat: 3, tile: 'm5' },
      { type: 'pass', seat: 3, tile: 'm5' },
    ])
    expect(viewFor(state, 0).robbing).toEqual({ seat: 2, tile: 'm5' })
    expect(viewFor(state, 2).legalActions).toEqual([])
    expect(viewFor(state, 2).players[2]!.melds[0]!.type).toBe('pung')
    expect(viewFor(state, 2).drawn).toBeNull()
  })

  it('搶胡成立：加槓的人放槍，槓不成立', () => {
    const view = viewFor(perform(adding(), 3, 'hu'), 2)

    expect(view.result).toMatchObject({ type: 'win', from: 2, tile: 'm5', robbingKong: true, winners: [{ seat: 3 }] })
    expect(view.players[2]!.melds[0]!.type).toBe('pung')
    expect(view.hand).not.toContain('m5')
  })

  it('沒人搶就完成加槓並補牌，放棄的人進入過水', () => {
    const state = perform(adding(), 3, 'pass')

    expect(viewFor(state, 2).players[2]!.melds[0]).toMatchObject({ type: 'kong', kind: 'added' })
    expect(viewFor(state, 2).drawn).toBe('p9')
    expect(viewFor(state, 2).robbing).toBeNull()
    expect(viewFor(state, 3).passedWin).toBe(true)
  })

  it('暗槓不能搶', () => {
    const QUAD = hand('m4 m4 m4 p1 p4 p7 s1 s4 s7 E S W N Z F P')
    // 聽 m4、m7。
    const WAITING = hand('m5 m6 p3 p3 p3 s3 s3 s3 s6 s6 s6 p6 p6 p6 m9 m9')
    const state = perform(table([QUAD, PLAIN[1], WAITING, PLAIN[3]], ['m4']), 0, 'kong')

    expect(viewFor(state, 2).legalActions).toEqual([])
    expect(viewFor(state, 0).drawn).not.toBeNull()
  })
})

describe('宣告聽牌後的槓：只能槓不改變聽牌的牌', () => {
  // 手上沒有東風、紅中的陪打牌，留給受測的手牌。
  const SPARE = { E: ['m4', 'p4', 's4', 'm7'], Z: ['m5', 'p9', 's9', 's6'] } as const
  const OTHER = PLAIN.map((tiles, i) =>
    tiles.map((tile) => (tile === 'E' || tile === 'Z' ? SPARE[tile][i]! : tile)),
  )
  const declare = (state: GameState, seat: Seat) => perform(state, seat, 'declare-ready', 'm9')
  const advance = (state: GameState, tiles: string) =>
    hand(tiles).reduce((s, tile) => passAll(discard(s, tile)), state)

  it('暗槓與聽的牌無關的刻子可以', () => {
    // 單吊 N，摸到第四張東風。
    const WAITS_N = hand('m1 m2 m3 p1 p2 p3 s1 s2 s3 E E E Z Z Z N')
    const game = table([WAITS_N, OTHER[1]!, OTHER[2]!, OTHER[3]!], ['m9', 'p7', 'p7', 'p7', 'E'])
    const state = advance(passAll(declare(game, 0)), 'p7 p7 p7')

    expect(actions(state, 0)).toEqual(['kong', 'pass', 'discard'])
    expect(viewFor(perform(state, 0, 'pass'), 0).legalActions).toEqual([{ type: 'discard', seat: 0, tile: 'E' }])
  })

  it('暗槓會改變聽牌的不行', () => {
    // m1 m1 m1 m2 聽 m2、m3；槓掉 m1 只剩單吊 m2。
    const SHAPE = hand('m1 m1 m1 m2 p1 p2 p3 s1 s2 s3 E E E Z Z Z')
    const others = [
      hand('m4 m7 m9 p4 p6 p9 s4 s6 s9 S W N F P m6 p8'),
      hand('m5 m8 m9 p4 p6 p9 s4 s6 s9 S W N F P m6 p8'),
      hand('m3 m8 m9 p5 p6 p9 s5 s7 s9 S W N F P m6 p8'),
    ]
    const game = table([SHAPE, ...others], ['m9', 'p7', 'p7', 'p7', 'm1'])
    const state = advance(passAll(declare(game, 0)), 'p7 p7 p7')

    expect(actions(state, 0)).toEqual(['discard'])
  })

  it('別家打出的牌只能明槓（不改變聽牌時），不能吃碰', () => {
    const WAITS_N = hand('m1 m2 m3 p1 p2 p3 s1 s2 s3 E E E Z Z Z N')
    const game = table([OTHER[0]!, WAITS_N, OTHER[2]!, OTHER[3]!], ['p7', 'm9', 'p7', 'E'])
    let state = passAll(discard(game, 'p7'))
    state = passAll(declare(state, 1))
    state = discard(passAll(discard(state, 'p7')), 'E')

    expect(actions(state, 1)).toEqual(['kong', 'pass'])
  })

  it('聽牌後不能吃上家的牌', () => {
    const WAITS_N = hand('m1 m2 m3 p1 p2 p3 s1 s2 s3 E E E Z Z Z N')
    const game = table([OTHER[0]!, WAITS_N, OTHER[2]!, OTHER[3]!], ['p7', 'm9', 'p7', 'p7', 'm4'])
    let state = passAll(declare(passAll(discard(game, 'p7')), 1))
    for (const tile of hand('p7 p7')) state = passAll(discard(state, tile))
    state = discard(state, 'm4')

    // 沒有人能吃，直接輪到座位 1 摸牌。
    expect(actions(state, 1)).toEqual(['discard'])
  })
})

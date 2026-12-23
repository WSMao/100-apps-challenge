import { describe, expect, it } from 'vitest'
import { discard, fixedGame, hand, JUNK, passAll, respond, ALSO_WAITS_N, WAITS_N } from './fixtures'
import { applyAction, viewFor, type GameState, type Seat } from './index'

const actions = (game: GameState, seat: Seat) =>
  viewFor(game, seat).legalActions.map((action) => action.type)

describe('自摸', () => {
  const game = () => fixedGame({ hands: [WAITS_N, ...JUNK], draws: ['N'] })

  it('摸到聽的牌可以胡或過，也仍可打牌', () => {
    expect(viewFor(game(), 0).legalActions.slice(0, 2)).toEqual([
      { type: 'hu', seat: 0, tile: 'N' },
      { type: 'pass', seat: 0, tile: 'N' },
    ])
    expect(actions(game(), 0)).toContain('discard')
  })

  it('胡牌後亮出胡牌者手牌，莊家胡牌連莊', () => {
    const won = respond(game(), 0, 'hu')

    expect(viewFor(won, 2).result).toEqual({
      type: 'win',
      from: null,
      tile: 'N',
      winners: [
        {
          seat: 0,
          hand: hand('m1 m2 m3 p1 p2 p3 s1 s2 s3 E E E N N Z Z Z'),
          melds: [],
          discards: 0,
          readyAt: null,
          // 起手第 17 張就胡：門清自摸3 中1 東風1 天胡24，加莊家1。
          score: expect.objectContaining({ tai: 29 }),
          dealerItems: [{ name: '莊家', tai: 1 }],
          payments: [1, 2, 3].map((from) => ({ from, tai: 30, amount: 700 })),
        },
      ],
      deltas: [2100, -700, -700, -700],
      totalDiscards: 0,
      called: false,
      afterKong: false,
      afterFlower: false,
      lastTile: false,
      robbingKong: false,
    })
    expect(actions(won, 3)).toEqual(['next-hand'])

    const next = viewFor(applyAction(won, { type: 'next-hand' }), 0)
    expect([next.dealer, next.dealerStreak]).toEqual([0, 1])
  })

  it('按過之後只能打牌，並進入過水', () => {
    const passed = respond(game(), 0, 'pass')

    expect(actions(passed, 0)).not.toContain('hu')
    expect(actions(passed, 0)).not.toContain('pass')
    expect(viewFor(passed, 0).passedWin).toBe(true)
  })

  it('不按過直接打掉也算過水', () => {
    expect(viewFor(discard(game(), 'N'), 0).passedWin).toBe(true)
  })
})

describe('放槍胡', () => {
  const game = () => fixedGame({ hands: [JUNK[0], WAITS_N, JUNK[1], JUNK[2]], draws: ['N'] })

  it('別家打出聽的牌時可以胡或過，回應前下家不摸牌', () => {
    const before = game()
    const claiming = discard(before, 'N')

    expect(viewFor(claiming, 1).legalActions).toEqual([
      { type: 'hu', seat: 1, tile: 'N' },
      { type: 'pass', seat: 1, tile: 'N' },
    ])
    for (const seat of [0, 2, 3] as const) expect(actions(claiming, seat)).toEqual([])
    expect(viewFor(claiming, 1).drawn).toBeNull()
    expect(viewFor(claiming, 1).wallRemaining).toBe(viewFor(before, 1).wallRemaining)
  })

  it('胡牌後記下放槍者，非莊家胡牌換下家做莊', () => {
    const won = respond(discard(game(), 'N'), 1, 'hu')

    expect(viewFor(won, 0).result).toMatchObject({ type: 'win', from: 0, tile: 'N', winners: [{ seat: 1 }] })
    expect(viewFor(won, 0).result).toHaveProperty('winners.0.hand.length', 17)
    const next = viewFor(applyAction(won, { type: 'next-hand' }), 0)
    expect([next.dealer, next.dealerStreak]).toEqual([1, 0])
  })

  it('按過後牌局照常由下家摸牌', () => {
    const passed = respond(discard(game(), 'N'), 1, 'pass')

    expect(viewFor(passed, 1).turn).toBe(1)
    expect(viewFor(passed, 1).hand).toHaveLength(17)
  })
})

describe('過水', () => {
  // 座位 2 聽北風；莊家與座位 1 先後摸到並打出北風。
  const passedOnce = () => {
    const game = fixedGame({ hands: [JUNK[0], JUNK[1], WAITS_N, JUNK[2]], draws: ['N', 'N', 'm1'] })
    return respond(discard(game, 'N'), 2, 'pass')
  }

  it('放棄後到自己摸牌前不能胡他人打出的牌', () => {
    const game = passedOnce()
    expect(viewFor(game, 2).passedWin).toBe(true)
    expect(viewFor(game, 1).passedWin).toBe(false)

    const after = discard(game, 'N')

    expect(viewFor(after, 2).turn).toBe(2)
  })

  it('自己摸牌後解除', () => {
    const drawn = discard(passedOnce(), 'N')

    expect(viewFor(drawn, 2).passedWin).toBe(false)
  })
})

describe('一炮多響', () => {
  const claiming = (multiWin?: boolean) =>
    discard(
      fixedGame({
        hands: [JUNK[0], WAITS_N, ALSO_WAITS_N, JUNK[2]],
        draws: ['N'],
        rules: multiWin === undefined ? undefined : { multiWin },
      }),
      'N',
    )

  it('預設開啟：等所有能胡的人回應，喊胡的都算胡', () => {
    const first = respond(claiming(), 2, 'hu')
    expect(viewFor(first, 0).result).toBeNull()
    expect(actions(first, 2)).toEqual([])

    const won = respond(first, 1, 'hu')

    expect(viewFor(won, 0).result).toMatchObject({ winners: [{ seat: 1 }, { seat: 2 }] })
  })

  it('其中一家過，只有另一家胡', () => {
    const won = respond(respond(claiming(), 1, 'pass'), 2, 'hu')

    expect(viewFor(won, 0).result).toMatchObject({ winners: [{ seat: 2 }] })
    expect(viewFor(won, 1).passedWin).toBe(true)
  })

  it('關閉時只有放槍者下手最近的一家胡', () => {
    const won = respond(respond(claiming(false), 2, 'hu'), 1, 'hu')

    expect(viewFor(won, 0).result).toMatchObject({ winners: [{ seat: 1 }] })
  })
})

describe('宣告聽牌', () => {
  const tenpai = hand('m1 m2 m3 p1 p2 p3 s1 s2 s3 E E E Z Z Z N')
  const game = (draws = hand('m9 p7 p7 p7 m4')) =>
    fixedGame({ hands: [tenpai, ...JUNK], draws })
  const declare = (state: GameState) =>
    applyAction(state, { type: 'declare-ready', seat: 0, tile: 'm9' })

  it('只有打掉後會聽牌的牌可以宣告', () => {
    const tiles = viewFor(game(), 0).legalActions.flatMap((action) =>
      action.type === 'declare-ready' ? [action.tile] : [],
    )

    expect(tiles).toEqual(['m9', 'N'])
  })

  it('宣告後打出那張牌，四家都看得到已聽牌', () => {
    const after = declare(game())

    expect(viewFor(after, 2).players[0]!.ready).toBe(true)
    expect(viewFor(after, 2).players[0]!.river).toEqual(['m9'])
  })

  it('宣告後只能打剛摸到的牌', () => {
    let state = declare(game())
    for (const tile of hand('p7 p7 p7')) state = passAll(discard(state, tile))

    expect(viewFor(state, 0).legalActions).toEqual([{ type: 'discard', seat: 0, tile: 'm4' }])
  })
})

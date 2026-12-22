/** 胡牌後的台數與四家增減。 */
import { describe, expect, it } from 'vitest'
import { ALSO_WAITS_N, discard, fixedGame, hand, JUNK, passAll, perform, WAITS_N } from './fixtures'
import { applyAction, createGame, stackWall, viewFor, type GameState, type Seat } from './index'

const scores = (game: GameState) => viewFor(game, 0).players.map((player) => player.score)

const win = (game: GameState) => {
  const { result } = viewFor(game, 0)
  if (result?.type !== 'win') throw new Error('沒有胡牌')
  return result
}

/** 座位 seat 聽北風，莊家是座位 0 且第一張就摸到 N。 */
function northGame(seat: Seat, rules?: Parameters<typeof fixedGame>[0]['rules'], draws = ['N']) {
  const hands: (typeof WAITS_N)[] = [...JUNK]
  hands.splice(seat, 0, WAITS_N)
  return fixedGame({ hands, draws: draws as typeof WAITS_N, rules })
}

// WAITS_N（m123 p123 s123 EEE ZZZ + N N）：獨聽 1、中刻 1、東風 1。

describe('付款', () => {
  it('放槍一人付：底 + 台 × 每台分', () => {
    // 閒家胡閒家以外：座位 1 放槍，座位 2 胡。門清1 獨聽1 中1 風1 = 4 台。
    const game = northGame(2, undefined, ['m9', 'N'])
    const won = perform(discard(passAll(discard(game, 'm9')), 'N'), 2, 'hu')

    expect(win(won).winners[0]!.score.tai).toBe(4)
    expect(win(won).deltas).toEqual([0, -180, 180, 0])
    expect(scores(won)).toEqual([0, -180, 180, 0])
  })

  it('莊家放槍：多付莊家台', () => {
    const won = perform(discard(northGame(1), 'N'), 1, 'hu')

    expect(win(won).winners[0]).toMatchObject({ dealerItems: [{ name: '莊家', tai: 1 }] })
    expect(win(won).deltas).toEqual([-200, 200, 0, 0])
  })

  it('閒家自摸：三家各付，莊家台只向莊家收', () => {
    // 座位 1：門清自摸3 獨聽1 中1 風1 地胡16 = 22 台。
    const game = northGame(1, undefined, ['m9', 'N'])
    const won = perform(passAll(discard(game, 'm9')), 1, 'hu')

    expect(win(won).winners[0]!.score.tai).toBe(22)
    expect(win(won).deltas).toEqual([-560, 1640, -540, -540])
  })

  it('莊家自摸：三家都付莊家台', () => {
    // 門清自摸3 獨聽不計(天胡) 中1 風1 天胡24 = 29 台，加莊家 1。
    const won = perform(northGame(0), 0, 'hu')

    expect(win(won).deltas).toEqual([2100, -700, -700, -700])
  })

  it('底與每台可以調整', () => {
    const won = perform(discard(northGame(1, { base: 50, perTai: 10 }), 'N'), 1, 'hu')

    expect(win(won).deltas).toEqual([-100, 100, 0, 0])
  })

  it('一炮多響：放槍者各付一份', () => {
    const game = fixedGame({ hands: [JUNK[0], WAITS_N, ALSO_WAITS_N, JUNK[2]], draws: ['N'] })
    const won = perform(perform(discard(game, 'N'), 1, 'hu'), 2, 'hu')
    const [first, second] = win(won).winners
    const [a, b] = [first!.payments[0]!.amount, second!.payments[0]!.amount]

    expect(win(won).deltas).toEqual([-a - b, a, b, 0])
  })

  it('分數跨局累計', () => {
    const won = perform(discard(northGame(1), 'N'), 1, 'hu')
    const next = applyAction(won, { type: 'next-hand' })

    expect(scores(next)).toEqual([-200, 200, 0, 0])
  })
})

describe('莊家與連莊台', () => {
  /** 莊家連自摸：每一局都用同一副固定牌接在上一局後面。 */
  function dealerWins(times: number) {
    let game = northGame(0)
    for (let i = 0; i < times; i++) {
      const next = applyAction(perform(game, 0, 'hu'), { type: 'next-hand' })
      game = { ...northGame(0), dealerStreak: next.dealerStreak, scores: next.scores }
    }
    return win(perform(game, 0, 'hu')).winners[0]!.dealerItems
  }

  it('連 N 拉 N 為 2N 台', () => {
    expect(dealerWins(1)).toEqual([
      { name: '莊家', tai: 1 },
      { name: '連1拉1', tai: 2 },
    ])
  })

  it('連莊最多算 10 次', () => {
    expect(dealerWins(12)).toEqual([
      { name: '莊家', tai: 1 },
      { name: '連10拉10', tai: 20 },
    ])
  })
})

describe('台數結算用到的牌局情況', () => {
  const names = (game: GameState) => win(game).winners[0]!.score.items.map((item) => item.name)

  it('花牌與門風依座位認定', () => {
    const game = fixedGame({
      hands: [JUNK[0], WAITS_N, JUNK[1], JUNK[2]],
      draws: ['N'],
      rules: { flowerRule: 'own' },
    })
    const won = perform(discard(game, 'N'), 1, 'hu')

    // 座位 1 是南家、東風圈：東風刻只算圈風。
    expect(names(won)).toContain('圈風（東）')
    expect(names(won).filter((name) => name.startsWith('門風'))).toEqual([])
  })

  it('摸到花補牌後自摸算槓上開花', () => {
    // 莊家打出第 17 張後，座位 1 摸到花，補進北風。
    const wall = stackWall({ dealer: 0, hands: [JUNK[0], WAITS_N, JUNK[1], JUNK[2]], draws: ['p9', 'h1'], replacements: ['N'] })
    const drawn = passAll(discard(createGame({ seed: 1, setup: { dealer: 0, wall } }), 'p9'))
    const won = perform(drawn, 1, 'hu')

    expect(names(won)).toContain('槓上開花')
  })

  it('起手補花不算槓上開花', () => {
    const flowered = hand('h1 m2 m3 p1 p2 p3 s1 s2 s3 E E E Z Z Z N')
    const wall = stackWall({ dealer: 0, hands: [flowered, ...JUNK], draws: ['N'], replacements: ['m1'] })
    const won = perform(createGame({ seed: 1, setup: { dealer: 0, wall } }), 0, 'hu')

    expect(names(won)).not.toContain('槓上開花')
  })
})

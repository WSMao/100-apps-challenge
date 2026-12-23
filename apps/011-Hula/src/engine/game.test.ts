import { describe, expect, it } from 'vitest'
import { passAll } from './fixtures'
import {
  applyAction,
  createGame,
  IllegalActionError,
  nextSeat,
  viewFor,
  SEATS,
  stackWall,
  TILE_KINDS,
  type GameState,
  type Tile,
} from './index'

const flowerCount = (game: GameState) =>
  viewFor(game, 0).players.reduce((sum, p) => sum + p.flowers.length, 0)

/** 目前輪到的座位打出理牌後的第一張。 */
function discardFirst(game: GameState): GameState {
  const seat = viewFor(game, 0).turn
  return passAll(applyAction(game, { type: 'discard', seat, tile: viewFor(game, seat).hand[0]! }))
}

describe('開局', () => {
  it('四家各拿 16 張，莊家先摸一張成 17 張，扣掉起手與補花的牌', () => {
    const game = createGame({ seed: 1 })
    const dealer = viewFor(game, 0).dealer

    for (const seat of SEATS) {
      expect(viewFor(game, seat).hand).toHaveLength(seat === dealer ? 17 : 16)
    }
    expect(viewFor(game, 0).wallRemaining).toBe(144 - 64 - 1 - flowerCount(game))
    expect(viewFor(game, 0).turn).toBe(dealer)
  })
})

describe('打牌', () => {
  it('打出的牌進牌河並標為最後一張，下家自動摸牌', () => {
    const game = createGame({ seed: 1 })
    const dealer = viewFor(game, 0).dealer
    const tile = viewFor(game, dealer).hand[0]!

    const after = applyAction(game, { type: 'discard', seat: dealer, tile })

    const view = viewFor(after, nextSeat(dealer))
    expect(view.players[dealer]!.river).toEqual([tile])
    expect(view.lastDiscard).toEqual({ seat: dealer, tile })
    expect(view.turn).toBe(nextSeat(dealer))
    expect(view.hand).toHaveLength(17)
    expect(view.hand).toContain(view.drawn)
    expect(viewFor(after, dealer).hand).toHaveLength(16)
    expect(viewFor(after, dealer).drawn).toBeNull()
    expect(view.wallRemaining).toBe(144 - 64 - 2 - flowerCount(after))
  })

  it('相同亂數種子與動作序列得到相同結果，不同種子發出不同的牌', () => {
    const play = (seed: number) => {
      let game = createGame({ seed })
      for (let i = 0; i < 10; i++) game = discardFirst(game)
      return SEATS.map((seat) => viewFor(game, seat))
    }

    expect(play(42)).toEqual(play(42))
    expect(play(42)).not.toEqual(play(43))
  })

  it('非本人回合或打出手上沒有的牌會被拒絕', () => {
    const game = createGame({ seed: 1 })
    const dealer = viewFor(game, 0).dealer
    const other = nextSeat(dealer)
    const missing = TILE_KINDS.find((kind) => !viewFor(game, dealer).hand.includes(kind))!

    expect(() =>
      applyAction(game, { type: 'discard', seat: other, tile: viewFor(game, other).hand[0]! }),
    ).toThrow(IllegalActionError)
    expect(() => applyAction(game, { type: 'discard', seat: dealer, tile: missing })).toThrow(
      IllegalActionError,
    )
  })
})

const hand = (codes: string) => codes.split(' ') as Tile[]
const MINE = hand('m1 m1 m2 m3 m4 p5 p6 p7 s1 s2 s3 E E Z Z P')

describe('座位可見狀態', () => {
  const view = (seed: number, others: Tile[][], laterDraws: Tile[]) =>
    viewFor(
      createGame({
        seed,
        setup: {
          dealer: 0,
          wall: stackWall({ dealer: 0, hands: [MINE, ...others], draws: ['m9', ...laterDraws] }),
        },
      }),
      0,
    )
  const A = hand('p1 p1 p1 p2 p2 p2 p3 p3 p3 p4 p4 p4 s9 s9 s9 N')
  const B = hand('s4 s4 s4 s5 s5 s5 s6 s6 s6 s7 s7 s7 W W W F')
  const C = hand('m5 m5 m5 m6 m6 m6 m7 m7 m7 m8 m8 m8 S S S N')

  it('手牌自動理牌', () => {
    const shuffled = [...MINE].reverse()
    const game = createGame({
      seed: 1,
      setup: { dealer: 0, wall: stackWall({ dealer: 0, hands: [shuffled, A, B, C], draws: ['m9'] }) },
    })

    expect(viewFor(game, 0).hand).toEqual(
      hand('m1 m1 m2 m3 m4 m9 p5 p6 p7 s1 s2 s3 E E Z Z P'),
    )
  })

  it('不隨他人手牌、牌牆順序或亂數種子而改變', () => {
    expect(view(1, [A, B, C], ['p9', 's8'])).toEqual(view(2, [C, A, B], ['s8', 'p9']))
  })
})

describe('合法動作', () => {
  it('只有輪到的座位能打牌，手上每種牌各一個選項', () => {
    const game = createGame({ seed: 1 })
    const dealer = viewFor(game, 0).dealer
    const view = viewFor(game, dealer)

    expect(view.legalActions).toEqual(
      [...new Set(view.hand)].map((tile) => ({ type: 'discard', seat: dealer, tile })),
    )
    expect(viewFor(game, nextSeat(dealer)).legalActions).toEqual([])
  })
})

/** 一路打到這局結束。 */
function playOut(game: GameState): GameState {
  for (let i = 0; i < 200 && viewFor(game, 0).result === null; i++) game = discardFirst(game)
  return game
}

describe('流局', () => {
  it('牌牆剩 16 張、打出的牌無人胡即流局', () => {
    const ended = playOut(createGame({ seed: 7 }))
    const view = viewFor(ended, 0)

    expect(view.result).toEqual({ type: 'draw', reason: 'wall-exhausted' })
    expect(view.wallRemaining).toBe(16)
    expect(view.players.flatMap((p) => p.river)).toHaveLength(144 - 64 - 16 - flowerCount(ended))
    expect(view.players.map((p) => p.handCount)).toEqual([16, 16, 16, 16])
    for (const seat of SEATS) {
      expect(viewFor(ended, seat).legalActions).toEqual([{ type: 'next-hand' }])
    }
  })

  it('下一局由同一位莊家連莊，重新發牌', () => {
    const ended = playOut(createGame({ seed: 7 }))
    const next = applyAction(ended, { type: 'next-hand' })
    const before = viewFor(ended, 0)
    const view = viewFor(next, 0)

    expect(view.dealer).toBe(before.dealer)
    expect(before.dealerStreak).toBe(0)
    expect(view.dealerStreak).toBe(1)
    expect(view.roundWind).toBe(before.roundWind)
    expect(view.result).toBeNull()
    expect(view.wallRemaining).toBe(144 - 64 - 1 - flowerCount(next))
    expect(view.players.flatMap((p) => p.river)).toEqual([])
    expect(view.hand).not.toEqual(viewFor(createGame({ seed: 7 }), 0).hand)
  })

  it('局未結束時不能開下一局', () => {
    expect(() => applyAction(createGame({ seed: 1 }), { type: 'next-hand' })).toThrow(
      IllegalActionError,
    )
  })
})

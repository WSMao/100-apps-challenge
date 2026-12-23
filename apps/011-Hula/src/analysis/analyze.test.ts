import { describe, expect, it } from 'vitest'
import { viewFor, type SeatView, type Tile } from '../engine'
import { fixedGame, hand, JUNK, WAITS_N } from '../engine/fixtures'
import { analyzeHand } from './analyze'

/** 座位 0 做莊，開局摸進 draw。 */
function dealerView(tiles: readonly Tile[], draw: Tile): SeatView {
  return viewFor(fixedGame({ hands: [tiles, ...JUNK], draws: [draw] }), 0)
}

const optionFor = (view: SeatView, discard: Tile | null) =>
  analyzeHand(view).options.find((option) => option.discard === discard)!

const draws = (view: SeatView, discard: Tile | null) =>
  optionFor(view, discard).draws.map(({ tile, remaining }) => [tile, remaining])

describe('分析器', () => {
  it('列出每種打法的向聽數與進張', () => {
    const view = dealerView(WAITS_N, 'F')

    expect(optionFor(view, 'F').shanten).toBe(0)
    expect(draws(view, 'F')).toEqual([['N', 3]])
    expect(optionFor(view, 'N').shanten).toBe(0)
    expect(draws(view, 'N')).toEqual([['F', 3]])
  })

  it('剩餘張數扣掉牌河、各家副露與自己的牌', () => {
    const view = dealerView(WAITS_N, 'F')
    const players = view.players.map((player) => ({ ...player }))
    players[1]!.river = ['N']
    players[2]!.melds = [{ type: 'pung', tiles: ['F', 'F', 'F'], claimed: 'F', from: 1 }]
    // 別家暗槓看不到是什麼牌，不能扣。
    players[3]!.melds = [{ type: 'kong', kind: 'concealed', tiles: null }]
    const seen = { ...view, players }

    expect(draws(seen, 'F')).toEqual([['N', 2]])
    expect(draws(seen, 'N')).toEqual([['F', 0]])
  })

  it('有人加槓中的那張也看得到', () => {
    const view = dealerView(WAITS_N, 'F')

    expect(draws({ ...view, robbing: { seat: 1, tile: 'N' } }, 'F')).toEqual([['N', 2]])
  })

  it('下一張摸到進張的機率 = 進張剩餘張數 / 所有沒看到的牌', () => {
    const option = optionFor(dealerView(WAITS_N, 'F'), 'F')

    // 136 張非花牌，看得到自己的 17 張。
    expect(option.remaining).toBe(3)
    expect(option.probability).toBeCloseTo(3 / 119)
  })

  it('沒輪到自己時分析手上的 16 張', () => {
    const view = viewFor(fixedGame({ hands: [WAITS_N, ...JUNK], draws: ['F'] }), 1)

    expect(analyzeHand(view).options.map((option) => option.discard)).toEqual([null])
  })

  it('聽牌時列出胡每一張的台型與台數（以放槍胡計）', () => {
    const [prospect, ...others] = optionFor(dealerView(WAITS_N, 'F'), 'F').prospects

    expect(others).toEqual([])
    expect(prospect).toEqual({
      tile: 'N',
      missing: 1,
      tai: 4,
      items: [
        { name: '門清', tai: 1 },
        { name: '三元牌（中）', tai: 1 },
        { name: '風牌（東）', tai: 1 },
        { name: '獨聽', tai: 1 },
      ],
    })
  })

  it('已宣告聽牌時加計宣告聽牌', () => {
    const view = dealerView(WAITS_N, 'F')
    const players = view.players.map((player) => ({ ...player, ready: player.seat === 0 }))

    const [prospect] = optionFor({ ...view, players }, 'F').prospects

    expect(prospect!.items.map((item) => item.name)).toContain('宣告聽牌')
    expect(prospect!.tai).toBe(5)
  })

  it('台數照這桌的花牌算法', () => {
    const view = dealerView(WAITS_N, 'F')
    const players = view.players.map((player) => ({ ...player }))
    players[0]!.flowers = ['h2']
    const tai = (flowerRule: 'all' | 'own') =>
      optionFor({ ...view, players, rules: { ...view.rules, flowerRule } }, 'F').prospects[0]!.tai

    expect(tai('all')).toBe(5)
    // 只算正花與圈風門風：夏不是莊家的正花，東風算圈風與門風兩台。
    expect(tai('own')).toBe(5)
    expect(
      optionFor({ ...view, players, rules: { ...view.rules, flowerRule: 'own' } }, 'F').prospects[0]!.items.map(
        (item) => item.name,
      ),
    ).toEqual(['門清', '三元牌（中）', '圈風（東）', '門風（東）', '獨聽'])
  })

  /** 四組萬子面子、p1 p2 搭子、東北各一張。 */
  const MANY_MAN = hand('m1 m2 m3 m4 m5 m6 m7 m8 m9 m1 m2 m3 p1 p2 E N')

  const needing = (view: SeatView, discard: Tile, name: string) =>
    optionFor(view, discard).prospects.find((prospect) => prospect.items.some((item) => item.name === name))?.missing

  it('還沒聽牌時列出可能做到的台型、台數與還差幾張', () => {
    const view = dealerView(MANY_MAN, 'F')
    const { shanten, prospects } = optionFor(view, 'F')

    expect(shanten).toBe(1)
    expect(prospects[0]!.missing).toBe(2)
    // 湊東刻、北對：再進 3 張。全做成萬子：再進 5 張。
    expect(needing(view, 'F', '混一色')).toBe(3)
    expect(needing(view, 'F', '清一色')).toBe(5)
    // 越遠的台型台數越高，否則不列。
    const tai = prospects.map((prospect) => prospect.tai)
    expect(tai).toEqual([...new Set(tai)].sort((a, b) => a - b))
  })

  it('台型不會用到已經全部看得到的牌', () => {
    const view = dealerView(hand('m1 m2 m3 p4 p5 p6 s7 s8 s9 m5 m6 p1 p2 Z Z N'), 'F')
    expect(needing(view, 'F', '三元牌（中）')).toBeDefined()

    const players = view.players.map((player) => ({ ...player }))
    players[1]!.river = ['Z', 'Z']

    expect(needing({ ...view, players }, 'F', '三元牌（中）')).toBeUndefined()
  })
})

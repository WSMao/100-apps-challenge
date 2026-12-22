import { describe, expect, it } from 'vitest'
import { applyAction, createGame, removeTiles, SEATS, stackWall, viewFor, waitingTiles, type Tile } from '../engine'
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
      const action = SEATS.map((seat) => chooseAction(viewFor(game, seat))).find((a) => a !== null)!
      game = applyAction(game, action)
    }

    expect(viewFor(game, 0).result).not.toBeNull()
    expect(chooseAction(viewFor(game, 0))).toBeNull()
  })

  it('能自摸就胡', () => {
    const game = fixedGame({ hands: [WAITS_N, ...JUNK], draws: ['N'] })

    expect(chooseAction(viewFor(game, 0))).toEqual({ type: 'hu', seat: 0, tile: 'N' })
  })

  it('碰了也不會更接近聽牌時按過', () => {
    // 已聽牌且 m5 是唯一的對子：碰了只剩單吊，沒有更接近胡牌。
    const tenpai = hand('m1 m2 m3 p1 p2 p3 s1 s2 s3 p7 p8 p9 p4 p5 m5 m5')
    const plain = [
      hand('m4 m7 p4 p6 s4 s7 s9 E S W N Z F P m9 p5'),
      hand('m1 m8 p2 p5 p8 s2 s5 s8 E S W N Z F P m3'),
      hand('m2 m8 p2 p5 p8 s2 s5 s8 E S W N Z F P m9'),
    ]
    const game = discard(
      fixedGame({ hands: [plain[0]!, plain[1]!, tenpai, plain[2]!], draws: ['m5'] }),
      'm5',
    )

    expect(chooseAction(viewFor(game, 2))).toEqual({ type: 'pass', seat: 2, tile: 'm5' })
  })

  /** 座位 0 打出 tile，座位 1（下家）拿 mine。 */
  const offered = (mine: string, tile: 'm5' | 'E') =>
    discard(
      fixedGame({
        hands: [
          hand('m4 m7 p4 p6 s4 s7 s9 S W N Z F P m9 p5 p1'),
          hand(mine),
          hand('m1 m8 p2 p5 p8 s2 s5 s8 S W N Z F P m3 m2'),
          hand('m2 m8 p2 p5 p8 s2 s5 s8 S W N Z F P m9 m4'),
        ],
        draws: [tile],
      }),
      tile,
    )

  it('碰了更接近聽牌就碰', () => {
    const game = offered('E E m1 m2 m3 p1 p2 p3 s1 s2 s3 p7 p9 s9 m6 m9', 'E')

    expect(chooseAction(viewFor(game, 1))).toEqual({ type: 'pung', seat: 1, tile: 'E' })
  })

  it('吃了更接近聽牌就吃，選不拆掉好搭子的組法', () => {
    // m3 m4 m6 在手：吃 m5 用 m3 m4 會留下孤張 m6，用 m4 m6 則留下 m3。
    const game = offered('m3 m4 m6 m7 p1 p2 p3 s1 s2 s3 p7 p9 s9 s9 E Z', 'm5')

    const action = chooseAction(viewFor(game, 1))

    expect(action).toMatchObject({ type: 'chow', tile: 'm5' })
    expect(action).not.toMatchObject({ using: ['m4', 'm6'] })
  })

  it('槓會拆掉順子時改碰', () => {
    // m5 三張裡有一張要配 m6 m7 成順子：碰了更近，槓了原地踏步。
    const game = offered('m5 m5 m5 m6 m7 p1 p2 p3 s1 s2 s3 p7 p9 E S W', 'm5')

    expect(chooseAction(viewFor(game, 1))).toEqual({ type: 'pung', seat: 1, tile: 'm5' })
  })

  it('不影響牌型的暗槓就槓', () => {
    const game = fixedGame({
      hands: [hand('E E E m1 m2 m3 p1 p2 p3 s1 s2 s3 p7 p9 s9 m6'), JUNK[0].map((t) => (t === 'E' ? 'm2' : t)), JUNK[1], JUNK[2]],
      draws: ['E'],
    })

    expect(chooseAction(viewFor(game, 0))).toEqual({ type: 'kong', seat: 0, tile: 'E' })
  })

  it('叫牌後打牌保住聽牌', () => {
    let game = offered('E E m1 m2 m3 p1 p2 p3 s1 s2 s3 p7 p8 m9 m9 s5', 'E')
    game = applyAction(game, chooseAction(viewFor(game, 1))!)
    game = applyAction(game, chooseAction(viewFor(game, 1))!)

    const view = viewFor(game, 1)
    const melded = view.players[1]!.melds.flatMap((meld) => meld.tiles!)
    expect(waitingTiles(view.hand, melded).length).toBeGreaterThan(0)
  })

  it('不打出會拆掉聽牌的牌', () => {
    const mine = hand('m4 m5 m6 m7 m7 m7 p2 p3 s1 s1 s1 s3 s4 s4 s7 s8')
    const others = [
      hand('m1 m1 m2 m2 p5 p5 p6 p6 E E S S W W N N'),
      hand('m3 m3 m8 m8 p7 p7 p8 p8 E E S S W W N N'),
      hand('m9 m9 p9 p9 s5 s5 s6 s6 Z Z F F P P m1 m2'),
    ]
    const game = fixedGame({ hands: [mine, ...others], draws: ['s9'] })

    const action = chooseAction(viewFor(game, 0)) as { tile: Tile }
    const rest = removeTiles(viewFor(game, 0).hand, [action.tile])

    expect(waitingTiles(rest).length).toBeGreaterThan(0)
  })

  it('別家放槍就胡', () => {
    const game = discard(fixedGame({ hands: [JUNK[0], WAITS_N, JUNK[1], JUNK[2]], draws: ['N'] }), 'N')

    expect(chooseAction(viewFor(game, 1))).toEqual({ type: 'hu', seat: 1, tile: 'N' })
  })
})

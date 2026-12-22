import { describe, expect, it } from 'vitest'
import { viewFor, type GameState, type Seat, type SeatView, type Tile } from '../engine'
import { ALSO_WAITS_N, discard, fixedGame, hand, JUNK, passAll, perform, WAITS_N } from '../engine/fixtures'
import { analyzeHand } from './analyze'

/** 依序打牌，沒人要叫牌。 */
function playOut(game: GameState, ...tiles: Tile[]) {
  return tiles.reduce((state, tile) => passAll(discard(state, tile)), game)
}

/** 座位 0 做莊；第一巡打出 F m1 p1 s1（下家起都是摸什麼打什麼），再摸 P。 */
function secondTurn() {
  const game = fixedGame({ hands: [WAITS_N, ...JUNK], draws: ['F', 'm1', 'p1', 's1', 'P'] })
  return playOut(game, 'F', 'm1', 'p1', 's1')
}

const riskOf = (game: GameState, tile: Tile, seat: Seat) =>
  analyzeHand(viewFor(game, 0))
    .options.find((option) => option.discard === tile)!
    .risks.find((risk) => risk.seat === seat)!

describe('放槍風險：依本桌規則一定安全的牌', () => {
  it('某家上次打牌之後別人打出的牌，他在摸牌前胡不了', () => {
    const game = secondTurn()

    // 下家打完 m1 之後，對家打 p1、上家打 s1。
    expect(riskOf(game, 'p1', 1).level).toBe('safe')
    expect(riskOf(game, 's1', 1).level).toBe('safe')
    expect(riskOf(game, 's1', 2).level).toBe('safe')
    expect(riskOf(game, 'p1', 1).reasons.join()).toContain('過水')
    // m1 打在對家、上家摸打之前，對他們沒有保證。
    expect(riskOf(game, 'm1', 2).level).not.toBe('safe')
    expect(riskOf(game, 'p1', 3).level).not.toBe('safe')
  })
  it('某家剛打出的現物，他打牌前摸過牌就胡不了', () => {
    const risk = riskOf(secondTurn(), 'm1', 1)

    expect(risk).toMatchObject({ level: 'safe', score: 0 })
    expect(risk.reasons.join()).toContain('現物')
  })

  it('較早打過的牌不算安全：本桌沒有振聽', () => {
    // 第二巡：下家改打 m4，m1 變成他前一巡的牌；之後沒有人再打 m1。
    const game = playOut(fixedGame({ hands: [WAITS_N, ...JUNK], draws: ['F', 'm1', 'p1', 's1', 'P', 'm4', 'p4', 's4', 'N'] }),
      'F', 'm1', 'p1', 's1', 'P', 'm4', 'p4', 's4')
    // 三家在第一巡之後又摸打過，m1 對下家沒有任何保證。
    const risk = riskOf(game, 'm1', 1)

    expect(risk.level).not.toBe('safe')
    expect(risk.reasons.join()).toContain('沒有振聽')
  })

  it('吃、碰之後直接打的那張不算安全：打之前沒摸牌，沒有過水', () => {
    // 下家碰掉莊家的 S，接著沒摸牌就打 m1；對家、上家摸打後輪回座位 0。
    const mine = hand('m1 m2 m3 p1 p2 p3 s1 s2 s3 E E E Z Z Z S')
    let game = fixedGame({ hands: [mine, JUNK[0], JUNK[2], ALSO_WAITS_N], draws: ['F', 'p9', 's9', 'P'] })
    game = passAll(perform(discard(game, 'S'), 1, 'pung'))
    game = playOut(game, 'm1', 'p9', 's9')
    expect(viewFor(game, 0).discardLog[1]).toEqual({ seat: 1, tile: 'm1', drew: false, declared: false })
    // 對家、上家打的不是 m1，只能靠下家自己那張判斷。
    expect(riskOf(game, 'm1', 1).level).not.toBe('safe')
  })

  it('能胡這張的型全被看到的牌擋死時是安全的', () => {
    const view = viewFor(secondTurn(), 0)
    const players = view.players.map((player) => ({ ...player }))
    // N 只剩自己手上這張以外三張都在牌河：沒人能單吊或碰胡。
    players[2]!.river = ['N', 'N', 'N']
    const risks = analyzeHand({ ...view, players }).options.find((option) => option.discard === 'N')!.risks

    expect(risks.map((risk) => risk.level)).toEqual(['safe', 'safe', 'safe'])
    expect(risks[0]!.reasons.join()).toContain('湊不出')
  })
})

describe('放槍風險：推估值', () => {
  const MINE = hand('m1 m2 m3 m5 p1 p2 p3 s1 s2 E E E Z Z Z N')

  /** 座位 0 做莊的第一手：牌河是空的，再依需要改公開資訊。 */
  function scene(change: (players: SeatView['players'], view: SeatView) => void = () => {}): SeatView {
    const view = viewFor(fixedGame({ hands: [MINE, ...JUNK], draws: ['P'] }), 0)
    const players = view.players.map((player) => ({ ...player }))
    const next = { ...view, players, discardLog: [...view.discardLog] }
    change(players, next)
    return next
  }

  const risk = (view: SeatView, tile: Tile, seat: Seat = 1) =>
    analyzeHand(view).options.find((option) => option.discard === tile)!.risks.find((r) => r.seat === seat)!

  const ready = scene((players) => (players[1]!.ready = true))

  it('宣告聽牌的人風險高於沒宣告的，並說明理由', () => {
    expect(risk(ready, 'm5').score).toBeGreaterThan(risk(ready, 'm5', 2).score)
    expect(risk(ready, 'm5').level).toBe('high')
    expect(risk(ready, 'm5').reasons.join()).toContain('已宣告聽牌')
    expect(risk(ready, 'm5', 2).level).toBe('low')
  })

  it('能胡的型越多越危險：中張 > 邊張 > 生字牌 > 只剩一張沒看到的字牌', () => {
    const seen = scene((players) => {
      players[1]!.ready = true
      players[2]!.river = ['N', 'N']
    })
    const scores = [risk(ready, 'm5'), risk(ready, 'm1'), risk(ready, 'N'), risk(seen, 'N')].map((r) => r.score)

    expect(scores).toEqual([...scores].sort((a, b) => b - a))
    expect(new Set(scores).size).toBe(4)
    expect(risk(ready, 'm5').reasons.join()).toContain('兩面')
  })

  it('筋：他打過二萬和八萬，五萬較不容易被兩面胡', () => {
    const suji = scene((players) => {
      players[1]!.ready = true
      players[1]!.river = ['m2', 'm8']
    })

    expect(risk(suji, 'm5').score).toBeLessThan(risk(ready, 'm5').score)
    expect(risk(suji, 'm5').reasons.join()).toContain('筋')
  })

  it('宣告聽牌後出現過卻沒胡的牌風險很低，但不保證安全', () => {
    const passedBy = scene((players, view) => {
      players[1]!.ready = true
      view.discardLog.push(
        { seat: 1, tile: 'F', drew: true, declared: true },
        { seat: 2, tile: 'm5', drew: true, declared: false },
        { seat: 1, tile: 'P', drew: true, declared: false },
      )
    })

    expect(risk(passedBy, 'm5')).toMatchObject({ level: 'low' })
    expect(risk(passedBy, 'm5').reasons.join()).toContain('宣告聽牌後')
  })

  it('副露集中同一門時，那一門較危險', () => {
    const manzu = scene((players) => {
      players[1]!.melds = [
        { type: 'pung', tiles: ['m7', 'm7', 'm7'], claimed: 'm7', from: 2 },
        { type: 'chow', tiles: ['m7', 'm8', 'm9'], claimed: 'm8', from: 0 },
      ]
    })
    const plain = scene()

    expect(risk(manzu, 'm5').score).toBeGreaterThan(risk(plain, 'm5').score)
    expect(risk(manzu, 'p1').score / risk(manzu, 'm1').score).toBeLessThan(
      risk(plain, 'p1').score / risk(plain, 'm1').score,
    )
    expect(risk(manzu, 'm5').reasons.join()).toContain('萬子')
  })
})

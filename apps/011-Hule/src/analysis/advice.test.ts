import { describe, expect, it } from 'vitest'
import { viewFor, type SeatView, type Tile } from '../engine'
import { fixedGame, hand, JUNK, WAITS_N } from '../engine/fixtures'
import { analyzeHand } from './analyze'

/** 座位 0 做莊的第一手，再依需要改公開資訊。 */
function scene(mine: readonly Tile[], draw: Tile, change: (view: SeatView) => void = () => {}): SeatView {
  const view = viewFor(fixedGame({ hands: [mine, ...JUNK], draws: [draw] }), 0)
  const next = { ...view, players: view.players.map((player) => ({ ...player })), discardLog: [...view.discardLog] }
  change(next)
  return next
}

/** 下家宣告聽牌，剛打出 tile。 */
const downReady = (tile: Tile) => (view: SeatView) => {
  view.players[1]!.ready = true
  view.players[1]!.river = [tile]
  view.discardLog.push({ seat: 1, tile, drew: true, declared: true })
}

/** 離聽牌很遠的散牌，手上有一張 s9。 */
const FAR = hand('m1 m3 m6 m9 p2 p5 p8 p9 s1 s4 s7 s9 E N F P')

describe('綜合建議', () => {
  it('沒有人有聽牌跡象時，建議進張最好的打法', () => {
    const view = scene(WAITS_N, 'F')
    const { advice } = analyzeHand(view)

    expect(advice).toMatchObject({ stance: 'attack' })
    expect(['F', 'N']).toContain(advice!.discard)
    expect(advice!.reasons.join()).toContain('聽牌')
  })

  it('手牌還遠、有人宣告聽牌時建議防守，打安全牌並說明放棄了什麼', () => {
    const { advice, options } = analyzeHand(scene(FAR, 'm5', downReady('s9')))

    expect(advice).toMatchObject({ stance: 'defend', discard: 's9' })
    expect(options.find((option) => option.discard === 's9')!.risks[0]!.level).toBe('safe')
    const text = advice!.reasons.join('\n')
    expect(text).toContain('下家已宣告聽牌')
    expect(text).toMatch(/打九條.*下家安全/)
    expect(text).toContain('沒選進張最好的')
  })

  it('自己已能聽牌時照聽，並說明取捨', () => {
    const { advice, options } = analyzeHand(scene(WAITS_N, 'F', downReady('s9')))

    expect(advice).toMatchObject({ stance: 'attack' })
    expect(options.find((option) => option.discard === advice!.discard)!.shanten).toBe(0)
    expect(advice!.reasons.join()).toContain('你已能聽牌')
  })

  it('差一張聽牌、有人宣告聽牌時兼顧：同樣快的打法中挑較安全的', () => {
    // 東、北單張：打哪張都還差 1 張聽牌；下家剛打北。
    const mine = hand('m1 m2 m3 m4 m5 m6 m7 m8 m9 p1 p2 p3 s1 s2 E N')
    const { advice, options } = analyzeHand(scene(mine, 'P', downReady('N')))

    expect(advice).toMatchObject({ stance: 'balance', discard: 'N' })
    expect(options.find((option) => option.discard === 'N')!.shanten).toBe(1)
  })

  it('不用打牌時沒有建議', () => {
    const view = viewFor(fixedGame({ hands: [WAITS_N, ...JUNK], draws: ['F'] }), 1)

    expect(analyzeHand(view).advice).toBeNull()
  })
})

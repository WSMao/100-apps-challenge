/** 思考時間到時代打的動作。 */
import { describe, expect, it } from 'vitest'
import { ALSO_WAITS_N, discard, fixedGame, hand, JUNK, perform, WAITS_N } from './fixtures'
import { timeoutAction, viewFor } from './index'

const sDiscarded = () =>
  discard(fixedGame({ hands: [WAITS_N, JUNK[0], JUNK[2], ALSO_WAITS_N], draws: hand('S') }), 'S')

describe('思考時間到', () => {
  it('輪到自己就打出剛摸到的牌', () => {
    const game = fixedGame({ hands: [WAITS_N, ...JUNK], draws: hand('m9') })

    expect(timeoutAction(viewFor(game, 0))).toEqual({ type: 'discard', seat: 0, tile: 'm9' })
  })

  it('能胡就胡', () => {
    const game = fixedGame({ hands: [WAITS_N, ...JUNK], draws: hand('N') })

    expect(timeoutAction(viewFor(game, 0))).toEqual({ type: 'hu', seat: 0, tile: 'N' })
  })

  it('別人打的牌不叫吃碰槓', () => {
    // 座位 1 手上有一對 S，可以碰莊家打出的 S。
    const game = sDiscarded()

    expect(timeoutAction(viewFor(game, 1))).toEqual({ type: 'pass', seat: 1, tile: 'S' })
  })

  it('碰完沒有摸牌時也打得出牌', () => {
    const punged = perform(sDiscarded(), 1, 'pung')

    const action = timeoutAction(viewFor(punged, 1))
    expect(action?.type).toBe('discard')
    expect(viewFor(punged, 1).legalActions).toContainEqual(action)
  })

  it('沒有要決定的事就不做事，也不代開下一局', () => {
    const waiting = fixedGame({ hands: [WAITS_N, ...JUNK], draws: hand('m9') })
    expect(timeoutAction(viewFor(waiting, 1))).toBeNull()

    const over = perform(discard(fixedGame({ hands: [JUNK[0], WAITS_N, JUNK[1], JUNK[2]], draws: hand('N') }), 'N'), 1, 'hu')
    expect(timeoutAction(viewFor(over, 0))).toBeNull()
  })
})

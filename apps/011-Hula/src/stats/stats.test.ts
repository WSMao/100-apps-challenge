// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { stackWall, createGame, viewFor, type GameState } from '../engine'
import { discard, hand, JUNK, perform, WAITS_N } from '../engine/fixtures'
import { loadStats, recordHand } from './stats'

beforeEach(() => localStorage.clear())

/** 座位 0 做莊打出北風，hands 裡聽北風的那家胡。 */
function shot(hands: readonly (readonly ReturnType<typeof hand>[number][])[], winners: (1 | 2)[]): GameState {
  const setup = { dealer: 0, wall: stackWall({ dealer: 0, hands, draws: hand('N') }) } as const
  return winners.reduce((game, seat) => perform(game, seat, 'hu'), discard(createGame({ seed: 1, setup }), 'N'))
}

describe('本機戰績', () => {
  it('沒打過是零', () => {
    expect(loadStats()).toEqual({ hands: 0, wins: 0, dealIns: 0, maxTai: 0 })
  })

  it('放槍、胡牌與最大台數（牌型台，不含莊家台）', () => {
    const game = shot([JUNK[0], WAITS_N, JUNK[2], JUNK[1]], [1])

    recordHand(viewFor(game, 0))
    expect(loadStats()).toEqual({ hands: 1, wins: 0, dealIns: 1, maxTai: 0 })

    localStorage.clear()
    recordHand(viewFor(game, 1))
    // 門清、獨聽、東、中各 1 台；放槍的是莊家，莊家台不算進來。
    expect(loadStats()).toEqual({ hands: 1, wins: 1, dealIns: 0, maxTai: 4 })
  })

  it('同一局重看只算一次；不同局累加，最大台數只升不降', () => {
    const first = viewFor(shot([JUNK[0], WAITS_N, JUNK[2], JUNK[1]], [1]), 1)
    recordHand(first)
    recordHand(first)
    expect(loadStats().hands).toBe(1)

    const lost = viewFor(shot([JUNK[0], JUNK[1], WAITS_N, JUNK[2]], [2]), 1)
    recordHand(lost)
    expect(loadStats()).toEqual({ hands: 2, wins: 1, dealIns: 0, maxTai: 4 })
  })

  it('還沒結束的局不記', () => {
    recordHand(viewFor(createGame({ seed: 1 }), 0))
    expect(loadStats().hands).toBe(0)
  })

  it('讀到壞資料當作零', () => {
    localStorage.setItem('hula.stats', '{"hands":"很多","wins":-1')
    expect(loadStats()).toEqual({ hands: 0, wins: 0, dealIns: 0, maxTai: 0 })
    localStorage.setItem('hula.stats', '{"hands":"很多","wins":2}')
    expect(loadStats()).toEqual({ hands: 0, wins: 2, dealIns: 0, maxTai: 0 })
  })
})

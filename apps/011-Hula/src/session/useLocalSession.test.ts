// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ALSO_WAITS_N, hand, JUNK, WAITS_N } from '../engine/fixtures'
import { stackWall } from '../engine'
import { useLocalSession, type LocalSessionOptions } from './useLocalSession'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('單機牌局', () => {
  it('電腦對手依序打牌，輪到玩家就停下來', () => {
    const { result } = renderHook(() => useLocalSession({ seed: 5, delayMs: 500 }))
    const pass = (times: number) => {
      for (let i = 0; i < times; i++) act(() => void vi.advanceTimersByTime(500))
    }

    pass(5)
    expect(result.current.view.seat).toBe(0)
    expect(result.current.view.turn).toBe(0)

    const [first] = result.current.view.legalActions
    act(() => result.current.act(first!))
    expect(result.current.view.turn).toBe(1)

    pass(1)
    expect(result.current.view.turn).toBe(2)
    pass(5)
    expect(result.current.view.turn).toBe(0)
    expect(result.current.view.players.map((p) => p.river.length > 0)).toEqual([true, true, true, true])
  })

  const fixed = (hands: ReturnType<typeof hand>[], draws: string) =>
    ({ dealer: 0, wall: stackWall({ dealer: 0, hands, draws: hand(draws) }) }) as const

  const run = (options: LocalSessionOptions) => {
    const hook = renderHook(() => useLocalSession(options))
    const pass = (times: number) => {
      for (let i = 0; i < times; i++) act(() => void vi.advanceTimersByTime(500))
    }
    const press = (type: string, tile: string) => {
      const action = hook.result.current.view.legalActions.find(
        (a) => a.type === type && 'tile' in a && a.tile === tile,
      )
      act(() => hook.result.current.act(action!))
    }
    return { view: () => hook.result.current.view, secondsLeft: () => hook.result.current.secondsLeft, pass, press }
  }

  it('宣告聽牌後摸到的牌自動打出', () => {
    const setup = fixed([WAITS_N, ...JUNK], 'm9 p7 p7 p7 m4')
    const table = run({ seed: 1, delayMs: 500, setup })

    table.press('declare-ready', 'm9')
    table.pass(4)

    expect(table.view().players[0]!.river).toEqual(['m9', 'm4'])
  })

  it('宣告聽牌後能胡時停下來等玩家', () => {
    const setup = fixed([WAITS_N, ...JUNK], 'm9 p7 p7 p7 N')
    const table = run({ seed: 1, delayMs: 500, setup })

    table.press('declare-ready', 'm9')
    table.pass(8)

    expect(table.view().players[0]!.river).toEqual(['m9'])
    expect(table.view().legalActions.map((a) => a.type)).toContain('hu')
  })

  it('電腦能胡玩家打出的牌就胡', () => {
    const setup = fixed([JUNK[0], WAITS_N, JUNK[1], JUNK[2]], 'N')
    const table = run({ seed: 1, delayMs: 500, setup })

    table.press('discard', 'N')
    table.pass(1)

    expect(table.view().result).toMatchObject({ type: 'win', from: 0, winners: [{ seat: 1 }] })
  })

  it('玩家思考時間到就打出摸到的牌', () => {
    const setup = fixed([WAITS_N, ...JUNK], 'm9 p7 p7 p7 m4')
    const table = run({ seed: 1, delayMs: 500, setup, thinkSeconds: 5 })

    table.pass(9)
    expect(table.view().players[0]!.river).toEqual([])
    expect(table.secondsLeft()).toBe(1)

    table.pass(1)
    expect(table.view().players[0]!.river).toEqual(['m9'])
    expect(table.secondsLeft()).toBeNull()
  })

  it('電腦回應期間不重算玩家的思考時間', () => {
    // 座位 1 做莊打出北風，玩家與座位 2 都能胡；座位 2 先回應。
    const hands = [
      ALSO_WAITS_N,
      hand('m1 m2 m3 p1 p2 p3 s1 s2 s3 E E E Z Z Z F'),
      hand('m1 m2 m3 p1 p2 p3 s1 s2 s3 S S S W W W N'),
      JUNK[2],
    ]
    const setup = { dealer: 1, wall: stackWall({ dealer: 1, hands, draws: ['N'] }) } as const
    const table = run({ seed: 1, delayMs: 3000, setup, thinkSeconds: 5 })

    table.pass(6)
    expect(table.view().legalActions.map((a) => a.type)).toEqual(['hu', 'pass'])
    table.pass(9)
    expect(table.secondsLeft()).toBe(1)
    table.pass(1)
    expect(table.view().result).toMatchObject({ type: 'win', winners: [{ seat: 2 }, { seat: 0 }] })
  })

  it('沒有設思考時間就一直等', () => {
    const table = run({ seed: 1, delayMs: 500, setup: fixed([WAITS_N, ...JUNK], 'm9') })

    table.pass(200)

    expect(table.view().players[0]!.river).toEqual([])
    expect(table.secondsLeft()).toBeNull()
  })
})


// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hand, JUNK, WAITS_N } from '../engine/fixtures'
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
    return { view: () => hook.result.current.view, pass, press }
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
})

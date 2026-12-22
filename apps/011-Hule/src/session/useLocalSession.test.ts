// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLocalSession } from './useLocalSession'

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
})

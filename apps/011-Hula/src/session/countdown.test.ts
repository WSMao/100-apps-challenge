import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { startCountdown } from './countdown'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const run = (seconds: number) => {
  const ticks: number[] = []
  const expire = vi.fn()
  const cancel = startCountdown(seconds, { onTick: (left) => ticks.push(left), onExpire: expire })
  return { ticks, expire, cancel }
}

it('每秒回報剩下幾秒，時間到叫一次', () => {
  const { ticks, expire } = run(3)

  vi.advanceTimersByTime(2999)
  expect(ticks).toEqual([3, 2, 1])
  expect(expire).not.toHaveBeenCalled()

  vi.advanceTimersByTime(5000)
  expect(expire).toHaveBeenCalledOnce()
})

it('取消後不再回報', () => {
  const { ticks, expire, cancel } = run(3)

  cancel()
  vi.advanceTimersByTime(5000)

  expect(ticks).toEqual([3])
  expect(expire).not.toHaveBeenCalled()
})

it('0 秒代表不限時', () => {
  const { ticks, expire } = run(0)

  vi.advanceTimersByTime(60_000)

  expect(ticks).toEqual([])
  expect(expire).not.toHaveBeenCalled()
})

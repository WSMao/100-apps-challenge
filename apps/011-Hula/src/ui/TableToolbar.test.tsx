// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stackWall, createGame, viewFor, type GameState } from '../engine'
import { discard, hand, JUNK, passAll, perform, WAITS_N } from '../engine/fixtures'
import { loadStats } from '../stats/stats'
import { Table } from './Table'

let sounds = 0
const node = (): unknown =>
  new Proxy(
    { start: () => sounds++, connect: (next: unknown) => next, stop: () => {} },
    { get: (target, key) => (key in target ? target[key as keyof typeof target] : param) },
  )
const param = { value: 0, setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} }
class FakeAudioContext {
  state = 'running'
  currentTime = 0
  sampleRate = 8000
  destination = {}
  resume = async () => {}
  createOscillator = node
  createGain = node
  createBiquadFilter = node
  createBufferSource = node
  createBuffer = (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) })
}

beforeEach(() => {
  sounds = 0
  localStorage.clear()
  vi.stubGlobal('AudioContext', FakeAudioContext)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

const setup = { dealer: 0, wall: stackWall({ dealer: 0, hands: [JUNK[0], WAITS_N, JUNK[2], JUNK[1]], draws: hand('N') }) } as const
const opening = createGame({ seed: 1, setup })
const table = (game: GameState, seat: 0 | 1 = 0) => <Table view={viewFor(game, seat)} act={vi.fn()} />

describe('牌桌音效', () => {
  it('開局安靜，有人打牌才出聲', () => {
    const { rerender } = render(table(opening))
    expect(sounds).toBe(0)

    rerender(table(passAll(discard(opening, 'm9'))))
    expect(sounds).toBeGreaterThan(0)
  })

  it('關掉音效後不出聲，下次打開仍是靜音', async () => {
    const { rerender } = render(table(opening))
    await userEvent.click(screen.getByRole('button', { name: '音效', pressed: true }))
    rerender(table(passAll(discard(opening, 'm9'))))
    expect(sounds).toBe(0)
    cleanup()

    render(table(opening))
    expect(screen.getByRole('button', { name: '音效', pressed: false })).toBeTruthy()
  })
})

describe('牌桌記戰績', () => {
  it('一局結束記一筆', () => {
    const over = perform(discard(opening, 'N'), 1, 'hu')
    const { rerender } = render(table(opening, 1))
    rerender(table(over, 1))
    rerender(table(over, 1))

    expect(loadStats()).toMatchObject({ hands: 1, wins: 1 })
  })
})

describe('離開牌局', () => {
  const leave = () => userEvent.click(screen.getByRole('button', { name: '回首頁' }))

  it('先確認；繼續打就留在牌桌', async () => {
    window.location.hash = '#/play'
    render(table(opening))

    await leave()
    expect(screen.getByRole('alertdialog', { name: '離開牌局？' })).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: '繼續打' }))

    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(window.location.hash).toBe('#/play')
  })

  it('確定離開才回首頁', async () => {
    window.location.hash = '#/play'
    render(table(opening))

    await leave()
    await userEvent.click(screen.getByRole('button', { name: '離開' }))

    expect(window.location.hash).toBe('#/')
  })
})

// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from '../App'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  window.history.replaceState(null, '', '/')
})

/** 開一局練習並讓電腦打到輪到玩家。 */
async function openPractice(query = '') {
  vi.useFakeTimers()
  window.history.replaceState(null, '', `/?seed=72&delay=10${query}#/practice`)
  render(<App />)
  await act(() => vi.advanceTimersByTimeAsync(5000))
}

it('首頁可進練習模式', async () => {
  render(<App />)
  fireEvent.click(screen.getByRole('link', { name: /練習模式/ }))
  expect(await screen.findByRole('button', { name: '提示' })).toBeTruthy()
})

it('練習模式沒有思考時間限制：放著不動，牌局停在原地', async () => {
  await openPractice()
  // 輪到玩家。
  const hand = within(screen.getByRole('group', { name: '你的手牌' }))
  expect(hand.getAllByRole('button').some((tile) => !(tile as HTMLButtonElement).disabled)).toBe(true)
  const snapshot = () => document.body.innerHTML
  const before = snapshot()

  await act(() => vi.advanceTimersByTimeAsync(60 * 60 * 1000))

  expect(snapshot()).toBe(before)
})

it('按提示列出每種打法的向聽、進張、剩餘張數、機率與台型，並標示推估值', async () => {
  await openPractice()
  expect(screen.queryByRole('complementary', { name: '提示' })).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: '提示' }))

  const panel = within(screen.getByRole('complementary', { name: '提示' }))
  expect(panel.getByText('推估值')).toBeTruthy()
  const options = panel.getAllByRole('listitem', { name: /^打 / })
  const hand = within(screen.getByRole('group', { name: '你的手牌' })).getAllByRole('button')
  expect(options).toHaveLength(new Set(hand.map((tile) => tile.getAttribute('aria-label'))).size)
  const first = within(options[0]!)
  expect(first.getByText(/聽牌/)).toBeTruthy()
  expect(first.getByText(/進張 \d+ 張・\d+(\.\d)?%/)).toBeTruthy()
  expect(first.getByRole('list', { name: '進張' })).toBeTruthy()
  expect(first.getByRole('list', { name: '可能台型' }).textContent).toMatch(/台/)

  fireEvent.click(panel.getByRole('button', { name: '關閉提示' }))
  expect(screen.queryByRole('complementary', { name: '提示' })).toBeNull()
})

it('沿用牌局設定：只算正花時，提示的台型照著算', async () => {
  await openPractice('&flowers=own&think=15')

  fireEvent.click(screen.getByRole('button', { name: '提示' }))

  const panel = screen.getByRole('complementary', { name: '提示' })
  expect(panel.textContent).toContain('正花')
  expect(panel.textContent).not.toContain('花牌')
  expect(screen.queryByRole('timer')).toBeNull()
})

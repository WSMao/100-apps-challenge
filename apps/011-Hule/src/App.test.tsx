// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { App } from './App'

afterEach(() => {
  cleanup()
  window.history.replaceState(null, '', '/')
})

it('首頁列出功能選單，點「單機對戰」進牌桌', async () => {
  render(<App />)
  fireEvent.click(screen.getByRole('link', { name: /單機對戰/ }))
  fireEvent.click(await screen.findByRole('button', { name: '開始對戰' }))
  expect(await screen.findByText(/剩 \d+ 張/)).toBeTruthy()
})

it('網址帶 seed 時直接進牌桌', () => {
  window.history.replaceState(null, '', '/?seed=1')
  render(<App />)
  expect(screen.queryByRole('link', { name: /單機對戰/ })).toBeNull()
  expect(screen.getByText(/剩 \d+ 張/)).toBeTruthy()
})

it('帶 seed 的網址按回首頁，要真的回到首頁', () => {
  window.history.replaceState(null, '', '/?seed=1#/')
  render(<App />)
  expect(screen.getByRole('link', { name: /單機對戰/ })).toBeTruthy()
})

// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { App } from '../App'

beforeEach(() => localStorage.clear())
afterEach(() => {
  cleanup()
  window.history.replaceState(null, '', '/')
})

const open = () => {
  window.history.replaceState(null, '', '/#/stats')
  render(<App />)
}
const shown = () => screen.getAllByRole('definition').map((value) => value.textContent)

describe('戰績畫面', () => {
  it('列出局數、胡牌、放槍、最大台數', () => {
    localStorage.setItem('hule.stats', JSON.stringify({ hands: 12, wins: 3, dealIns: 2, maxTai: 8 }))
    open()

    expect(screen.getAllByRole('term').map((term) => term.textContent)).toEqual(['局數', '胡牌', '放槍', '最大台數'])
    expect(shown()).toEqual(['12', '3', '2', '8 台'])
    expect(screen.getByRole('link', { name: '回首頁' })).toBeTruthy()
  })

  it('還沒打過時說明怎麼累積', () => {
    open()

    expect(shown()).toEqual(['0', '0', '0', '0 台'])
    expect(screen.getByText('打完第一局就會開始記錄。')).toBeTruthy()
  })
})

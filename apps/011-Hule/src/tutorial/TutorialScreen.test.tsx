// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { App } from '../App'
import { SOLUTIONS, type Move } from './solutions'

afterEach(() => {
  cleanup()
  localStorage.clear()
  window.history.replaceState(null, '', '/')
})

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))

async function open() {
  render(<App />)
  fireEvent.click(screen.getByRole('link', { name: /闖關教學/ }))
  return screen.findByRole('list', { name: '關卡' })
}

it('首頁進闖關教學，依序列出六關', async () => {
  const list = await open()
  const names = within(list).getAllByRole('button').map((button) => button.querySelector('strong')!.textContent)
  expect(names).toEqual(['認牌', '摸打', '吃碰槓', '胡牌', '聽牌', '台數'])
})

it('認牌選錯會說明原因，再試一次選對就能往下', async () => {
  await open()
  click(/認牌/)
  expect(screen.getByRole('heading', { name: /認牌/ })).toBeTruthy()

  click('五條')
  expect(screen.getByRole('alert').textContent).toContain('條子')
  expect(screen.queryByRole('button', { name: '下一步' })).toBeNull()

  click('再試一次')
  expect(screen.queryByRole('alert')).toBeNull()
  click('五筒')
  expect(screen.getByRole('status').textContent).toContain('答對了')
  click('下一步')
  expect(screen.getByText(/第 2 步/)).toBeTruthy()
})

function solve(move: Move) {
  if ('answer' in move) return click(move.answer)
  if ('discard' in move) {
    if (move.declare) click('聽牌')
    return play(move.discard)
  }
  click(move.call)
  if (move.option) click(move.option)
}

function passLevel(title: string) {
  const moves = SOLUTIONS[title]!
  moves.forEach((move, i) => {
    solve(move)
    expect(screen.queryByRole('alert')?.textContent).toBeUndefined()
    click(i === moves.length - 1 ? '完成本關' : '下一步')
  })
}

it('過關後記在本機，重開仍顯示已過關，也能重玩', async () => {
  await open()
  click(/認牌/)
  passLevel('認牌')
  expect(screen.getByRole('heading', { name: '過關！' })).toBeTruthy()
  click('回關卡列表')
  expect(screen.getByRole('button', { name: /認牌.*已過關/ })).toBeTruthy()

  cleanup()
  window.history.replaceState(null, '', '/')
  await open()
  expect(screen.getByRole('button', { name: /認牌.*已過關/ })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /摸打.*已過關/ })).toBeNull()
  click(/認牌/)
  expect(screen.getByText(/第 1 步/)).toBeTruthy()
})

it('可以跳關，跳過的不算過關；本機紀錄壞掉也能開', async () => {
  localStorage.setItem('hule.tutorial', '不是 JSON')
  await open()
  click(/認牌/)
  click('跳過這關')
  expect(screen.getByRole('heading', { name: /第 2 關 · 摸打/ })).toBeTruthy()
  click('回關卡列表')
  expect(screen.queryByRole('button', { name: /已過關/ })).toBeNull()
})

const hand = () => screen.getByRole('group', { name: '你的手牌' })
const tapTile = (name: string) => fireEvent.click(within(hand()).getAllByRole('button', { name })[0]!)
/** 手牌點兩下打出。 */
const play = (name: string) => {
  tapTile(name)
  tapTile(name)
}

it('摸打關：打錯牌說明原因、牌留在手上，再試一次打對就過', async () => {
  await open()
  click(/摸打/)
  const count = within(hand()).getAllByRole('button').length
  expect(count).toBe(17)

  play('一萬')
  expect(screen.getByRole('alert').textContent).toContain('一萬')
  expect(within(hand()).getAllByRole('button')).toHaveLength(17)

  click('再試一次')
  play('北風')
  expect(screen.getByRole('status').textContent).toContain('答對了')
  expect(within(screen.getByRole('list', { name: '你的牌河' })).getAllByRole('listitem')).toHaveLength(1)
})

it.each(Object.keys(SOLUTIONS))('「%s」可以從頭玩到過關', async (title) => {
  await open()
  click(new RegExp(`^${title}`))
  passLevel(title)
  expect(screen.getByRole('heading', { name: '過關！' })).toBeTruthy()
})

it('關卡裡也能回首頁（先確認）', async () => {
  await open()
  click(/認牌/)

  click('回首頁')
  click('離開')

  expect(await screen.findByRole('link', { name: /闖關教學/ })).toBeTruthy()
})

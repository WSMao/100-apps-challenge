// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { App } from '../App'
import { TILE_KINDS, type Tile } from '../engine'
import { generatePuzzle } from '../guess/puzzle'
import { tileName } from '../labels/tileName'

beforeEach(() => window.history.replaceState(null, '', '/?seed=2#/guess'))
afterEach(() => {
  cleanup()
  window.history.replaceState(null, '', '/')
})

/** seed=2 的初級題目（聽一萬、九萬）；答案另由引擎測試保證完整。 */
const puzzle = generatePuzzle('easy', 2)
const others = TILE_KINDS.filter((kind) => !puzzle.waits.includes(kind))

const choice = (tile: Tile) =>
  within(screen.getByRole('group', { name: '你認為聽哪些牌' })).getByRole('button', { name: tileName(tile) })
const mark = (...tiles: Tile[]) => tiles.forEach((tile) => fireEvent.click(choice(tile)))
const pressed = (tile: Tile) => choice(tile).getAttribute('aria-pressed')
const solved = () => screen.queryByText(/過關/) !== null

it('顯示 16 張手牌與 34 種可選的牌', () => {
  render(<App />)
  const hand = within(screen.getByRole('list', { name: '題目手牌' })).getAllByRole('listitem')
  expect(hand.map((item) => item.getAttribute('aria-label'))).toEqual(puzzle.tiles.map(tileName))
  expect(within(screen.getByRole('group', { name: '你認為聽哪些牌' })).getAllByRole('button')).toHaveLength(34)
})

it('點一下標記、再點一下取消', () => {
  render(<App />)
  expect(pressed(others[0]!)).toBe('false')
  mark(others[0]!)
  expect(pressed(others[0]!)).toBe('true')
  mark(others[0]!)
  expect(pressed(others[0]!)).toBe('false')
})

it('標記與答案完全一致時自動過關', () => {
  render(<App />)
  mark(...puzzle.waits)
  expect(solved()).toBe(true)
})

it('多選不過關，取消多選的那張後才過', () => {
  render(<App />)
  mark(others[0]!, ...puzzle.waits)
  expect(solved()).toBe(false)
  mark(others[0]!)
  expect(solved()).toBe(true)
})

it('少選不過關', () => {
  render(<App />)
  mark(...puzzle.waits.slice(1))
  expect(solved()).toBe(false)
})

const giveUp = () => fireEvent.click(screen.getByRole('button', { name: '放棄，看答案' }))
const hand = () =>
  within(screen.getByRole('list', { name: '題目手牌' }))
    .getAllByRole('listitem')
    .map((item) => item.getAttribute('aria-label'))

it('放棄前看不到任何答案與圖解', () => {
  render(<App />)
  mark(others[0]!)
  expect(screen.queryByRole('figure')).toBeNull()
  expect(screen.queryByText(/答案/, { selector: 'h2' })).toBeNull()
})

it('放棄後列出答案，每張聽牌一張組牌圖解：五組面子加一對將眼', () => {
  render(<App />)
  giveUp()

  expect(screen.getByRole('heading', { name: '答案：聽 一萬、九萬' })).toBeTruthy()
  const figures = screen.getAllByRole('figure')
  expect(figures.map((figure) => figure.getAttribute('aria-label'))).toEqual(['聽 一萬 的胡法', '聽 九萬 的胡法'])

  for (const [index, wait] of ['一萬', '九萬'].entries()) {
    const groups = within(figures[index]!).getAllByRole('group')
    expect(groups.filter((group) => /^(順子|刻子)/.test(group.getAttribute('aria-label')!))).toHaveLength(5)
    expect(groups.filter((group) => group.getAttribute('aria-label')!.startsWith('將眼'))).toHaveLength(1)

    const shown = within(figures[index]!).getAllByRole('img')
    const names = shown.map((img) => img.getAttribute('aria-label')!.replace('（胡的牌）', ''))
    expect(names.sort()).toEqual([...hand(), wait].sort())
    const winning = shown.filter((img) => img.getAttribute('aria-label')!.endsWith('（胡的牌）'))
    expect(winning.map((img) => img.getAttribute('aria-label'))).toEqual([`${wait}（胡的牌）`])
  }
})

it('放棄後不能再靠標記過關', () => {
  render(<App />)
  giveUp()
  mark(...puzzle.waits)
  expect(solved()).toBe(false)
})

it('按「下一題」換新題目並清掉標記與圖解', () => {
  render(<App />)
  const first = hand()
  mark(others[0]!)
  giveUp()
  fireEvent.click(screen.getByRole('button', { name: '下一題' }))

  expect(hand()).toEqual(generatePuzzle('easy', puzzle.nextSeed).tiles.map(tileName))
  expect(hand()).not.toEqual(first)
  expect(screen.queryByRole('figure')).toBeNull()
  expect(pressed(others[0]!)).toBe('false')
})

it('切換難度出該難度的新題目', () => {
  render(<App />)
  mark(others[0]!)
  fireEvent.click(screen.getByRole('button', { name: /高級/ }))

  expect(screen.getByRole('button', { name: /高級/ }).getAttribute('aria-pressed')).toBe('true')
  expect(hand()).toEqual(generatePuzzle('hard', 2).tiles.map(tileName))
  expect(pressed(others[0]!)).toBe('false')
})

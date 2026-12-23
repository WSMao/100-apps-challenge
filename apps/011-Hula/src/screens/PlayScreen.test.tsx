// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stackWall, viewFor, applyAction, createGame, type GameState } from '../engine'
import { discard, hand, JUNK, perform, WAITS_N } from '../engine/fixtures'
import { loadSettings } from '../session/settings'
import { Table } from '../ui/Table'
import { PlayScreen } from './PlayScreen'

beforeEach(() => localStorage.clear())
afterEach(() => {
  cleanup()
  window.history.replaceState(null, '', '/')
})

const field = (name: string) => screen.getByRole(name === '一炮多響' ? 'checkbox' : 'spinbutton', { name }) as HTMLInputElement
const select = (name: string) => screen.getByRole('combobox', { name }) as HTMLSelectElement
const start = () => userEvent.click(screen.getByRole('button', { name: '開始對戰' }))

describe('開局設定', () => {
  it('先顯示預設值，開始後才發牌', async () => {
    render(<PlayScreen />)

    expect([field('底').value, field('每台').value, select('圈數').value, select('思考時間').value]).toEqual([
      '100',
      '20',
      '4',
      '15',
    ])
    expect(field('一炮多響').checked).toBe(true)
    expect(select('花牌與風牌').value).toBe('all')
    expect(screen.queryByRole('group', { name: '你的手牌' })).toBeNull()

    await start()
    expect(screen.getByRole('group', { name: '你的手牌' })).toBeTruthy()
  })

  it('改過的設定下次打開還在', async () => {
    render(<PlayScreen />)
    fireEvent.change(field('底'), { target: { value: '50' } })
    await userEvent.selectOptions(select('圈數'), '1')
    await userEvent.selectOptions(select('思考時間'), '0')
    await userEvent.click(field('一炮多響'))
    await userEvent.selectOptions(select('花牌與風牌'), 'own')
    await start()
    cleanup()

    render(<PlayScreen />)

    expect([field('底').value, select('圈數').value, select('思考時間').value, select('花牌與風牌').value]).toEqual([
      '50',
      '1',
      '0',
      'own',
    ])
    expect(field('一炮多響').checked).toBe(false)
  })

  it('網址蓋過的值只用在這一局，不存進設定；自己改的照存', async () => {
    window.history.replaceState(null, '', '/?base=999&multiWin=0&think=0')
    render(<PlayScreen />)
    expect(field('底').value).toBe('999')
    await userEvent.selectOptions(select('思考時間'), '30')
    await start()

    expect(loadSettings()).toMatchObject({ base: 100, multiWin: true, thinkSeconds: 30 })
  })

  it('網址帶 seed 時直接開打', () => {
    window.history.replaceState(null, '', '/?seed=1')
    render(<PlayScreen />)

    expect(screen.getByRole('group', { name: '你的手牌' })).toBeTruthy()
  })
})

describe('一將結束', () => {
  /** 打 1 圈的最後一局：上家做莊並下莊，由你胡。 */
  function lastHand(): GameState {
    const hands = [WAITS_N, JUNK[0], JUNK[1], JUNK[2]]
    const setup = { dealer: 3, firstDealer: 0, wall: stackWall({ dealer: 3, hands, draws: hand('N') }) } as const
    return perform(discard(createGame({ seed: 1, rules: { rounds: 1 }, setup }), 'N'), 0, 'hu')
  }

  it('看最後名次與總分，再打一將', async () => {
    const restart = vi.fn()
    render(<Table view={viewFor(lastHand(), 0)} act={vi.fn()} onRestart={restart} />)
    expect(screen.queryByRole('button', { name: /^下一局/ })).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: '看最後名次' }))
    const dialog = within(screen.getByRole('dialog', { name: '一將結束' }))
    const rows = dialog.getAllByRole('row').slice(1)
    // 門清、獨聽、東、中各 1 台，放槍的是莊家再加 1 台：底 100 + 5 台 × 20。
    expect(rows.map((row) => row.textContent)).toEqual(['1你+200', '2下家0', '2對家0', '4上家-200'])

    await userEvent.click(dialog.getByRole('button', { name: '再打一將' }))
    expect(restart).toHaveBeenCalledOnce()
  })

  it('牌桌顯示剩下的思考秒數', () => {
    const game = createGame({ seed: 1 })
    render(<Table view={viewFor(applyAction(game, viewFor(game, game.turn).legalActions.find((a) => a.type === 'discard')!), 0)} act={vi.fn()} secondsLeft={7} />)

    expect(screen.getByRole('timer', { name: '剩下思考時間' }).textContent).toBe('7 秒')
  })
})

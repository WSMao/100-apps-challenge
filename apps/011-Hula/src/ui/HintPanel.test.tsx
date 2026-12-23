// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { viewFor } from '../engine'
import { fixedGame, JUNK, WAITS_N } from '../engine/fixtures'
import { HintPanel } from './HintPanel'

afterEach(cleanup)

/** 下家宣告聽牌並打過 m1。 */
function view() {
  const base = viewFor(fixedGame({ hands: [WAITS_N, ...JUNK], draws: ['F'] }), 0)
  const players = base.players.map((player) => ({ ...player }))
  players[1]!.ready = true
  players[1]!.river = ['m1']
  return { ...base, players, discardLog: [{ seat: 1 as const, tile: 'm1' as const, drew: true, declared: true }] }
}

async function open() {
  render(<HintPanel view={view()} />)
  await userEvent.click(screen.getByRole('button', { name: '提示' }))
}

describe('提示面板：放槍風險與綜合建議', () => {
  it('列出綜合建議與取捨原因，標示推估值', async () => {
    await open()

    const advice = screen.getByRole('region', { name: '綜合建議' })
    expect(screen.getByText('推估值')).toBeTruthy()
    expect(advice.textContent).toContain('下家已宣告聽牌')
    expect(advice.textContent).toContain('建議打')
  })

  it('每種打法列出對各家的放槍風險，現物標安全並說明理由', async () => {
    await open()

    const option = screen.getByRole('listitem', { name: '打 一萬' })
    const risks = within(option).getByRole('group', { name: '放槍風險' })
    expect(within(risks).getByText('下家 安全')).toBeTruthy()
    await userEvent.click(within(risks).getByText('理由'))
    expect(await within(risks).findByText(/現物/)).toBeTruthy()
    // 二萬沒有人打過：不保證安全。
    const other = within(screen.getByRole('listitem', { name: '打 二萬' })).getByRole('group', { name: '放槍風險' })
    expect(within(other).getByText('對家 低')).toBeTruthy()
  })
})

// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyAction, createGame, stackWall, viewFor, type GameState, type Seat, type Tile } from '../engine'
import { discard, fixedGame, JUNK, passAll, respond, WAITS_N } from '../engine/fixtures'
import { Table } from './Table'

afterEach(cleanup)

const hand = (codes: string) => codes.split(' ') as Tile[]

function game(dealer: 0 | 1 = 0) {
  return createGame({
    seed: 1,
    setup: {
      dealer,
      wall: stackWall({
        dealer,
        hands: [
          hand('m1 m2 m3 m4 m5 m6 p2 p3 p4 s6 s7 s8 E E Z Z'),
          hand('p1 p1 p1 p1 p5 p5 p5 p5 p9 p9 p9 p9 s1 s1 s1 s1'),
          hand('s2 s2 s2 s2 s3 s3 s3 s3 s4 s4 s4 s4 W W W W'),
          hand('m7 m7 m7 m7 m8 m8 m8 m8 m9 m9 m9 m9 S S S S'),
        ],
        draws: ['N', 'F'],
      }),
    },
  })
}

const myHand = () => within(screen.getByRole('group', { name: '你的手牌' }))

describe('牌桌', () => {
  it('第一次點選取手牌，再點同一張才打出', async () => {
    const act = vi.fn()
    render(<Table view={viewFor(game(), 0)} act={act} />)
    const north = myHand().getByRole('button', { name: '北風' })

    await userEvent.click(north)
    expect(north.getAttribute('aria-pressed')).toBe('true')
    expect(act).not.toHaveBeenCalled()

    await userEvent.click(north)
    expect(act).toHaveBeenCalledExactlyOnceWith({ type: 'discard', seat: 0, tile: 'N' })
  })

  it('改點另一張只換選取，不會打出', async () => {
    const act = vi.fn()
    render(<Table view={viewFor(game(), 0)} act={act} />)
    const north = myHand().getByRole('button', { name: '北風' })
    const one = myHand().getByRole('button', { name: '一萬' })

    await userEvent.click(north)
    await userEvent.click(one)

    expect(north.getAttribute('aria-pressed')).toBe('false')
    expect(one.getAttribute('aria-pressed')).toBe('true')
    expect(act).not.toHaveBeenCalled()
  })

  it('沒輪到自己時手牌不能打', () => {
    render(<Table view={viewFor(game(1), 0)} act={vi.fn()} />)

    for (const button of myHand().getAllByRole('button')) {
      expect((button as HTMLButtonElement).disabled).toBe(true)
    }
  })

  it('顯示圈風、莊家、剩餘張數與牌河', () => {
    const after = applyAction(game(), { type: 'discard', seat: 0, tile: 'N' })
    render(<Table view={viewFor(after, 0)} act={vi.fn()} />)

    expect(screen.getByText('東風圈')).toBeTruthy()
    expect(screen.getByText('剩 78 張')).toBeTruthy()
    expect(within(screen.getByRole('region', { name: '你' })).getByText('莊')).toBeTruthy()
    const river = within(screen.getByRole('list', { name: '你的牌河' }))
    expect(river.getByRole('listitem', { name: '北風（最後打出）' })).toBeTruthy()
  })

  it('流局時顯示原因，按下一局由莊家連莊', async () => {
    let state = game()
    for (let i = 0; i < 200 && !viewFor(state, 0).result; i++) {
      const seat = viewFor(state, 0).turn
      state = passAll(applyAction(state, { type: 'discard', seat, tile: viewFor(state, seat).hand[0]! }))
    }
    const act = vi.fn()
    render(<Table view={viewFor(state, 0)} act={act} />)
    const dialog = within(screen.getByRole('dialog', { name: '流局' }))

    expect(dialog.getByText(/牌牆剩 16 張/)).toBeTruthy()
    await userEvent.click(dialog.getByRole('button', { name: '下一局（莊家連莊）' }))
    expect(act).toHaveBeenCalledExactlyOnceWith({ type: 'next-hand' })
  })
})

describe('胡牌與聽牌', () => {
  const show = (state: GameState, seat: Seat = 0) => {
    const act = vi.fn()
    render(<Table view={viewFor(state, seat)} act={act} />)
    return act
  }
  const button = (name: string) => screen.getByRole('button', { name })
  const selfDraw = () => fixedGame({ hands: [WAITS_N, ...JUNK], draws: ['N'] })
  const claiming = () =>
    discard(fixedGame({ hands: [JUNK[0], WAITS_N, JUNK[1], JUNK[2]], draws: ['N'] }), 'N')

  it('能胡時出現胡與過', async () => {
    const act = show(selfDraw())

    await userEvent.click(button('胡'))
    expect(act).toHaveBeenLastCalledWith({ type: 'hu', seat: 0, tile: 'N' })
    await userEvent.click(button('過'))
    expect(act).toHaveBeenLastCalledWith({ type: 'pass', seat: 0, tile: 'N' })
  })

  it('不能胡時沒有胡與過', () => {
    show(game())

    expect(screen.queryByRole('button', { name: '胡' })).toBeNull()
    expect(screen.queryByRole('button', { name: '過' })).toBeNull()
  })

  it('過水時有提示', () => {
    show(respond(claiming(), 1, 'pass'), 1)
    expect(screen.queryByText(/過水中/)).toBeNull()
    cleanup()

    show(respond(selfDraw(), 0, 'pass'))
    expect(screen.getByText(/過水中/)).toBeTruthy()
  })

  it('按聽牌後只能選打掉會聽的牌，點兩下宣告', async () => {
    const act = show(fixedGame({ hands: [WAITS_N, ...JUNK], draws: ['m9'] }))

    await userEvent.click(button('聽牌'))
    expect((myHand().getByRole('button', { name: '一萬' }) as HTMLButtonElement).disabled).toBe(true)
    const nine = myHand().getByRole('button', { name: '九萬' })
    await userEvent.click(nine)
    await userEvent.click(nine)

    expect(act).toHaveBeenCalledExactlyOnceWith({ type: 'declare-ready', seat: 0, tile: 'm9' })
  })

  it('可以取消宣告聽牌，恢復一般打牌', async () => {
    const act = show(fixedGame({ hands: [WAITS_N, ...JUNK], draws: ['m9'] }))

    await userEvent.click(button('聽牌'))
    await userEvent.click(button('取消聽牌'))
    const one = myHand().getByRole('button', { name: '一萬' })
    await userEvent.click(one)
    await userEvent.click(one)

    expect(act).toHaveBeenCalledExactlyOnceWith({ type: 'discard', seat: 0, tile: 'm1' })
  })

  it('各家的花牌與聽牌狀態看得到', () => {
    const flowered = createGame({
      seed: 1,
      setup: {
        dealer: 0,
        wall: stackWall({ dealer: 0, hands: [WAITS_N, ...JUNK], draws: ['h1', 'p7'], replacements: ['m9'] }),
      },
    })
    show(applyAction(flowered, { type: 'declare-ready', seat: 0, tile: 'm9' }), 1)

    const dealer = within(screen.getByRole('region', { name: '上家' }))
    expect(dealer.getByRole('img', { name: '上家的花牌：春' })).toBeTruthy()
    expect(dealer.getByText('聽')).toBeTruthy()
  })

  it('胡牌後列出胡牌者、放槍者與胡牌手牌', async () => {
    const act = show(respond(claiming(), 1, 'hu'))
    const dialog = within(screen.getByRole('dialog', { name: '胡牌' }))

    expect(dialog.getByText('下家胡牌（你放槍）')).toBeTruthy()
    const tiles = within(dialog.getByRole('list', { name: '下家的胡牌手牌' })).getAllByRole('listitem')
    expect(tiles).toHaveLength(17)
    await userEvent.click(dialog.getByRole('button', { name: '下一局' }))
    expect(act).toHaveBeenCalledExactlyOnceWith({ type: 'next-hand' })
  })

  it('自摸時標示自摸，莊家連莊', () => {
    show(respond(selfDraw(), 0, 'hu'))
    const dialog = within(screen.getByRole('dialog', { name: '胡牌' }))

    expect(dialog.getByText('你自摸')).toBeTruthy()
    expect(dialog.getByRole('button', { name: '下一局（莊家連莊）' })).toBeTruthy()
  })
})

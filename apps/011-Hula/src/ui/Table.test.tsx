// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyAction, createGame, stackWall, viewFor, type GameState, type Seat, type Tile } from '../engine'
import { discard, fixedGame, JUNK, passAll, perform, respond, WAITS_N } from '../engine/fixtures'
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

describe('吃碰槓', () => {
  const show = (state: GameState, seat: Seat) => {
    const act = vi.fn()
    render(<Table view={viewFor(state, seat)} act={act} />)
    return act
  }
  const button = (name: string) => screen.getByRole('button', { name })
  const PLAIN = [
    hand('m2 m8 p2 p5 p8 s2 s5 s8 E S W N Z F P m9'),
    hand('m1 m7 p1 p4 p7 s1 s4 s7 E S W N Z F P m9'),
    hand('m1 m8 p2 p5 p8 s2 s5 s8 E S W N Z F P m3'),
  ]
  const table = (seat1: string, draws: string[], replacements: Tile[] = []) =>
    createGame({
      seed: 1,
      setup: {
        dealer: 0,
        wall: stackWall({
          dealer: 0,
          hands: [PLAIN[0]!, hand(seat1), PLAIN[1]!, PLAIN[2]!],
          draws: draws as Tile[],
          replacements,
        }),
      },
    })
  /** 座位 0 打出 m5，座位 1（下家）可以叫。 */
  const offered = (seat1: string) => discard(table(seat1, ['m5']), 'm5')
  const TRIPLE = 'm5 m5 m5 p3 p6 p9 s3 s6 s9 E S W N Z F P'
  const SHAPES = 'm3 m4 m6 m7 p1 p4 p7 s1 s4 s7 E S W N Z F'

  it('能叫牌時出現碰、槓與過', async () => {
    const act = show(offered(TRIPLE), 1)

    await userEvent.click(button('碰'))
    expect(act).toHaveBeenLastCalledWith({ type: 'pung', seat: 1, tile: 'm5' })
    await userEvent.click(button('槓'))
    expect(act).toHaveBeenLastCalledWith({ type: 'kong', seat: 1, tile: 'm5' })
    expect(button('過')).toBeTruthy()
  })

  it('吃有多種組法時列出來讓玩家選', async () => {
    const act = show(offered(SHAPES), 1)

    await userEvent.click(button('吃'))
    expect(act).not.toHaveBeenCalled()
    expect(button('吃 三萬四萬五萬')).toBeTruthy()
    expect(button('吃 五萬六萬七萬')).toBeTruthy()
    await userEvent.click(button('吃 四萬五萬六萬'))

    expect(act).toHaveBeenCalledExactlyOnceWith({ type: 'chow', seat: 1, tile: 'm5', using: ['m4', 'm6'] })
  })

  it('吃只有一種組法時按吃就成立', async () => {
    const act = show(offered('m3 m4 p3 p6 p9 p1 p4 p7 s1 s4 s7 E S W N Z'), 1)

    await userEvent.click(button('吃'))

    expect(act).toHaveBeenCalledExactlyOnceWith({ type: 'chow', seat: 1, tile: 'm5', using: ['m3', 'm4'] })
  })

  it('四家都看得到副露與來源，叫來的牌離開牌河', () => {
    const after = perform(offered(SHAPES), 1, 'chow', 'm4 m6')
    show(after, 2)

    const melds = within(screen.getByRole('list', { name: '上家的副露' }))
    expect(melds.getByRole('listitem', { name: '吃：四萬、五萬、六萬（叫對家的五萬）' })).toBeTruthy()
    expect(within(screen.getByRole('list', { name: '對家的牌河' })).queryAllByRole('listitem')).toHaveLength(0)
  })

  it('別家的暗槓只顯示蓋著的牌，自己的看得到', () => {
    const game = createGame({
      seed: 1,
      setup: {
        dealer: 0,
        wall: stackWall({
          dealer: 0,
          hands: [hand(TRIPLE), ...PLAIN.map((tiles) => tiles)],
          draws: ['m5'],
        }),
      },
    })
    const konged = perform(game, 0, 'kong')

    show(konged, 1)
    expect(screen.getByRole('listitem', { name: '暗槓（未亮牌）' })).toBeTruthy()
    cleanup()
    show(konged, 0)
    expect(screen.getByRole('listitem', { name: '暗槓：五萬、五萬、五萬、五萬' })).toBeTruthy()
  })

  it('輪到自己能暗槓時出現槓與過', async () => {
    const act = show(
      createGame({
        seed: 1,
        setup: { dealer: 0, wall: stackWall({ dealer: 0, hands: [hand(TRIPLE), ...PLAIN], draws: ['m5'] }) },
      }),
      0,
    )

    await userEvent.click(button('槓'))
    expect(act).toHaveBeenLastCalledWith({ type: 'kong', seat: 0, tile: 'm5' })
    await userEvent.click(button('過'))
    expect(act).toHaveBeenLastCalledWith({ type: 'pass', seat: 0, tile: 'm5' })
  })

  it('能槓的牌不只一種時讓玩家選', async () => {
    const two = 'm5 m5 m5 p3 p3 p3 p3 s6 s9 E S W N Z F P'
    const act = show(
      createGame({
        seed: 1,
        setup: { dealer: 0, wall: stackWall({ dealer: 0, hands: [hand(two), ...PLAIN], draws: ['m5'] }) },
      }),
      0,
    )

    await userEvent.click(button('槓'))
    await userEvent.click(button('槓 三筒'))

    expect(act).toHaveBeenCalledExactlyOnceWith({ type: 'kong', seat: 0, tile: 'p3' })
  })

  /** 座位 1 碰 m5、之後摸到第四張並加槓，座位 2 嵌張聽 m5。 */
  const adding = () => {
    const pair = 'm5 m5 p3 p6 p9 s3 s6 s9 E S W N Z F P m1'
    const waiting = hand('m4 m6 p3 p3 p3 s3 s3 s3 s6 s6 s6 p6 p6 p6 p9 p9')
    let state = createGame({
      seed: 1,
      setup: {
        dealer: 0,
        wall: stackWall({
          dealer: 0,
          hands: [PLAIN[0]!, hand(pair), waiting, PLAIN[2]!],
          draws: ['m5', 'p7', 'p7', 'p7', 'm5'],
        }),
      },
    })
    state = perform(perform(discard(state, 'm5'), 2, 'pass'), 1, 'pung')
    state = passAll(discard(state, 'm1'))
    for (const tile of hand('p7 p7 p7')) state = passAll(discard(state, tile))
    return perform(state, 1, 'kong')
  }

  it('加槓時提示誰在加槓哪張，能搶的人有胡與過', () => {
    show(adding(), 2)

    expect(screen.getByRole('status').textContent).toContain('上家加槓')
    expect(screen.getByRole('img', { name: '加槓的牌：五萬' })).toBeTruthy()
    expect(button('胡')).toBeTruthy()
    expect(button('過')).toBeTruthy()
  })

  it('搶槓胡的結果寫明搶槓', () => {
    show(perform(adding(), 2, 'hu'), 0)
    const dialog = within(screen.getByRole('dialog', { name: '胡牌' }))

    expect(dialog.getByText('對家搶槓胡（下家加槓）')).toBeTruthy()
  })

  it('胡牌者的副露列在結果裡', () => {
    let state = createGame({
      seed: 1,
      setup: {
        dealer: 0,
        wall: stackWall({
          dealer: 0,
          hands: [hand('E E E m1 m2 m3 p1 p2 p3 s1 s2 s3 Z Z Z N'), ...PLAIN.map(noHonorClash)],
          draws: ['E'],
          replacements: ['N'],
        }),
      },
    })
    state = perform(perform(state, 0, 'kong'), 0, 'hu')
    show(state, 1)
    const dialog = within(screen.getByRole('dialog', { name: '胡牌' }))

    expect(dialog.getByRole('listitem', { name: '暗槓：東風、東風、東風、東風' })).toBeTruthy()
  })
})

function noHonorClash(tiles: Tile[]): Tile[] {
  const spare: Partial<Record<Tile, Tile>> = { E: 'p9', Z: 's9', N: 'm4' }
  return tiles.map((tile) => spare[tile] ?? tile)
}

describe('台數結算', () => {
  const items = (name: string) =>
    within(screen.getByRole('list', { name }))
      .getAllByRole('listitem')
      .map((item) => item.textContent)
  const scoreRows = () =>
    within(screen.getByRole('table', { name: '分數增減' }))
      .getAllByRole('row')
      .slice(1)
      .map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent))

  /** 下家聽北風（獨聽、中刻、東風），莊家（自己）第一張打北風放槍。 */
  const dealtIn = () => perform(discard(fixedGame({ hands: [JUNK[0], WAITS_N, JUNK[1], JUNK[2]], draws: ['N'] }), 'N'), 1, 'hu')

  it('列出每一項台數與合計，莊家台另外標明', () => {
    render(<Table view={viewFor(dealtIn(), 0)} act={vi.fn()} />)

    expect(items('下家的台數')).toEqual(['門清1 台', '三元牌（中）1 台', '風牌（東）1 台', '獨聽1 台'])
    expect(screen.getByText('牌型 4 台')).toBeTruthy()
    expect(screen.getByText('與莊家之間另加：莊家 1 台')).toBeTruthy()
  })

  it('列出四家這局增減與累計分數', () => {
    render(<Table view={viewFor(dealtIn(), 0)} act={vi.fn()} />)

    expect(scoreRows()).toEqual([
      ['-200', '-200'],
      ['+200', '200'],
      ['0', '0'],
      ['0', '0'],
    ])
  })

  it('牌桌上各家顯示累計分數', () => {
    render(<Table view={viewFor(applyAction(dealtIn(), { type: 'next-hand' }), 0)} act={vi.fn()} />)

    expect(within(screen.getByRole('region', { name: '你' })).getByLabelText('分數 -200')).toBeTruthy()
    expect(within(screen.getByRole('region', { name: '下家' })).getByLabelText('分數 200')).toBeTruthy()
  })

  it('八仙過海的結果寫明八仙過海，手牌不成牌型也不標胡的牌', () => {
    const flowered = hand('h1 h2 h3 h4 h5 h6 h7 m1 m4 m7 p1 p4 p7 s1 s4 s7')
    const wall = stackWall({
      dealer: 0,
      hands: [flowered, WAITS_N, JUNK[1], JUNK[2]],
      draws: ['h8'],
      replacements: hand('m2 m3 m3 m5 m6 m6 m8 E'),
    })
    render(<Table view={viewFor(createGame({ seed: 1, setup: { dealer: 0, wall } }), 0)} act={vi.fn()} />)

    expect(screen.getByText('你八仙過海')).toBeTruthy()
    expect(screen.queryByRole('listitem', { name: /（胡的牌）/ })).toBeNull()
  })
})

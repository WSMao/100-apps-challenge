import { expect, test, type Page } from '@playwright/test'
import { chooseAction } from '../src/ai'
import type { SeatView } from '../src/engine'
import { positionOf } from '../src/labels/seatLabels'
import { play, type Pick } from './play'

function collectErrors(page: Page) {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  return errors
}

test('用點兩下打牌，一路打到流局並由莊家連莊', async ({ page }, testInfo) => {
  const errors = collectErrors(page)
  await page.goto('/?seed=72&delay=0')

  const hand = page.getByRole('group', { name: '你的手牌' })
  const lastTile = hand.getByRole('button').last()
  const dialog = page.getByRole('dialog', { name: '流局' })

  const pass = page.getByRole('button', { name: '過', exact: true })
  /** 這個玩家從不叫牌：有人打出能叫的牌就按過。 */
  const myTurn = async () => {
    for (;;) {
      await expect(dialog.or(hand.locator('button:enabled').last()).or(pass).first()).toBeVisible()
      if ((await dialog.isVisible()) || (await hand.locator('button:enabled').count()) > 0) return
      await pass.click()
    }
  }

  // 第一下只選取。
  await myTurn()
  await expect(lastTile).toBeEnabled()
  const count = await hand.getByRole('button').count()
  await lastTile.click()
  await expect(lastTile).toHaveAttribute('aria-pressed', 'true')
  await expect(hand.getByRole('button')).toHaveCount(count)
  await lastTile.click()
  await expect(page.getByRole('list', { name: '你的牌河' }).getByRole('listitem')).toHaveCount(1)

  let shot = false
  for (let turn = 0; turn < 40; turn++) {
    await myTurn()
    if (await dialog.isVisible()) break
    await lastTile.click()
    await lastTile.click()
    if (turn === 9 && !shot) {
      shot = true
      await page.screenshot({ path: testInfo.outputPath('midgame.png') })
    }
  }

  await expect(dialog).toBeVisible()
  await expect(page.getByText('剩 16 張', { exact: true })).toBeVisible()
  // 所有東西都在畫面內，不需要捲動。
  const overflow = await page.evaluate(() => ({
    x: document.documentElement.scrollWidth - window.innerWidth,
    y: document.documentElement.scrollHeight - window.innerHeight,
  }))
  expect(overflow).toEqual({ x: 0, y: 0 })
  for (const tile of await page.locator('.tile').all()) await expect(tile).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: testInfo.outputPath('drawn.png') })

  await expect(page.getByRole('img', { name: /的花牌：/ }).first()).toBeVisible()
  await dialog.getByRole('button', { name: '下一局（莊家連莊）' }).click()
  await expect(page.getByText('連莊 1')).toBeVisible()
  await expect(dialog).toBeHidden()
  expect(errors).toEqual([])
})

/** 能胡就胡、能聽就宣告，否則照電腦的打法。 */
const toWin: Pick = (view) =>
  view.legalActions.find((a) => a.type === 'hu') ??
  view.legalActions.find((a) => a.type === 'declare-ready') ??
  chooseAction(view)

test('宣告聽牌後自動打牌，能胡時按胡，結果列出胡牌手牌', async ({ page }, testInfo) => {
  const errors = collectErrors(page)
  await page.goto('/?seed=11&delay=50')

  const view = await play(page, 11, toWin)

  expect(view.result).toMatchObject({ type: 'win' })
  const dialog = page.getByRole('dialog', { name: '胡牌' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('list', { name: '你的胡牌手牌' }).getByRole('listitem')).toHaveCount(
    view.result?.type === 'win' ? view.result.winners[0]!.hand.length : 0,
  )
  await expect(page.getByRole('region', { name: '你' }).getByText('聽', { exact: true })).toBeVisible()
  for (const tile of await page.locator('.tile').all()) await expect(tile).toBeInViewport({ ratio: 1 })
  await expectSettlement(page, view)
  await page.screenshot({ path: testInfo.outputPath('win.png') })

  await dialog.getByRole('button', { name: /^下一局/ }).click()
  await expect(dialog).toBeHidden()
  expect(errors).toEqual([])
})

/** 結果框的台數與四家增減要和引擎算的一致。 */
async function expectSettlement(page: Page, view: SeatView) {
  const { result } = view
  if (result?.type !== 'win') throw new Error('沒有胡牌')
  const dialog = page.getByRole('dialog', { name: '胡牌' })
  for (const winner of result.winners) {
    const label = positionOf(winner.seat, 0).label
    const items = dialog.getByRole('list', { name: `${label}的台數` }).getByRole('listitem')
    await expect(items).toHaveText(winner.score.items.map((item) => `${item.name}${item.tai} 台`))
  }
  const rows = dialog.getByRole('table', { name: '分數增減' }).locator('tbody tr')
  await expect(rows).toHaveCount(4)
  for (const [seat, delta] of result.deltas.entries()) {
    const signed = delta > 0 ? `+${delta}` : `${delta}`
    await expect(rows.nth(seat).getByRole('cell')).toHaveText([signed, `${delta}`])
  }
}

test('網址可調整底、每台與花牌算法，結果照著算', async ({ page }, testInfo) => {
  const errors = collectErrors(page)
  await page.goto('/?seed=11&delay=50&base=50&perTai=10&flowers=own')

  const view = await play(page, 11, toWin, undefined, { base: 50, perTai: 10, flowerRule: 'own' })

  await expectSettlement(page, view)
  await expectAllInViewport(page)
  await expect(page.getByRole('button', { name: /^下一局/ })).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: testInfo.outputPath('custom-rules.png') })
  await page.getByRole('button', { name: /^下一局/ }).click()
  // 分數帶到下一局。
  const { result } = view
  const mine = result?.type === 'win' ? result.deltas[0]! : NaN
  await expect(page.getByRole('region', { name: '你' }).getByRole('img', { name: `分數 ${mine}` })).toBeVisible()
  expect(errors).toEqual([])
})

test('能胡時出現胡與過，按過後提示過水', async ({ page }, testInfo) => {
  const errors = collectErrors(page)
  await page.goto('/?seed=19&delay=300')

  // 打到輪到玩家決定胡或過為止。
  await play(page, 19, (view) => (view.legalActions.some((a) => a.type === 'hu') ? null : chooseAction(view)))
  await expect(page.getByRole('button', { name: '胡', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '過', exact: true })).toBeVisible()
  await expect(page.locator('.river-tile.last')).toHaveCount(1)
  await page.screenshot({ path: testInfo.outputPath('claim.png') })

  await page.getByRole('button', { name: '過', exact: true }).click()
  await expect(page.getByText(/過水中/)).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('passed.png') })
  expect(errors).toEqual([])
})

/** 一路照電腦的打法，直到玩家可以做指定的叫牌。 */
const until = (wanted: (view: SeatView) => boolean): Pick => (view) => (wanted(view) ? null : chooseAction(view))
const offered = (view: SeatView, type: 'chow' | 'kong') => view.legalActions.filter((a) => a.type === type).length

async function expectAllInViewport(page: Page) {
  const overflow = await page.evaluate(() => ({
    x: document.documentElement.scrollWidth - window.innerWidth,
    y: document.documentElement.scrollHeight - window.innerHeight,
  }))
  expect(overflow).toEqual({ x: 0, y: 0 })
  for (const tile of await page.locator('.tile, .face-down').all()) await expect(tile).toBeInViewport({ ratio: 1 })
}

test('吃有多種組法時挑一種，副露亮出來', async ({ page }, testInfo) => {
  const errors = collectErrors(page)
  await page.goto('/?seed=5&delay=100')
  await play(page, 5, until((view) => offered(view, 'chow') > 1))

  await page.getByRole('button', { name: '吃', exact: true }).click()
  const choices = page.getByRole('button', { name: /^吃 / })
  expect(await choices.count()).toBeGreaterThan(1)
  await expect(page.getByRole('button', { name: '過', exact: true })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('chow-choices.png') })
  await choices.first().click()

  const melds = page.getByRole('list', { name: '你的副露' })
  await expect(melds.getByRole('listitem', { name: /^吃：.*（叫上家的/ })).toHaveCount(1)
  await expect(page.getByRole('group', { name: '你的手牌' }).locator('button:enabled').first()).toBeVisible()
  await expectAllInViewport(page)
  await page.screenshot({ path: testInfo.outputPath('chowed.png') })
  expect(errors).toEqual([])
})

test('槓牌後亮出四張並補牌', async ({ page }, testInfo) => {
  const errors = collectErrors(page)
  await page.goto('/?seed=16&delay=100')
  await play(page, 16, until((view) => offered(view, 'kong') > 0))

  await expect(page.getByRole('button', { name: '過', exact: true })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('kong-offer.png') })
  await page.getByRole('button', { name: '槓', exact: true }).click()

  const melds = page.getByRole('list', { name: '你的副露' })
  await expect(melds.getByRole('listitem', { name: /槓：/ })).toHaveCount(1)
  // 補完牌輪到玩家打。
  await expect(page.getByRole('group', { name: '你的手牌' }).locator('button.drawn:enabled')).toBeVisible()
  await expectAllInViewport(page)
  await page.screenshot({ path: testInfo.outputPath('konged.png') })
  expect(errors).toEqual([])
})

test('各家副露很多時仍全部在畫面內', async ({ page }, testInfo) => {
  const errors = collectErrors(page)
  await page.goto('/?seed=18&delay=30')

  const view = await play(page, 18, chooseAction)

  expect(Math.max(...view.players.map((p) => p.melds.length))).toBeGreaterThanOrEqual(4)
  await expect(page.getByRole('dialog')).toBeVisible()
  await expectAllInViewport(page)
  // 收起結果看牌桌本身。
  await page.addStyleTag({ content: '.overlay { display: none }' })
  await page.screenshot({ path: testInfo.outputPath('melds.png') })
  expect(errors).toEqual([])
})

test('手機直拿時提示轉向，橫拿時不提示', async ({ page }) => {
  const errors = collectErrors(page)
  const hint = page.getByText('請將手機轉為橫向')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?seed=11&delay=0')
  await expect(hint).toBeVisible()

  await page.setViewportSize({ width: 844, height: 390 })
  await expect(hint).toBeHidden()
  expect(errors).toEqual([])
})

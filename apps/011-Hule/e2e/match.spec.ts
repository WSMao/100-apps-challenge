/** 開局設定、思考時間與打完一將。 */
import { expect, test, type Page } from '@playwright/test'

function collectErrors(page: Page) {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  return errors
}

const noHorizontalOverflow = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll('main')].every((el) => el.scrollWidth <= el.clientWidth))

test('開局設定存在本機，重新整理後保留', async ({ page }, testInfo) => {
  const errors = collectErrors(page)
  await page.goto('/#/play')
  await expect(page.getByRole('spinbutton', { name: '底' })).toHaveValue('100')
  await page.screenshot({ path: testInfo.outputPath('setup.png') })
  await expect(page.getByRole('button', { name: '開始對戰' })).toBeInViewport({ ratio: 1 })

  await page.getByRole('spinbutton', { name: '底' }).fill('50')
  await page.getByRole('combobox', { name: '圈數' }).selectOption('1')
  await page.getByRole('combobox', { name: '思考時間' }).selectOption('30')
  await page.getByRole('checkbox', { name: '一炮多響' }).uncheck()
  await page.getByRole('button', { name: '開始對戰' }).click()
  await expect(page.getByRole('group', { name: '你的手牌' })).toBeVisible()

  await page.reload()
  await expect(page.getByRole('spinbutton', { name: '底' })).toHaveValue('50')
  await expect(page.getByRole('combobox', { name: '圈數' })).toHaveValue('1')
  await expect(page.getByRole('combobox', { name: '思考時間' })).toHaveValue('30')
  await expect(page.getByRole('checkbox', { name: '一炮多響' })).not.toBeChecked()

  // 選單類畫面直拿手機也能用。
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await noHorizontalOverflow(page)).toBe(true)
  await expect(page.getByRole('button', { name: '開始對戰' })).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: testInfo.outputPath('setup-portrait.png') })
  expect(errors).toEqual([])
})

test('思考時間到自動打牌', async ({ page }, testInfo) => {
  const errors = collectErrors(page)
  await page.goto('/?seed=72&delay=0&think=3')

  const timer = page.getByRole('timer', { name: '剩下思考時間' })
  await expect(timer).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('countdown.png') })
  await expect(page.getByRole('list', { name: '你的牌河' }).getByRole('listitem')).toHaveCount(0)

  // 什麼都不按，牌自己打出去。
  await expect(page.getByRole('list', { name: '你的牌河' }).getByRole('listitem').first()).toBeVisible({
    timeout: 15_000,
  })
  expect(errors).toEqual([])
})

test('打完一將看到名次與總分，再開下一將', async ({ page }, testInfo) => {
  test.setTimeout(150_000)
  const errors = collectErrors(page)
  await page.goto('/?seed=72&delay=0&rounds=1&think=0')

  const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
  const tiles = page.getByRole('group', { name: '你的手牌' }).locator('button:enabled')
  const ranking = button('看最後名次')
  let hands = 1
  const winds = new Set<string>()
  for (let step = 0; step < 1500; step++) {
    await expect(ranking.or(button(/^下一局/)).or(button('胡')).or(button('過')).or(tiles.last()).first()).toBeVisible()
    if (await ranking.isVisible()) break
    if (await button(/^下一局/).isVisible()) {
      hands++
      await button(/^下一局/).click()
    } else if (await button('胡').isVisible()) await button('胡').click()
    else if (await button('過').isVisible()) await button('過').click()
    else {
      winds.add((await page.locator('.info strong').textContent())!)
      await tiles.last().click()
      await tiles.last().click()
    }
  }

  // 一圈至少四局，圈風一直是東。
  expect(hands).toBeGreaterThanOrEqual(4)
  expect([...winds]).toEqual(['東風圈'])
  await ranking.click()

  const dialog = page.getByRole('dialog', { name: '一將結束' })
  const rows = dialog.getByRole('table', { name: '最後名次' }).locator('tbody tr')
  await expect(rows).toHaveCount(4)
  const totals = (await rows.locator('td:last-child').allTextContents()).map(Number)
  expect(totals).toEqual([...totals].sort((a, b) => b - a))
  expect(totals.reduce((sum, score) => sum + score, 0)).toBe(0)
  await expect(button('再打一將')).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: testInfo.outputPath('ranking.png') })

  await button('再打一將').click()
  await expect(button('開始對戰')).toBeVisible()
  expect(errors).toEqual([])
})

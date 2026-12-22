import { expect, test, type Page } from '@playwright/test'
import { generatePuzzle } from '../src/guess/puzzle'
import { tileName } from '../src/labels/tileName'

function collectErrors(page: Page) {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  return errors
}

const noSideScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)

async function journey(page: Page, shot: (name: string) => Promise<unknown>) {
  const errors = collectErrors(page)
  await page.goto('/?seed=2#/guess')

  const puzzle = generatePuzzle('easy', 2)
  const choices = page.getByRole('group', { name: '你認為聽哪些牌' })
  const choice = (name: string) => choices.getByRole('button', { name, exact: true })

  // 多選一張不過關，再點一次取消後自動過關。
  await choice('北風').click()
  for (const wait of puzzle.waits) await choice(tileName(wait)).click()
  await expect(page.getByRole('status')).not.toContainText('過關')
  await shot('marking')
  await choice('北風').click()
  await expect(page.getByRole('status')).toContainText('過關')

  await page.getByRole('button', { name: '下一題' }).click()
  await page.getByRole('button', { name: /高級/ }).click()
  await page.getByRole('button', { name: '放棄，看答案' }).click()
  const hard = generatePuzzle('hard', puzzle.nextSeed)
  await expect(page.getByRole('figure')).toHaveCount(hard.waits.length)
  await expect(page.getByRole('img', { name: /（胡的牌）/ })).toHaveCount(hard.waits.length)
  await page.getByRole('figure').last().scrollIntoViewIfNeeded()
  await expect(page.getByRole('figure').last()).toBeInViewport()
  expect(await noSideScroll(page)).toBe(true)
  await shot('answer')
  expect(errors).toEqual([])
}

test('猜聽牌：標記、過關、下一題、換難度、放棄看圖解', async ({ page }, testInfo) => {
  await journey(page, (name) => page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true }))
})

test.describe('手機直拿', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true })

  test('直向也能完整操作，不用轉向、不橫向捲動', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone-landscape', '只需跑一次')
    await journey(page, (name) => page.screenshot({ path: testInfo.outputPath(`portrait-${name}.png`), fullPage: true }))
  })
})

test('從首頁選單進猜聽牌', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: /猜聽牌/ }).click()
  await expect(page.getByRole('list', { name: '題目手牌' }).getByRole('listitem')).toHaveCount(16)
  await page.getByRole('link', { name: '回首頁' }).click()
  await expect(page.getByRole('link', { name: /猜聽牌/ })).toBeVisible()
})

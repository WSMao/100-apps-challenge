import { expect, test, type Page } from '@playwright/test'
import { LESSONS } from '../src/tutorial/lessons'
import { SOLUTIONS, type Move } from '../src/tutorial/solutions'

function collectErrors(page: Page) {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  return errors
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function discard(page: Page, name: string) {
  const tile = page.getByRole('group', { name: '你的手牌' }).getByRole('button', { name, exact: true }).first()
  await tile.click()
  await expect(tile).toHaveAttribute('aria-pressed', 'true')
  await tile.click()
}

async function solve(page: Page, move: Move) {
  if ('answer' in move) return button(page, move.answer).click()
  if ('discard' in move) {
    if (move.declare) await button(page, '聽牌').click()
    return discard(page, move.discard)
  }
  await button(page, move.call).click()
  if (move.option) await button(page, move.option).click()
}

/** 所有東西都在寬度內，不需要左右捲動。 */
const overflowX = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

async function playThrough(page: Page, shot: (name: string) => string) {
  const errors = collectErrors(page)
  await page.goto('/')
  await page.getByRole('link', { name: /闖關教學/ }).click()
  await page.getByRole('button', { name: /^認牌/ }).click()

  // 選錯：看到原因，再試一次。
  await button(page, '五條').click()
  await expect(page.getByRole('alert')).toContainText('條子')
  await button(page, '再試一次').click()

  for (const [index, lesson] of LESSONS.entries()) {
    const moves = SOLUTIONS[lesson.title]!
    await expect(page.getByRole('heading', { name: `第 ${index + 1} 關 · ${lesson.title}` })).toBeVisible()
    for (const [i, move] of moves.entries()) {
      await expect(page.getByText(`第 ${i + 1} 步，共 ${moves.length} 步`)).toBeVisible()
      expect(await overflowX(page)).toBeLessThanOrEqual(0)
      if (lesson.id === 'calls' && i === 0) await page.screenshot({ path: shot('table-step'), fullPage: true })
      await solve(page, move)
      await expect(page.getByRole('status')).toContainText('答對了')
      expect(await overflowX(page)).toBeLessThanOrEqual(0)
      await button(page, i === moves.length - 1 ? '完成本關' : '下一步').click()
    }
    await expect(page.getByRole('heading', { name: '過關！' })).toBeVisible()
    if (index < LESSONS.length - 1) await button(page, '下一關').click()
  }

  await button(page, '回關卡列表').click()
  await page.reload()
  await page.getByRole('link', { name: /闖關教學/ }).or(page.getByRole('list', { name: '關卡' })).first().waitFor()
  await expect(page.getByRole('button', { name: /已過關/ })).toHaveCount(LESSONS.length)
  await page.screenshot({ path: shot('levels'), fullPage: true })
  expect(errors).toEqual([])
}

test('六關從頭玩到過關，進度重新整理後還在', async ({ page }, testInfo) => {
  await playThrough(page, (name) => testInfo.outputPath(`${name}.png`))
})

test.describe('手機直向', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('直向也能玩完六關', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'desktop', '只在手機設定跑一次')
    await playThrough(page, (name) => testInfo.outputPath(`portrait-${name}.png`))
  })
})

test('做錯牌可重試，打錯不會把牌打出去', async ({ page }) => {
  const errors = collectErrors(page)
  await page.goto('/#/tutorial')
  await page.getByRole('button', { name: /^摸打/ }).click()
  await discard(page, '一萬')
  await expect(page.getByRole('alert')).toContainText('一萬先留著')
  await expect(page.getByRole('group', { name: '你的手牌' }).getByRole('button')).toHaveCount(17)
  await button(page, '再試一次').click()
  await discard(page, '北風')
  await expect(page.getByRole('status')).toContainText('答對了')
  expect(errors).toEqual([])
})

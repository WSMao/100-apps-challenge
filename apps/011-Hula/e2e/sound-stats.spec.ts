/** 音效靜音、本機戰績與牌局中回首頁。 */
import { expect, test, type Page } from '@playwright/test'
import { chooseAction } from '../src/ai'
import { play } from './play'

function collectErrors(page: Page) {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  return errors
}

/** 數瀏覽器實際排進去的聲音；不取代 WebAudio。 */
async function countSounds(page: Page) {
  await page.addInitScript(() => {
    const counter = window as unknown as { sounds: number }
    counter.sounds = 0
    for (const source of [OscillatorNode, AudioBufferSourceNode]) {
      const start = source.prototype.start
      source.prototype.start = function (this: AudioScheduledSourceNode, ...args: []) {
        counter.sounds++
        start.apply(this, args)
      }
    }
  })
  return () => page.evaluate(() => (window as unknown as { sounds: number }).sounds)
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function discardFirst(page: Page) {
  const tile = page.getByRole('group', { name: '你的手牌' }).locator('button:enabled').last()
  await tile.click()
  await tile.click()
}

test('打牌有聲音；靜音後安靜，重新整理仍是靜音', async ({ page }) => {
  const errors = collectErrors(page)
  const sounds = await countSounds(page)
  await page.goto('/?seed=72&delay=0&think=0')

  await discardFirst(page)
  await expect.poll(sounds).toBeGreaterThan(0)

  await page.reload()
  await button(page, '音效').click()
  await discardFirst(page)
  await expect(page.getByRole('list', { name: '你的牌河' }).getByRole('listitem').first()).toBeVisible()
  expect(await sounds()).toBe(0)

  await page.reload()
  await expect(button(page, '音效')).toHaveAttribute('aria-pressed', 'false')
  expect(errors).toEqual([])
})

test('打完一局記進戰績，重新打開仍在；兩局之間可回首頁', async ({ page }, testInfo) => {
  test.setTimeout(120_000)
  const errors = collectErrors(page)
  await page.goto('/?seed=72&delay=0&think=0')

  const view = await play(page, 72, chooseAction)
  expect(view.result).not.toBeNull()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('result-toolbar.png') })

  // 結果視窗開著也按得到。
  await button(page, '回首頁').click()
  await expect(page.getByRole('alertdialog', { name: '離開牌局？' })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('leave-confirm.png') })
  await button(page, '離開').click()

  await page.getByRole('link', { name: /戰績/ }).click()
  await page.reload()
  const won = view.result?.type === 'win' ? view.result.winners.find((winner) => winner.seat === 0) : undefined
  const dealtIn = view.result?.type === 'win' && view.result.from === 0
  await expect(page.getByRole('definition')).toHaveText(['1', won ? '1' : '0', dealtIn ? '1' : '0', `${won?.score.tai ?? 0} 台`])
  await page.screenshot({ path: testInfo.outputPath('stats.png') })

  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  await page.screenshot({ path: testInfo.outputPath('stats-portrait.png') })
  expect(errors).toEqual([])
})

test('打到一半回首頁要先確認', async ({ page }, testInfo) => {
  const errors = collectErrors(page)
  await page.goto('/#/play')
  await button(page, '開始對戰').click()
  await expect(page.getByRole('group', { name: '你的手牌' })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('table.png') })

  await button(page, '回首頁').click()
  await button(page, '繼續打').click()
  await expect(page.getByRole('group', { name: '你的手牌' })).toBeVisible()

  await button(page, '回首頁').click()
  await button(page, '離開').click()
  await expect(page.getByRole('link', { name: /單機對戰/ })).toBeVisible()
  expect(errors).toEqual([])
})

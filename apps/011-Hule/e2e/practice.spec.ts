import { expect, test, type Page } from '@playwright/test'

function collectErrors(page: Page) {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  return errors
}

test('練習模式開著提示打牌：面板不擋手牌，內容跟著局面更新', async ({ page }, testInfo) => {
  const errors = collectErrors(page)
  await page.goto('/?seed=72&delay=20')
  await page.goto('/?seed=72&delay=20#/practice')

  const hand = page.getByRole('group', { name: '你的手牌' })
  await expect(hand.locator('button.drawn:enabled')).toBeVisible()
  await page.getByRole('button', { name: '提示', exact: true }).click()

  const panel = page.getByRole('complementary', { name: '提示' })
  const options = panel.getByRole('listitem', { name: /^打 / })
  await expect(options.first()).toBeVisible()
  await expect(panel.getByText('推估值')).toBeVisible()
  await expect(options.first().getByText(/進張 \d+ 張/)).toBeInViewport({ ratio: 1 })
  await expect(options.first().getByRole('list', { name: '可能台型' })).toContainText('台')

  // 面板在畫面內，而且手牌整排露在外面。
  await expect(panel).toBeInViewport({ ratio: 1 })
  const box = (await panel.boundingBox())!
  const tiles = (await hand.boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual(tiles.y)
  expect(await panel.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0)
  await page.screenshot({ path: testInfo.outputPath('hint.png') })

  // 面板開著照樣打牌，打完換成分析手上的 16 張。
  const last = hand.getByRole('button').last()
  await last.click()
  await last.click()
  await expect(page.getByRole('list', { name: '你的牌河' }).getByRole('listitem')).toHaveCount(1)
  await expect(panel.getByRole('listitem', { name: '目前手牌' }).or(options.first()).first()).toBeVisible()

  await panel.getByRole('button', { name: '關閉提示' }).click()
  await expect(panel).toBeHidden()
  expect(errors).toEqual([])
})

test('手機慢速處理器上提示也不卡住畫面', async ({ page }, testInfo) => {
  const errors = collectErrors(page)
  // 固定牌局，停在輪到玩家時才量：量到的只有提示本身。
  await page.goto('/?seed=72&delay=0')
  await page.evaluate(() => (window.location.hash = '#/practice'))
  const hand = page.getByRole('group', { name: '你的手牌' })
  await expect(hand.locator('button.drawn:enabled')).toBeVisible()

  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
  // 記下主執行緒被佔住最久的一段。
  await page.evaluate(() => {
    const store = window as unknown as { longest: number }
    store.longest = 0
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) store.longest = Math.max(store.longest, entry.duration)
    }).observe({ type: 'longtask' })
  })
  const started = Date.now()
  await page.getByRole('button', { name: '提示', exact: true }).click()
  await expect(page.getByRole('complementary', { name: '提示' }).locator('.option').first()).toBeVisible({
    timeout: 20_000,
  })
  const waited = Date.now() - started
  const longest = await page.evaluate(() => (window as unknown as { longest: number }).longest)
  testInfo.annotations.push({ type: 'hint-ms', description: `${waited} ms，主執行緒最長 ${longest} ms` })
  console.log(testInfo.project.name, `提示出現 ${waited} ms，主執行緒最長任務 ${longest} ms`)
  expect(longest).toBeLessThan(500)
  expect(errors).toEqual([])
})

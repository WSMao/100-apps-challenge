import { expect, test } from '@playwright/test'

test('提示列出放槍風險與綜合建議，面板不擋手牌、不橫向捲動', async ({ page }, testInfo) => {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/?seed=72&delay=20')
  await page.goto('/?seed=72&delay=20#/practice')

  const hand = page.getByRole('group', { name: '你的手牌' })
  // 先打幾張，讓牌河裡有東西可以判斷。
  for (let turn = 1; turn <= 3; turn++) {
    const drawn = hand.locator('button.drawn:enabled')
    await expect(drawn).toBeVisible()
    await drawn.click()
    await drawn.click()
    await expect(page.getByRole('list', { name: '你的牌河' }).getByRole('listitem')).toHaveCount(turn)
    const pass = page.getByRole('button', { name: '過', exact: true })
    await expect(drawn.or(pass).first()).toBeVisible()
    if (await pass.isVisible()) await pass.click()
  }
  await expect(hand.locator('button.drawn:enabled')).toBeVisible()
  await page.getByRole('button', { name: '提示', exact: true }).click()

  const panel = page.getByRole('complementary', { name: '提示' })
  const advice = panel.getByRole('region', { name: '綜合建議' })
  await expect(advice).toContainText('建議打')
  await expect(advice).toBeInViewport()
  const reasons = advice.getByRole('listitem').first()
  if (!(await reasons.isVisible())) await advice.getByText('取捨原因').click()
  await expect(reasons).toBeVisible()
  await expect(panel.getByText('推估值', { exact: true })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('advice.png') })

  const option = panel.getByRole('listitem', { name: /^打 / }).first()
  const risks = option.getByRole('group', { name: '放槍風險' })
  await risks.scrollIntoViewIfNeeded()
  for (const who of ['下家', '對家', '上家']) await expect(risks.locator('summary')).toContainText(who)
  // 上家剛打的那張對各家都有依據；至少要有一種打法出現「安全」並講得出理由。
  const safe = panel.locator('.option').filter({ has: page.locator('.risk.safe') }).first()
  await safe.scrollIntoViewIfNeeded()
  await safe.locator('summary').click()
  await expect(safe.getByRole('definition').first()).toBeVisible()
  await expect(safe.locator('dl')).toContainText(/現物|過水|湊不出/)
  expect(await panel.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0)
  expect(await panel.locator('.analysis').evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0)
  const box = (await panel.boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual((await hand.boundingBox())!.y)
  await page.screenshot({ path: testInfo.outputPath('risk.png') })
  expect(errors).toEqual([])
})

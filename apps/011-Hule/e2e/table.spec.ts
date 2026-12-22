import { expect, test, type Page } from '@playwright/test'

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
  await page.goto('/?seed=11&delay=0')

  const hand = page.getByRole('group', { name: '你的手牌' })
  const lastTile = hand.getByRole('button').last()
  const dialog = page.getByRole('dialog', { name: '流局' })

  // 第一下只選取。
  await expect(lastTile).toBeEnabled()
  const count = await hand.getByRole('button').count()
  await lastTile.click()
  await expect(lastTile).toHaveAttribute('aria-pressed', 'true')
  await expect(hand.getByRole('button')).toHaveCount(count)
  await lastTile.click()
  await expect(page.getByRole('list', { name: '你的牌河' }).getByRole('listitem')).toHaveCount(1)

  let shot = false
  for (let turn = 0; turn < 40; turn++) {
    await expect(dialog.or(hand.locator('button:enabled').last())).toBeVisible()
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

  await dialog.getByRole('button', { name: '下一局（莊家連莊）' }).click()
  await expect(page.getByText('連莊 1')).toBeVisible()
  await expect(dialog).toBeHidden()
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

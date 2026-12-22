import { expect, test } from '@playwright/test'

/** 這個牌局開局時上家就有 6 張花，左側座位最高。 */
const MANY_FLOWERS = 15247

test('練習模式：上家花牌很多時，名牌不會鑽到提示按鈕底下', async ({ page }, testInfo) => {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`/?seed=${MANY_FLOWERS}&delay=20#/practice`)

  await expect(page.getByRole('img', { name: /^上家的花牌/ })).toBeVisible()
  const badge = (await page.locator('.seat-left .badge').boundingBox())!
  for (const control of [page.getByRole('button', { name: '提示', exact: true }), page.locator('.level-picker')]) {
    const box = (await control.boundingBox())!
    const overlaps =
      badge.x < box.x + box.width && box.x < badge.x + badge.width && badge.y < box.y + box.height && box.y < badge.y + badge.height
    expect(overlaps).toBe(false)
  }
  // 左側座位整個留在畫面裡。
  await expect(page.locator('.seat-left')).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: testInfo.outputPath('badge.png') })
  expect(errors).toEqual([])
})

import { expect, test, type Page } from '@playwright/test'
import { chooseAction, type Level } from '../src/ai'
import { play } from './play'

function collectErrors(page: Page) {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  return errors
}

/** 難度選單不能蓋到任何牌、座位標籤或花牌。 */
async function expectPickerClear(page: Page) {
  const covered = await page.evaluate(() => {
    const picker = document.querySelector('.level-picker')!.getBoundingClientRect()
    return [...document.querySelectorAll('.tile, .back, .badge, .face-down, .toolbar, .info, button, h1, .setup input, .setup select, .practice-bar span')]
      .filter((element) => {
        const box = element.getBoundingClientRect()
        return box.left < picker.right && box.right > picker.left && box.top < picker.bottom && box.bottom > picker.top
      })
      .map((element) => element.className)
  })
  expect(covered).toEqual([])
}

for (const [level, name] of [['easy', '新手'], ['hard', '高手']] as const satisfies [Level, string][]) {
  test(`跟${name}電腦打完一局`, async ({ page }, testInfo) => {
    const errors = collectErrors(page)
    await page.goto(`/?seed=11&delay=30&level=${level}`)
    const picker = page.getByRole('combobox', { name: '電腦難度' })
    await expect(picker).toHaveValue(level)

    // 測試端用同一級電腦推演；畫面上的電腦要打得一模一樣，點牌才對得上。
    await play(page, 11, (view) => chooseAction(view), undefined, undefined, level)

    await expect(page.getByRole('dialog')).toBeVisible()
    await expectPickerClear(page)
    await page.addStyleTag({ content: '.overlay { display: none }' })
    await page.screenshot({ path: testInfo.outputPath(`${level}.png`) })
    expect(errors).toEqual([])
  })
}

test('打到一半換難度', async ({ page }, testInfo) => {
  const errors = collectErrors(page)
  await page.goto('/?seed=11&delay=100')
  const picker = page.getByRole('combobox', { name: '電腦難度' })

  await picker.selectOption({ label: '高手' })
  await expect(picker).toHaveValue('hard')
  const hand = page.getByRole('group', { name: '你的手牌' })
  await expect(hand.locator('button:enabled').last()).toBeVisible()
  await expectPickerClear(page)
  await page.screenshot({ path: testInfo.outputPath('picker.png') })
  expect(errors).toEqual([])
})

test('開局設定畫面選難度，開打沿用，練習模式也記得', async ({ page }, testInfo) => {
  const errors = collectErrors(page)
  await page.goto('/#/play')
  const picker = page.getByRole('combobox', { name: '電腦難度' })
  await picker.selectOption({ label: '新手' })
  await expectPickerClear(page)
  await page.screenshot({ path: testInfo.outputPath('setup.png') })

  await page.getByRole('button', { name: '開始對戰' }).click()
  await expect(picker).toHaveValue('easy')
  await expectPickerClear(page)

  await page.goto('/#/practice')
  await expect(picker).toHaveValue('easy')
  await expect(page.getByRole('button', { name: '提示', exact: true })).toBeVisible()
  await expectPickerClear(page)
  await page.screenshot({ path: testInfo.outputPath('practice.png') })
  expect(errors).toEqual([])
})

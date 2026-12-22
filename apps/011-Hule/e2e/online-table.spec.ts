/** 多人桌：房主規則、表情、重新整理接回座位、逾時代打、離桌。 */
import { expect, test, type Browser, type Page } from '@playwright/test'

async function open(browser: Browser, errors: string[]) {
  const page = await (await browser.newContext()).newPage()
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  return page
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const seats = (page: Page) => page.getByRole('list', { name: '座位' }).getByRole('listitem')
const hand = (page: Page) => page.getByRole('group', { name: '你的手牌' })

async function twoAtATable(browser: Browser, errors: string[]) {
  const host = await open(browser, errors)
  const guest = await open(browser, errors)
  await host.goto('/#/online')
  await host.getByRole('textbox', { name: '暱稱' }).fill('阿明')
  await button(host, '開新桌').click()
  await guest.goto(await host.getByRole('textbox', { name: '邀請連結' }).inputValue())
  await guest.getByRole('textbox', { name: '暱稱' }).fill('小美')
  await button(guest, '入座').click()
  await expect(seats(guest)).toHaveText([/阿明/, /小美/, /空位/, /空位/])
  return { host, guest }
}

test('房主調規則、重新整理接回座位、傳表情、逾時自動出牌', async ({ browser }, testInfo) => {
  test.setTimeout(180_000)
  const errors: string[] = []
  const { host, guest } = await twoAtATable(browser, errors)

  // 只有房主能調整規則，全桌看得到。
  await expect(button(guest, '調整規則')).toHaveCount(0)
  await button(host, '調整規則').click()
  await host.getByRole('combobox', { name: '思考時間' }).selectOption('5')
  await host.getByRole('spinbutton', { name: '底' }).fill('300')
  await host.screenshot({ path: testInfo.outputPath('rules-form.png') })
  await button(host, '套用規則').click()
  await expect(guest.getByLabel('牌桌規則')).toContainText('底 300')
  await expect(guest.getByLabel('牌桌規則')).toContainText('思考 5 秒')

  // 開打前重新整理仍是原座位。
  await guest.reload()
  await expect(seats(guest)).toHaveText([/阿明/, /小美.*你/, /空位/, /空位/])
  await host.reload()
  await expect(seats(host)).toHaveText([/阿明.*你.*房主/, /小美/, /空位/, /空位/])
  await guest.screenshot({ path: testInfo.outputPath('lobby-rules.png') })

  await button(host, '開打').click()
  for (const page of [host, guest]) await expect(hand(page)).toBeVisible()

  await button(guest, '表情').click()
  await guest.screenshot({ path: testInfo.outputPath('emote-panel.png') })
  await button(guest, '好牌！').click()
  await expect(host.getByRole('status', { name: '下家的表情' })).toHaveText('好牌！')
  await expect(guest.getByRole('status', { name: '你的表情' })).toHaveText('好牌！')
  await host.screenshot({ path: testInfo.outputPath('emote-bubble.png') })

  // 打到一半重新整理：接回原座位，不是新的旁觀者。
  await guest.reload()
  await expect(hand(guest)).toBeVisible()
  await expect(guest.getByRole('region', { name: '上家' })).toContainText('阿明')
  await expect(host.getByRole('region', { name: '下家' })).toContainText('小美')
  await expect(host.getByRole('region', { name: '下家' })).not.toContainText('代打')

  // 兩人都不動：倒數出現，時間到自動出牌。
  await expect.poll(async () => (await host.getByRole('timer').count()) + (await guest.getByRole('timer').count()), { timeout: 30_000 }).toBeGreaterThan(0)
  for (const page of [host, guest]) {
    // 自動打出的牌可能馬上被電腦吃碰走，那會記在別家的副露上。
    const own = page.getByRole('list', { name: '你的牌河' }).getByRole('listitem')
    const taken = page.getByRole('listitem', { name: /叫你的/ })
    await expect.poll(async () => (await own.count()) + (await taken.count()), { timeout: 60_000 }).toBeGreaterThan(0)
  }
  await guest.screenshot({ path: testInfo.outputPath('after-timeout.png') })
  expect(errors).toEqual([])
})

test('確認離開後座位交給電腦，回來不會自動入座', async ({ browser }) => {
  const errors: string[] = []
  const { host, guest } = await twoAtATable(browser, errors)
  await button(host, '開打').click()
  await expect(hand(guest)).toBeVisible()

  await button(host, '回首頁').click()
  await button(host, '離開').click()
  await expect(guest.getByRole('region', { name: '上家' })).toContainText('代打')

  await host.getByRole('link', { name: /朋友開桌/ }).click()
  await expect(button(host, '開新桌')).toBeVisible()
  expect(errors).toEqual([])
})

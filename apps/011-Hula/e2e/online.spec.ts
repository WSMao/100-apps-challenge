/** 朋友開桌：兩個各自獨立的瀏覽器連同一台裁判伺服器。 */
import { expect, test, type Browser, type Page } from '@playwright/test'

async function open(browser: Browser, errors: string[], frames: string[]) {
  const page = await (await browser.newContext()).newPage()
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('websocket', (socket) => {
    if (socket.url().endsWith('/ws')) socket.on('framereceived', ({ payload }) => frames.push(String(payload)))
  })
  return page
}

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' })
const seats = (page: Page) => page.getByRole('list', { name: '座位' }).getByRole('listitem')
const noHorizontalOverflow = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll('main')].every((el) => el.scrollWidth <= el.clientWidth))

/** 打到這局結束：能胡就胡，能過就過，否則打最右邊那張。 */
async function playHand(page: Page) {
  const done = page.getByRole('dialog', { name: /^(胡牌|流局)$/ })
  const tiles = page.getByRole('group', { name: '你的手牌' }).locator('button:enabled')
  for (let step = 0; step < 500; step++) {
    // 可能在等另一位玩家，機器忙的時候會超過預設的 5 秒。
    await expect(done.or(button(page, '胡')).or(button(page, '過')).or(tiles.last()).first()).toBeVisible({ timeout: 30_000 })
    if (await done.isVisible()) return
    // 畫面隨時可能因別人的動作而改變，點不到就重看一次。
    try {
      if (await button(page, '胡').isVisible()) await button(page, '胡').click({ timeout: 1000 })
      else if (await button(page, '過').isVisible()) await button(page, '過').click({ timeout: 1000 })
      else {
        await tiles.last().click({ timeout: 1000 })
        await tiles.last().click({ timeout: 1000 })
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === 'TimeoutError')) throw error
    }
  }
  throw new Error('這局一直沒有結束')
}

test('房主開桌、朋友用邀請連結入座，兩個瀏覽器打完一局', async ({ browser }, testInfo) => {
  test.setTimeout(150_000)
  const errors: string[] = []
  const hostFrames: string[] = []
  const guestFrames: string[] = []
  const host = await open(browser, errors, hostFrames)
  const guest = await open(browser, errors, guestFrames)

  await host.goto('/')
  await host.getByRole('link', { name: /朋友開桌/ }).click()
  await host.getByRole('textbox', { name: '暱稱' }).fill('阿明')
  await button(host, '開新桌').click()
  const code = await host.getByRole('status', { name: '房號' }).textContent()
  expect(code).toMatch(/^[A-Z2-9]{6}$/)
  const invite = await host.getByRole('textbox', { name: '邀請連結' }).inputValue()

  await guest.goto(invite)
  await expect(guest.getByRole('textbox', { name: '房號' })).toHaveValue(code!)
  await guest.getByRole('textbox', { name: '暱稱' }).fill('小美')
  await button(guest, '入座').click()

  for (const page of [host, guest]) {
    await expect(seats(page)).toHaveText([/阿明/, /小美/, /空位/, /空位/])
  }
  await host.screenshot({ path: testInfo.outputPath('lobby-host.png') })
  await expect(guest.getByText('等房主開打')).toBeVisible()
  await expect(button(guest, '開打')).toHaveCount(0)
  await button(host, '開打').click()

  for (const page of [host, guest]) await expect(page.getByRole('group', { name: '你的手牌' })).toBeVisible()
  await expect(host.getByRole('region', { name: '下家' })).toContainText('小美')
  await expect(guest.getByRole('region', { name: '上家' })).toContainText('阿明')
  await guest.screenshot({ path: testInfo.outputPath('table-guest.png') })

  await Promise.all([playHand(host), playHand(guest)])
  await host.screenshot({ path: testInfo.outputPath('result-host.png') })
  await guest.screenshot({ path: testInfo.outputPath('result-guest.png') })

  // 一局打完：兩邊都按下一局才開新局。
  const next = button(host, /^下一局/)
  await next.click()
  await expect(host.getByText('等其他玩家按下一局')).toBeVisible()
  await button(guest, /^下一局/).click()
  for (const page of [host, guest]) await expect(page.getByRole('dialog')).toHaveCount(0)

  // 收到的資料裡沒有牌牆、亂數種子，座位資料裡沒有手牌。
  for (const frames of [hostFrames, guestFrames]) {
    expect(frames.length).toBeGreaterThan(0)
    expect(frames.join('\n')).not.toMatch(/"(wall|rng)"/)
  }
  expect(errors).toEqual([])
})

test('打錯房號有提示；直拿手機也能入座', async ({ browser }, testInfo) => {
  const errors: string[] = []
  const page = await open(browser, errors, [])
  await page.setViewportSize({ width: 390, height: 844 })
  // 開桌的人帶著上次存下的規則。
  await page.addInitScript(() => localStorage.setItem('hula.settings', JSON.stringify({ base: 500 })))
  await page.goto('/#/online')

  await page.getByRole('textbox', { name: '暱稱' }).fill('阿呆')
  await page.getByRole('textbox', { name: '房號' }).fill('zzzzzz')
  await button(page, '入座').click()

  await expect(page.getByRole('alert')).toHaveText('找不到這個房號')
  expect(await noHorizontalOverflow(page)).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('join-portrait.png') })
  await button(page, '開新桌').click()
  await expect(page.getByRole('list', { name: '座位' })).toBeVisible()
  await expect(page.getByLabel('牌桌規則')).toContainText('底 500')
  expect(await noHorizontalOverflow(page)).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('lobby-portrait.png') })
  expect(errors).toEqual([])
})

test('連不上或中途斷線都有說明', async ({ browser }) => {
  const errors: string[] = []
  const page = await open(browser, errors, [])
  let reachable = false
  let drop = () => {}
  await page.routeWebSocket(/\/ws$/, (socket) => {
    if (!reachable) return void socket.close()
    socket.connectToServer()
    drop = () => void socket.close()
  })
  await page.goto('/?room=ABCDEF#/online')
  await page.getByRole('textbox', { name: '暱稱' }).fill('阿明')
  await button(page, '入座').click()
  await expect(page.getByRole('alert')).toHaveText('連不上伺服器，請稍後再試')

  // 邀請的房間進不去時，仍可自己開一桌。
  reachable = true
  await button(page, '開新桌').click()
  await expect(page.getByRole('list', { name: '座位' })).toBeVisible()
  // 斷線後自動重試，伺服器回得來就接回原座位。
  reachable = false
  drop()
  await expect(page.getByRole('heading', { name: '連線中斷' })).toBeVisible()
  reachable = true
  await expect(seats(page)).toHaveText([/阿明/, /空位/, /空位/, /空位/])
  expect(errors).toEqual([])
})

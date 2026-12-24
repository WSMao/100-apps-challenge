import { expect, test, type Page } from '@playwright/test'

let errors: string[] = []
test.beforeEach(async ({ page }) => {
  errors = []
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await expect(page.getByTestId('viewport').locator('canvas')).toBeVisible()
})
test.afterEach(() => expect(errors).toEqual([]))

const shot = async (page: Page, name: string) => {
  // 等兩個影格，確保相機與場景已重畫
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  await page.screenshot({ path: `screenshots/${test.info().project.name}-${name}.png` })
}
const doc = (page: Page) => page.evaluate(() => (window as any).__alu.store.getState().doc)
/** 世界座標 (mm) → 頁面像素 */
async function at(page: Page, point: [number, number, number]) {
  const box = (await page.getByTestId('viewport').boundingBox())!
  const p = await page.evaluate((w) => (window as any).__alu.viewport.project(w), point)
  return { x: box.x + p.x, y: box.y + p.y }
}
async function click(page: Page, point: [number, number, number]) {
  const p = await at(page, point)
  await page.mouse.move(p.x, p.y, { steps: 4 })
  await page.mouse.click(p.x, p.y)
}
const example = async (page: Page, index: number) => {
  await page.getByTestId('examples').selectOption(String(index))
  await page.waitForTimeout(300)
}

test('draw a post and a beam by clicking, then undo and redo', async ({ page }) => {
  await shot(page, '01-empty')
  await page.getByTestId('spec-4040').click()
  await click(page, [0, 0, 0])
  const up = await at(page, [0, 300, 0])
  await page.mouse.move(up.x, up.y, { steps: 8 })
  await page.keyboard.type('600')
  await shot(page, '02-drawing')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await doc(page)).profiles.length).toBe(1)
  let d = await doc(page)
  expect(d.profiles[0].length).toBe(600)
  expect(d.profiles[0].position).toEqual([0, 0, 0])

  // 從柱子的 +X 面拉橫梁：靠近頂端應自動齊平
  await click(page, [20, 575, 0])
  const out = await at(page, [320, 580, 0])
  await page.mouse.move(out.x, out.y, { steps: 8 })
  await page.mouse.click(out.x, out.y)
  await expect.poll(async () => (await doc(page)).profiles.length).toBe(2)
  d = await doc(page)
  expect(d.profiles[1].position).toEqual([20, 580, 0])
  expect(d.profiles[1].length % 10).toBe(0)
  await page.keyboard.press('Escape')
  await shot(page, '03-post-and-beam')

  await page.keyboard.press('Control+z')
  expect((await doc(page)).profiles.length).toBe(1)
  await page.keyboard.press('Control+Shift+z')
  expect((await doc(page)).profiles.length).toBe(2)
})

test('select, stretch and move with arrows and typed values', async ({ page }) => {
  await example(page, 1)
  await click(page, [190, 200, 190])
  await expect(page.getByTestId('length-input')).toHaveValue('400')
  await page.getByTestId('length-input').fill('450')
  await page.getByTestId('length-input').press('Enter')
  expect((await doc(page)).profiles.some((p: any) => p.length === 450)).toBe(true)
  await page.keyboard.press('t')
  await shot(page, '04-stretch')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+d')
  expect((await doc(page)).profiles.length).toBe(13)
  await shot(page, '05-duplicate')
})

test('examples, BOM and CSV export', async ({ page }) => {
  await example(page, 0)
  await shot(page, '06-workbench-iso')
  for (const view of ['front', 'side', 'top']) {
    await page.getByTestId(`view-${view}`).click()
    await shot(page, `07-workbench-${view}`)
  }
  await page.getByTestId('view-iso').click()
  await page.getByTestId('tab-bom').click()
  await expect(page.getByTestId('bom')).toContainText('4040')
  await shot(page, '08-workbench-bom')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '匯出 CSV' }).click()
  expect((await download).suggestedFilename()).toContain('BOM.csv')
  await example(page, 2)
  await page.getByTestId('view-iso').click()
  await shot(page, '09-rolling-shelf')
})

test('edit a connector at a joint', async ({ page }) => {
  await example(page, 1)
  await page.getByTestId('tool-connect').click()
  await shot(page, '10-connect-mode')
  await click(page, [180, 390, 190])
  await expect(page.getByTestId('joint-internal')).toBeChecked()
  const boxes = page.locator('[data-testid^=bracket-]')
  await boxes.first().check()
  expect(Object.values((await doc(page)).joints as Record<string, any>).some((j) => j.brackets.length === 1)).toBe(true)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+a')
  await page.getByRole('button', { name: '角碼' }).click()
  await page.keyboard.press('Escape')
  await shot(page, '11-brackets')
  // 放大看角碼方向
  await page.evaluate(() => (window as any).__alu.store.getState().view('front'))
  await shot(page, '12-brackets-front')
})

for (const [file, name] of [
  ['pr1me-simrig/pr1me_simrig_rotated_pedals.scene', 'simrig'],
  ['wubianluori/13_panel_caster_foot_frame.scene', 'panel-caster'],
  ['wubianluori/eight_corners_frame.scene', 'eight-corners'],
  ['wubianluori/12_braced_frame.scene', 'braced'],
] as const) {
  test(`import ${name} .scene`, async ({ page }) => {
    await page.getByTestId('file-input').setInputFiles(`fixtures/samples/${file}`)
    await expect(page.getByRole('status')).toContainText('已匯入')
    await shot(page, `20-${name}-iso`)
    for (const view of ['front', 'side', 'top']) {
      await page.getByTestId(`view-${view}`).click()
      await shot(page, `20-${name}-${view}`)
    }
  })
}

test('view controls: orbit, pan, wheel zoom and trackpad swipe', async ({ page }) => {
  await example(page, 0)
  const probe = () => page.evaluate(() => (window as any).__alu.viewport.project([600, 800, 300]))
  const box = (await page.getByTestId('viewport').boundingBox())!
  const cx = box.x + 80, cy = box.y + box.height - 80
  let before = await probe()
  const changed = async () => { const now = await probe(); const moved = Math.hypot(now.x - before.x, now.y - before.y) > 2; before = now; return moved }
  for (const button of ['middle', 'right', 'left'] as const) {
    await page.mouse.move(cx, cy)
    await page.mouse.down({ button })
    await page.mouse.move(cx + 120, cy - 40, { steps: 5 })
    await page.mouse.up({ button })
    expect(await changed(), `${button} drag`).toBe(true)
  }
  await page.mouse.wheel(0, -240)
  await expect.poll(changed).toBe(true)
  await page.mouse.wheel(17, 9)
  await expect.poll(changed).toBe(true)
  await page.mouse.click(cx, cy, { button: 'right' })
  await expect(page.locator('.menu')).toBeVisible()
  await shot(page, '13-context-menu')
})

test('narrow window keeps panels usable', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 640 })
  await example(page, 0)
  await page.getByTestId('view-fit').click()
  await shot(page, '14-narrow')
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})

/** 選取物中心的移動箭頭／拉伸箭頭上的一點（依相機距離換算箭頭長度） */
const arrowPoint = (page: Page, origin: [number, number, number], dir: [number, number, number], k = 0.75) =>
  page.evaluate(({ origin, dir, k }) => {
    const v = (window as any).__alu.viewport
    const size = v.view.distance * 0.07
    return origin.map((o: number, i: number) => o + dir[i] * size * k)
  }, { origin, dir, k }) as Promise<[number, number, number]>

async function drag(page: Page, from: [number, number, number], to: [number, number, number]) {
  const a = await at(page, from), b = await at(page, to)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(b.x, b.y, { steps: 10 })
  await page.mouse.up()
}

async function onePost(page: Page) {
  await page.getByTestId('spec-4040').click()
  await click(page, [0, 0, 0])
  const up = await at(page, [0, 300, 0])
  await page.mouse.move(up.x, up.y, { steps: 8 })
  await page.keyboard.type('400')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
}

test('drag and type on move and stretch arrows', async ({ page }) => {
  await onePost(page)
  await click(page, [0, 200, 20])
  const from = await arrowPoint(page, [0, 200, 0], [1, 0, 0])
  await drag(page, from, [from[0] + 300, from[1], from[2]])
  const x = (await doc(page)).profiles[0].position[0]
  expect(x).toBeGreaterThan(250)
  expect(x % 10).toBe(0)

  // 點一下箭頭（不拖）→ 輸入距離
  const again = await arrowPoint(page, [x, 200, 0], [1, 0, 0])
  await click(page, again)
  await page.getByTestId('prompt-input').fill('-25')
  await page.getByTestId('prompt-input').press('Enter')
  expect((await doc(page)).profiles[0].position[0]).toBe(x - 25)

  await page.keyboard.press('t')
  const tip = await arrowPoint(page, [x - 25, 400, 0], [0, 1, 0])
  await drag(page, tip, [tip[0], tip[1] + 200, tip[2]])
  expect((await doc(page)).profiles[0].length).toBeGreaterThan(550)
  await shot(page, '15-after-drag')
})

test('brace, panel, hide and show', async ({ page }) => {
  await page.getByTestId('spec-4040').click()
  for (const x of [-200, 200]) {
    await click(page, [x, 0, 0])
    const up = await at(page, [x, 300, 0])
    await page.mouse.move(up.x, up.y, { steps: 8 })
    await page.keyboard.type('400')
    await page.keyboard.press('Enter')
  }
  await page.getByTestId('view-front').click()
  await page.keyboard.press('a')
  await click(page, [-180, 100, 0])
  await click(page, [180, 300, 0])
  await expect.poll(async () => (await doc(page)).profiles.length).toBe(3)
  const brace = (await doc(page)).profiles[2]
  expect(brace.length).toBeGreaterThan(350)
  await shot(page, '16-brace')
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+a')
  await page.keyboard.press('p')
  expect((await doc(page)).panels.length).toBe(1)
  await page.keyboard.press('h')
  expect((await doc(page)).panels[0].hidden).toBe(true)
  await page.keyboard.press('Shift+H')
  expect((await doc(page)).panels[0].hidden).toBeFalsy()
  await page.getByTestId('view-iso').click()
  await shot(page, '17-panel')
})

test('save, export .scene, reload, reopen and reject an encrypted-looking file', async ({ page }) => {
  await example(page, 0)
  const grab = async (action: () => Promise<unknown>) => {
    const wait = page.waitForEvent('download')
    await action()
    const d = await wait
    const path = test.info().outputPath(d.suggestedFilename())
    await d.saveAs(path)
    return path
  }
  const json = await grab(() => page.keyboard.press('Control+s'))
  const scene = await grab(() => page.getByRole('button', { name: '匯出 .scene' }).click())
  await page.reload()
  await page.waitForFunction(() => (window as any).__alu?.store)
  await expect.poll(async () => (await doc(page))?.profiles.length).toBe(12)
  // 還原的工作尚未存檔：取代前要問，按取消就保留
  let asked = 0
  page.once('dialog', (d) => { asked++; void d.dismiss() })
  await page.getByTestId('examples').selectOption('1')
  await expect.poll(() => asked).toBe(1)
  expect((await doc(page)).name).toBe('簡易工作台')
  page.once('dialog', (d) => void d.accept())
  await page.getByTestId('file-input').setInputFiles(scene)
  await expect(page.getByRole('status')).toContainText('型材 12')
  page.on('dialog', (d) => d.accept())
  await page.getByTestId('file-input').setInputFiles(json)
  await expect.poll(async () => (await doc(page)).name).toBe('簡易工作台')
  await page.getByTestId('file-input').setInputFiles({ name: 'locked.scene', mimeType: 'application/octet-stream', buffer: Buffer.from([0x8a, 1, 0xff, 0x10]) })
  await expect(page.getByRole('status')).toContainText('加密')
  expect((await doc(page)).profiles.length).toBe(12)
})

test('drag to draw, axis lock, copy and paste, feet and caps from the menu', async ({ page }) => {
  await page.getByTestId('spec-2020').count().then(async (n) => { if (!n) await page.getByRole('tab', { name: '20' }).click() })
  await page.getByTestId('spec-2020').click()
  // 按住拖曳放開
  await drag(page, [0, 0, 0], [0, 300, 0])
  await expect.poll(async () => (await doc(page)).profiles.length).toBe(1)
  // 鎖定 Z 軸：指標往別處移，型材仍沿 Z
  await click(page, [200, 0, 0])
  await page.keyboard.press('z')
  const to = await at(page, [260, 0, 300])
  await page.mouse.move(to.x, to.y, { steps: 6 })
  await page.keyboard.type('250')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await doc(page)).profiles.length).toBe(2)
  const q = (await doc(page)).profiles[1]
  expect(q.length).toBe(250)
  const axisZ = 2 * (q.quaternion[1] * q.quaternion[2] + q.quaternion[3] * q.quaternion[0])
  expect(Math.abs(axisZ)).toBeCloseTo(1, 3)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Control+c')
  await page.keyboard.press('Control+v')
  expect((await doc(page)).profiles.length).toBe(4)
  await page.keyboard.press('Delete')
  expect((await doc(page)).profiles.length).toBe(2)

  const box = (await page.getByTestId('viewport').boundingBox())!
  await page.mouse.click(box.x + 60, box.y + 60)
  await click(page, [0, 150, 10])
  const p = await at(page, [0, 150, 10])
  await page.mouse.click(p.x, p.y, { button: 'right' })
  await page.locator('.menu').getByRole('button', { name: '加調整腳' }).click()
  await page.mouse.click(p.x, p.y, { button: 'right' })
  await page.locator('.menu').getByRole('button', { name: '加端蓋' }).click()
  const d = await doc(page)
  expect(d.accessories.map((a: any) => a.type).sort()).toEqual(['endcap', 'foot'])
  expect(d.profiles[0].position[1]).toBe(50)
  await page.getByTestId('tab-bom').click()
  await expect(page.getByTestId('bom')).toContainText('調整腳')
  const wait = page.waitForEvent('download')
  await page.getByRole('button', { name: '匯出 JSON' }).click()
  expect((await wait).suggestedFilename()).toContain('BOM.json')
})

test('restores work auto-saved before the rename', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => {
    localStorage.clear()
    localStorage.setItem('alu-frame:autosave', JSON.stringify({
      format: 'alu-frame', version: 1, name: '舊暫存', autoConnect: true, joints: {}, accessories: [], panels: [], hardware: [],
      profiles: [{ id: 'p1', spec: '4040', length: 500, position: [0, 0, 0], quaternion: [0, 0, 0, 1] }],
    }))
    // 避免離開頁面時的自動暫存寫進新鍵，蓋掉要測的情境
    Storage.prototype.setItem = () => {}
  })
  await page.reload()
  await page.waitForFunction(() => (window as any).__alu?.store.getState().doc.profiles.length === 1)
  await expect(page.getByRole('img', { name: 'alula' })).toBeVisible()
})

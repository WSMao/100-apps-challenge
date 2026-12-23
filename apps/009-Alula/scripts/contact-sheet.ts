// 把多張截圖拼成一張，方便一次目視檢查: pnpm exec vite-node scripts/contact-sheet.ts -- out.png a.png b.png …
import { readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const [out, ...files] = process.argv.slice(2).filter((a) => a !== '--')
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 450 } })
const cells = files.map((f) => `<figure style="margin:0;position:relative;outline:1px solid red"><img style="width:720px;display:block" src="data:image/png;base64,${readFileSync(f).toString('base64')}"><figcaption style="position:absolute;left:200px;top:44px;background:#ff0;font:12px monospace">${f.split('/').pop()}</figcaption></figure>`)
await page.setContent(`<body style="margin:0;display:grid;grid-template-columns:720px 720px">${cells.join('')}</body>`)
await page.screenshot({ path: out, fullPage: true })
await browser.close()

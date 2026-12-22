/** `pnpm referee` 的進入點。 */
import { startReferee } from './referee'

const referee = await startReferee({
  port: Number(process.env.PORT ?? 8787),
  // 預設只聽本機；要讓別台機器直接連進來才設 HULE_SERVER_HOST。
  host: process.env.HULE_SERVER_HOST || undefined,
  delayMs: process.env.HULE_SERVER_DELAY ? Number(process.env.HULE_SERVER_DELAY) : undefined,
})
console.log(`裁判伺服器已啟動，連接埠 ${referee.port}`)

/** `pnpm referee` 的進入點。 */
import { startReferee } from './referee'

/** 沒設或不是正整數就用預設值。 */
function number(name: string) {
  const value = Number(process.env[name])
  return Number.isInteger(value) && value > 0 ? value : undefined
}

const referee = await startReferee({
  port: Number(process.env.PORT ?? 8787),
  // 預設只聽本機；要讓別台機器直接連進來才設 HULE_SERVER_HOST。
  host: process.env.HULE_SERVER_HOST || undefined,
  delayMs: number('HULE_SERVER_DELAY'),
  allowedOrigins: process.env.HULE_ALLOWED_ORIGINS?.split(',').map((origin) => origin.trim()).filter(Boolean),
  trustProxy: process.env.HULE_TRUST_PROXY === '1',
  maxConnectionsPerIp: number('HULE_CONNECTIONS_PER_IP'),
  maxRoomsPerIp: number('HULE_ROOMS_PER_IP'),
  failedJoins: number('HULE_FAILED_JOINS_PER_IP')
    ? { max: number('HULE_FAILED_JOINS_PER_IP')!, windowMs: 10 * 60_000 }
    : undefined,
})
console.log(`裁判伺服器已啟動，連接埠 ${referee.port}`)

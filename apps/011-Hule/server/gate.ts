/** 連線層的防護：誰能連、送多快、猜錯幾次，以及死掉或塞住的連線怎麼回收。 */
import type { IncomingMessage } from 'node:http'
import type { WebSocket, WebSocketServer } from 'ws'

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * 只有瀏覽器會帶 Origin，沒帶的放行。瀏覽器則限本機頁面、與伺服器同一網址的頁面
 *（含原樣轉送 Host 的反向代理），或明確列出的來源。
 */
export function originAllowed({ headers }: IncomingMessage, allowed: readonly string[]): boolean {
  const { origin, host } = headers
  if (origin === undefined || allowed.includes(origin)) return true
  try {
    const url = new URL(origin)
    return LOOPBACK.has(url.hostname) || url.host === host
  } catch {
    return false
  }
}

/** 反向代理後面要信任它附上的最後一段 X-Forwarded-For，否則大家都像同一個位址。 */
export function clientAddress(request: IncomingMessage, trustProxy: boolean): string {
  const forwarded = trustProxy ? String(request.headers['x-forwarded-for'] ?? '').split(',').at(-1)!.trim() : ''
  return forwarded || (request.socket.remoteAddress ?? '')
}

/** 定時 ping；上一輪到現在沒回應的連線直接切掉。回傳停止函式。 */
export function startHeartbeat(server: WebSocketServer, ms: number): () => void {
  const silent = new WeakSet<WebSocket>()
  server.on('connection', (socket) => socket.on('pong', () => silent.delete(socket)))
  const timer = setInterval(() => {
    for (const socket of server.clients) {
      if (silent.has(socket)) socket.terminate()
      else {
        silent.add(socket)
        socket.ping()
      }
    }
  }, ms)
  return () => clearInterval(timer)
}

export interface MessageRate {
  /** 一口氣最多幾則。 */
  burst: number
  /** 之後每秒補回幾則。 */
  perSecond: number
}

/** 一條連線的 token bucket；回傳 false 表示這則超過了。 */
export function messageBudget({ burst, perSecond }: MessageRate): () => boolean {
  let tokens = burst
  let last = Date.now()
  return () => {
    const now = Date.now()
    tokens = Math.min(burst, tokens + ((now - last) / 1000) * perSecond)
    last = now
    if (tokens < 1) return false
    tokens -= 1
    return true
  }
}

export interface FailureLimit {
  max: number
  windowMs: number
}

/** 依來源位址累計失敗次數，換連線也算；第一次失敗起過了 windowMs 就歸零。 */
export function failureLimiter({ max, windowMs }: FailureLimit) {
  const entries = new Map<string, { count: number; timer: NodeJS.Timeout }>()
  return {
    blocked: (address: string) => (entries.get(address)?.count ?? 0) >= max,
    fail(address: string) {
      const entry = entries.get(address)
      if (entry) entry.count++
      else entries.set(address, { count: 1, timer: setTimeout(() => entries.delete(address), windowMs) })
    },
    close() {
      for (const { timer } of entries.values()) clearTimeout(timer)
      entries.clear()
    },
  }
}
export type FailureLimiter = ReturnType<typeof failureLimiter>

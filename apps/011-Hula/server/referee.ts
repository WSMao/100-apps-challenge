/** 裁判伺服器的連線層：收客戶端訊息，交給房間。 */
import type { IncomingMessage } from 'node:http'
import { WebSocketServer, type WebSocket } from 'ws'
import { CLOSE_REPLACED, type ClientMessage, type ErrorCode, type ServerMessage } from '../src/session/protocol'
import {
  clientAddress,
  failureLimiter,
  messageBudget,
  originAllowed,
  startHeartbeat,
  type FailureLimit,
  type FailureLimiter,
  type MessageRate,
} from './gate'
import { parseClientMessage } from './parse'
import { Lobby, type Client, type Membership, type RoomOptions } from './room'
import { newGame as shuffledGame, shuffledWall } from './shuffle'

export interface RefereeOptions {
  port: number
  /** 預設只聽本機；要對外開放須明確指定。 */
  host?: string
  /** 電腦出牌前的停頓。 */
  delayMs?: number
  /** 同時存在的房間上限。 */
  maxRooms?: number
  /** 離線多久內保留開打前的座位與房主身分。 */
  holdMs?: number
  /** 沒有任何真人連線的房間保留多久。 */
  graceMs?: number
  /** 多久 ping 一次客戶端。 */
  heartbeatMs?: number
  /** 同一個位址同時的連線數上限。 */
  maxConnectionsPerIp?: number
  /** 同一個位址開出、還存在的房間上限。 */
  maxRoomsPerIp?: number
  /** 每條連線的訊息速率（含 ping）。 */
  messageRate?: MessageRate
  /** 送不出去、堆在伺服器的資料超過這麼多位元組就切斷。 */
  maxBufferedBytes?: number
  /** 同一個位址在一段時間內可以猜錯幾次房號。 */
  failedJoins?: FailureLimit
  /** 本機與同網址之外，還允許哪些網頁來源連線。 */
  allowedOrigins?: readonly string[]
  /** 伺服器在反向代理後面時，用 X-Forwarded-For 辨認來源位址。 */
  trustProxy?: boolean
  /** 開局的方式；測試用固定牌局。 */
  newGame?: RoomOptions['newGame']
  /** 之後每一局的牌牆；測試用固定牌序。 */
  shuffleWall?: RoomOptions['shuffleWall']
}

/** 正常訊息都很短。 */
const MAX_PAYLOAD = 4096
/** 同一條連線猜錯房號這麼多次就切斷。 */
const MAX_FAILED_JOINS = 10

export interface Referee {
  port: number
  close: () => Promise<void>
}

export async function startReferee(options: RefereeOptions): Promise<Referee> {
  const { port, host = '127.0.0.1', maxRooms = 200, delayMs = 600, newGame = shuffledGame } = options
  const { holdMs = 30_000, graceMs = 5 * 60_000 } = options
  const { heartbeatMs = 30_000, maxConnectionsPerIp = 20, maxRoomsPerIp = 5 } = options
  const { allowedOrigins = [], trustProxy = false, shuffleWall = shuffledWall } = options
  const { messageRate = { burst: 60, perSecond: 20 }, maxBufferedBytes = 1024 * 1024 } = options
  const guesses = failureLimiter(options.failedJoins ?? { max: 30, windowMs: 10 * 60_000 })
  const lobby = new Lobby({ total: maxRooms, perOwner: maxRoomsPerIp }, { delayMs, holdMs, graceMs, newGame, shuffleWall })
  const server = new WebSocketServer({
    port,
    host,
    maxPayload: MAX_PAYLOAD,
    verifyClient: ({ req }: { req: IncomingMessage }) => originAllowed(req, allowedOrigins),
  })
  const connections = new Map<string, number>()
  server.on('connection', (socket, request) => {
    const address = clientAddress(request, trustProxy)
    const open = (connections.get(address) ?? 0) + 1
    if (open > maxConnectionsPerIp) {
      socket.on('error', () => {})
      return socket.close(1013)
    }
    connections.set(address, open)
    socket.on('close', () => {
      const left = connections.get(address)! - 1
      if (left > 0) connections.set(address, left)
      else connections.delete(address)
    })
    serve(socket, lobby, address, { guesses, messageRate, maxBufferedBytes })
  })
  const stopHeartbeat = startHeartbeat(server, heartbeatMs)
  await new Promise<void>((resolve, reject) => server.once('listening', resolve).once('error', reject))

  return {
    port: (server.address() as { port: number }).port,
    close: () =>
      new Promise<void>((resolve) => {
        stopHeartbeat()
        lobby.close()
        guesses.close()
        server.clients.forEach((socket) => socket.terminate())
        server.close(() => resolve())
      }),
  }
}

interface Guards {
  guesses: FailureLimiter
  messageRate: MessageRate
  maxBufferedBytes: number
}

function serve(socket: WebSocket, lobby: Lobby, address: string, guards: Guards) {
  const send = (message: ServerMessage) => {
    // 對方不收就不再往記憶體裡堆。
    if (socket.bufferedAmount > guards.maxBufferedBytes) return socket.terminate()
    socket.send(JSON.stringify(message))
  }
  const affordable = messageBudget(guards.messageRate)
  /** 超過速率就切斷；切斷中還陸續收到的一律不理。 */
  const admit = () => {
    if (socket.readyState !== socket.OPEN) return false
    if (affordable()) return true
    socket.close(1008)
    return false
  }
  const client: Client = { send, replaced: () => socket.close(CLOSE_REPLACED) }
  let membership: Membership | null = null
  let failedJoins = 0

  const enter = (message: Extract<ClientMessage, { type: 'create' | 'join' | 'resume' }>) => {
    if (membership) return send({ type: 'error', code: 'already-seated' })
    // 擋住的位址連猜對的房號也不放行，否則限制形同虛設。
    if (message.type === 'join' && guards.guesses.blocked(address)) {
      return send({ type: 'error', code: 'too-many-attempts' })
    }
    const result: Membership | ErrorCode =
      message.type === 'create'
        ? lobby.create(message.name, client, address)
        : message.type === 'join'
          ? lobby.join(message.code, message.name, client, message.token)
          : lobby.resume(message.code, message.token, client)
    if (typeof result !== 'string') {
      membership = result
      return
    }
    send({ type: 'error', code: result })
    if (message.type === 'join' && result === 'room-not-found') guards.guesses.fail(address)
    const guessed = result === 'room-not-found' || result === 'seat-lost'
    if (guessed && ++failedJoins >= MAX_FAILED_JOINS) socket.close(1008)
  }

  const handle = (message: ClientMessage) => {
    if (message.type === 'create' || message.type === 'join' || message.type === 'resume') return enter(message)
    if (!membership) return send({ type: 'error', code: 'not-seated' })
    const { room, seat } = membership
    // 座位已被別的連線接走。
    if (!room.holds(seat, client)) return
    if (message.type === 'leave') {
      lobby.leave(membership, client)
      membership = null
      return
    }
    if (message.type === 'emote') return room.emote(seat, message.emote)
    const error =
      message.type === 'start'
        ? room.start(seat)
        : message.type === 'settings'
          ? room.configure(seat, message.settings)
          : room.act(seat, message.action)
    if (error) send({ type: 'error', code: error })
  }

  // 超過大小上限等協定錯誤：ws 會自行斷線，這裡只是不讓它變成未捕捉的例外。
  socket.on('error', () => {})
  socket.on('ping', admit)
  socket.on('message', (data) => {
    if (!admit()) return
    const message = parseClientMessage(String(data))
    if (!message) return send({ type: 'error', code: 'bad-message' })
    try {
      handle(message)
    } catch (error) {
      // 一桌出問題不能拖垮整台伺服器。
      console.error(error)
    }
  })
  socket.on('close', () => {
    if (membership) lobby.disconnect(membership, client)
    membership = null
  })
}

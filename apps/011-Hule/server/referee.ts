/** 裁判伺服器的連線層：收客戶端訊息，交給房間。 */
import { WebSocketServer, type WebSocket } from 'ws'
import type { ClientMessage, ServerMessage } from '../src/session/protocol'
import { parseClientMessage } from './parse'
import { Lobby, type Membership, type RoomOptions } from './room'
import { newGame as shuffledGame } from './shuffle'

export interface RefereeOptions {
  port: number
  /** 預設只聽本機；要對外開放須明確指定。 */
  host?: string
  /** 電腦出牌前的停頓。 */
  delayMs?: number
  /** 同時存在的房間上限。 */
  maxRooms?: number
  /** 開局的方式；測試用固定牌局。 */
  newGame?: RoomOptions['newGame']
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
  const lobby = new Lobby(maxRooms, { delayMs, newGame })
  const server = new WebSocketServer({ port, host, maxPayload: MAX_PAYLOAD })
  server.on('connection', (socket) => serve(socket, lobby))
  await new Promise<void>((resolve, reject) => server.once('listening', resolve).once('error', reject))

  return {
    port: (server.address() as { port: number }).port,
    close: () =>
      new Promise<void>((resolve) => {
        server.clients.forEach((socket) => socket.terminate())
        server.close(() => resolve())
      }),
  }
}

function serve(socket: WebSocket, lobby: Lobby) {
  const send = (message: ServerMessage) => socket.send(JSON.stringify(message))
  let membership: Membership | null = null
  let failedJoins = 0

  const enter = (message: Extract<ClientMessage, { type: 'create' | 'join' }>) => {
    if (membership) return send({ type: 'error', code: 'already-seated' })
    const result =
      message.type === 'create' ? lobby.create(message.name, send) : lobby.join(message.code, message.name, send)
    if (typeof result !== 'string') {
      membership = result
      return
    }
    send({ type: 'error', code: result })
    if (result === 'room-not-found' && ++failedJoins >= MAX_FAILED_JOINS) socket.close(1008)
  }

  // 超過大小上限等協定錯誤：ws 會自行斷線，這裡只是不讓它變成未捕捉的例外。
  socket.on('error', () => {})
  socket.on('message', (data) => {
    const message = parseClientMessage(String(data))
    if (!message) return send({ type: 'error', code: 'bad-message' })
    if (message.type === 'create' || message.type === 'join') return enter(message)
    if (!membership) return send({ type: 'error', code: 'not-seated' })
    const { room, seat } = membership
    try {
      const error =
        message.type === 'start'
          ? room.start(seat)
          : message.type === 'settings'
            ? room.configure(seat, message.settings)
            : room.act(seat, message.action)
      if (error) send({ type: 'error', code: error })
    } catch (error) {
      // 一桌出問題不能拖垮整台伺服器。
      console.error(error)
    }
  })
  socket.on('close', () => {
    if (membership) lobby.leave(membership)
    membership = null
  })
}

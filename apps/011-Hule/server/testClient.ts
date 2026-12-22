/** 測試用：真實的 WebSocket 客戶端，依序收訊息。 */
import { WebSocket, type ClientOptions } from 'ws'
import type { ClientMessage, ServerMessage } from '../src/session/protocol'

export async function connect(port: number, options?: ClientOptions) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}`, options)
  const inbox: ServerMessage[] = []
  let wake = () => {}
  socket.on('message', (data) => {
    inbox.push(JSON.parse(String(data)) as ServerMessage)
    wake()
  })
  await new Promise<void>((resolve, reject) => socket.once('open', () => resolve()).once('error', reject))

  return {
    socket,
    send: (message: ClientMessage) => socket.send(JSON.stringify(message)),
    sendRaw: (data: string) => socket.send(data),
    /** 取出下一則指定種類的訊息；之前其他種類的丟掉。 */
    async next<T extends ServerMessage['type']>(type: T, where: (message: Extract<ServerMessage, { type: T }>) => boolean = () => true) {
      for (;;) {
        const message = inbox.shift()
        if (message?.type === type) {
          const found = message as Extract<ServerMessage, { type: T }>
          if (where(found)) return found
        }
        if (!message) await new Promise<void>((resolve) => (wake = resolve))
      }
    },
    close: () => socket.close(),
  }
}
export type TestClient = Awaited<ReturnType<typeof connect>>

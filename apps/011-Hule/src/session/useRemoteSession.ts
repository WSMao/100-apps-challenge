/** 遠端對戰：牌局在裁判伺服器上，這裡只送出意圖、收下自己看得到的狀態。 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Action } from '../engine'
import type { ClientMessage, ErrorCode, ServerMessage } from './protocol'
import type { TableSession } from './types'

export type RoomInfo = Extract<ServerMessage, { type: 'room' }>
type GameInfo = Extract<ServerMessage, { type: 'view' }>

/** 連不上、或入座後連線中斷。 */
export type ConnectionProblem = 'unreachable' | 'lost'

const serverUrl = () =>
  import.meta.env.VITE_SERVER_URL ??
  `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws`

export function useRemoteSession() {
  const [room, setRoom] = useState<RoomInfo | null>(null)
  const [game, setGame] = useState<GameInfo | null>(null)
  const [error, setError] = useState<ErrorCode | ConnectionProblem | null>(null)
  const socketRef = useRef<WebSocket | null>(null)

  useEffect(
    () => () => {
      const socket = socketRef.current
      socketRef.current = null
      socket?.close()
    },
    [],
  )

  const send = useCallback((message: ClientMessage) => {
    setError(null)
    const current = socketRef.current
    if (current?.readyState === WebSocket.OPEN) return current.send(JSON.stringify(message))
    // 正在連線中：不重複開第二條。
    if (current?.readyState === WebSocket.CONNECTING) return

    const socket = new WebSocket(serverUrl())
    socketRef.current = socket
    let seated = false
    socket.onopen = () => socket.send(JSON.stringify(message))
    socket.onmessage = ({ data }) => {
      const reply = JSON.parse(String(data)) as ServerMessage
      if (reply.type === 'room') setRoom(reply)
      else if (reply.type === 'view') setGame(reply)
      // 動作被拒通常只是畫面慢了一步，伺服器會接著送現況。
      else if (reply.code !== 'illegal-action') setError(reply.code)
      seated ||= reply.type !== 'error'
    }
    socket.onclose = () => {
      // 自己離開畫面時關的不用提示。
      if (socketRef.current !== socket) return
      socketRef.current = null
      setError((shown) => (seated ? 'lost' : (shown ?? 'unreachable')))
    }
  }, [])

  const act = useCallback((action: Action) => send({ type: 'action', action }), [send])

  // 倒數由裁判伺服器掌握，目前還沒有限時。
  const table: TableSession | null = game && { view: game.view, act, secondsLeft: null }

  return { room, game, table, error, send }
}

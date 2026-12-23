/** 遠端對戰：牌局在裁判伺服器上，這裡只送出意圖、收下自己看得到的狀態，斷線時接回原座位。 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Action, Seat } from '../engine'
import { startCountdown } from './countdown'
import type { EmoteId } from './emotes'
import { CLOSE_REPLACED, type ClientMessage, type ErrorCode, type ServerMessage } from './protocol'
import { backupToken, forgetSeat, loadSeat, saveSeat } from './seatStorage'
import { loadSettings, saveSettings, type TableSettings } from './settings'
import type { TableSession } from './types'

export type RoomInfo = Extract<ServerMessage, { type: 'room' }>
type GameInfo = Extract<ServerMessage, { type: 'view' }>

/** 連不上、入座後連線中斷、或座位被另一個分頁接走。 */
export type ConnectionProblem = 'unreachable' | 'lost' | 'replaced'

/** 斷線後自動重試的間隔；用完就等玩家自己按。 */
const RETRY_DELAYS = [500, 1000, 2000, 4000, 8000, 8000, 8000, 8000]
const EMOTE_SHOWN_MS = 3000

export type Emotes = Partial<Record<Seat, EmoteId>>

const serverUrl = () =>
  import.meta.env.VITE_SERVER_URL ??
  `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws`

/** 重新整理後要接回的座位；網址邀請的是別桌就不接。 */
function seatToResume() {
  const saved = loadSeat()
  const invited = new URLSearchParams(window.location.search).get('room')?.toUpperCase()
  return saved && (!invited || invited === saved.code) ? saved : null
}

export function useRemoteSession() {
  const [room, setRoom] = useState<RoomInfo | null>(null)
  const [game, setGame] = useState<GameInfo | null>(null)
  const [error, setError] = useState<ErrorCode | ConnectionProblem | null>(null)
  const [resuming, setResuming] = useState(() => seatToResume() !== null)
  const [emotes, setEmotes] = useState<Emotes>({})
  const socketRef = useRef<WebSocket | null>(null)
  /** 目前入座中的座位；斷線時靠它接回。 */
  const seatRef = useRef<{ code: string; token: string } | null>(null)
  /** 剛要求開新桌：入座後帶上自己上次的規則設定。 */
  const creating = useRef(false)
  const attempts = useRef(0)
  const retryTimer = useRef<number | undefined>(undefined)
  const emoteTimers = useRef(new Map<Seat, number>())

  const reset = useCallback(() => {
    seatRef.current = null
    setRoom(null)
    setGame(null)
    setResuming(false)
  }, [])

  const showEmote = useCallback((seat: Seat, emote: EmoteId) => {
    window.clearTimeout(emoteTimers.current.get(seat))
    setEmotes((shown) => ({ ...shown, [seat]: emote }))
    emoteTimers.current.set(
      seat,
      window.setTimeout(() => setEmotes((shown) => ({ ...shown, [seat]: undefined })), EMOTE_SHOWN_MS),
    )
  }, [])

  const connect = useCallback(
    function open(first: ClientMessage) {
      window.clearTimeout(retryTimer.current)
      const socket = new WebSocket(serverUrl())
      socketRef.current = socket
      socket.onopen = () => socket.send(JSON.stringify(first))
      socket.onmessage = ({ data }) => {
        if (socketRef.current !== socket) return
        const reply = JSON.parse(String(data)) as ServerMessage
        switch (reply.type) {
          case 'seated':
            seatRef.current = { code: reply.code, token: reply.token }
            saveSeat(seatRef.current)
            attempts.current = 0
            setError(null)
            if (creating.current) socket.send(JSON.stringify({ type: 'settings', settings: loadSettings() }))
            creating.current = false
            break
          case 'room':
            setResuming(false)
            setGame(null)
            setRoom(reply)
            break
          case 'view':
            setResuming(false)
            setGame(reply)
            break
          case 'emote':
            showEmote(reply.seat, reply.emote)
            break
          case 'error':
            // 動作被拒通常只是畫面慢了一步，伺服器會接著送現況。
            if (reply.code === 'illegal-action') break
            if (reply.code === 'seat-lost') {
              forgetSeat()
              reset()
            }
            setError(reply.code)
        }
      }
      socket.onclose = ({ code }) => {
        // 自己離開畫面時關的不用提示。
        if (socketRef.current !== socket) return
        socketRef.current = null
        const seat = seatRef.current
        if (code === CLOSE_REPLACED) return setError('replaced')
        if (!seat) {
          setResuming(false)
          return setError((shown) => shown ?? 'unreachable')
        }
        setError('lost')
        const delay = RETRY_DELAYS[attempts.current++]
        if (delay !== undefined) {
          retryTimer.current = window.setTimeout(() => open({ type: 'resume', ...seat }), delay)
        }
      }
    },
    [reset, showEmote],
  )

  useEffect(() => {
    const saved = seatToResume()
    // 晚一拍才連：開發模式會立刻卸載再掛載一次，避免開了又關。
    const start = window.setTimeout(() => {
      if (!saved) return
      seatRef.current = saved
      connect({ type: 'resume', ...saved })
    })
    const timers = emoteTimers.current
    return () => {
      window.clearTimeout(start)
      window.clearTimeout(retryTimer.current)
      timers.forEach((timer) => window.clearTimeout(timer))
      const socket = socketRef.current
      socketRef.current = null
      socket?.close()
    }
  }, [connect])

  const send = useCallback(
    (message: ClientMessage) => {
      if (message.type === 'create' || message.type === 'join') creating.current = message.type === 'create'
      const current = socketRef.current
      if (current?.readyState === WebSocket.OPEN) {
        setError(null)
        return current.send(JSON.stringify(message))
      }
      // 正在連線中：不重複開第二條。
      if (current?.readyState === WebSocket.CONNECTING) return
      // 只有開桌與入座能開新連線；入座中的其他操作等接回座位後再按。
      if (message.type !== 'create' && message.type !== 'join') return
      setError(null)
      reset()
      connect(message)
    },
    [connect, reset],
  )

  const act = useCallback((action: Action) => send({ type: 'action', action }), [send])
  const create = useCallback((name: string) => send({ type: 'create', name }), [send])
  const join = useCallback(
    (name: string, code: string) => send({ type: 'join', name, code, token: backupToken(code) }),
    [send],
  )
  const configure = useCallback(
    (settings: TableSettings) => {
      saveSettings(settings)
      send({ type: 'settings', settings })
    },
    [send],
  )
  const emote = useCallback((id: EmoteId) => send({ type: 'emote', emote: id }), [send])

  /** 自動重試用完後的手動重連。 */
  const reconnect = useCallback(() => {
    const seat = seatRef.current
    if (!seat || socketRef.current) return
    attempts.current = 0
    connect({ type: 'resume', ...seat })
  }, [connect])

  /** 主動離桌：座位交出去，之後不再接回。 */
  const leave = useCallback(() => {
    window.clearTimeout(retryTimer.current)
    forgetSeat()
    const socket = socketRef.current
    socketRef.current = null
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'leave' }))
    socket?.close()
    reset()
  }, [reset])

  const secondsLeft = useRemoteCountdown(game)
  const table: TableSession | null = game && { view: game.view, act, secondsLeft }

  return {
    room,
    game,
    table,
    error,
    resuming,
    emotes,
    create,
    join,
    configure,
    start: useCallback(() => send({ type: 'start' }), [send]),
    emote,
    reconnect,
    leave,
  }
}

/** 期限在伺服器上；這裡只從收到的秒數往下數給玩家看。 */
function useRemoteCountdown(game: GameInfo | null): number | null {
  const [tick, setTick] = useState<{ game: GameInfo; left: number } | null>(null)
  useEffect(() => {
    if (!game?.secondsLeft) return
    return startCountdown(game.secondsLeft, {
      onTick: (left) => setTick({ game, left }),
      onExpire: () => setTick({ game, left: 0 }),
    })
  }, [game])
  return game && tick?.game === game ? tick.left : (game?.secondsLeft ?? null)
}

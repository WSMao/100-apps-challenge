import { useState, type FormEvent } from 'react'
import { SEATS } from '../engine'
import { CODE_LENGTH, NAME_LIMIT } from '../session/protocol'
import { useRemoteSession, type RoomInfo } from '../session/useRemoteSession'
import { Table } from '../ui/Table'
import '../ui/match.css'
import '../ui/online.css'

const ERRORS: Record<string, string> = {
  'room-not-found': '找不到這個房號',
  'room-full': '這桌已經坐滿了',
  'already-started': '這桌已經開打了',
  'server-full': '目前開桌數已滿，請稍後再試',
  'bad-message': '暱稱或房號的格式不對',
  unreachable: '連不上伺服器，請稍後再試',
}

const NAME_KEY = 'hule.nickname'

function readName() {
  try {
    return localStorage.getItem(NAME_KEY) ?? ''
  } catch {
    return ''
  }
}

function saveName(name: string) {
  try {
    localStorage.setItem(NAME_KEY, name)
  } catch {
    // 存不了就下次再打一次。
  }
}

/** 朋友開桌：開桌或入座 → 等人 → 打牌。邀請連結是 `?room=房號#/online`。 */
export function OnlineScreen() {
  const { room, game, table, error, send } = useRemoteSession()

  if (error === 'lost') {
    return (
      <main className="setup">
        <h1>連線中斷</h1>
        <p role="alert">和伺服器的連線斷了，這個座位改由電腦代打。</p>
        <a href="#/">回首頁</a>
      </main>
    )
  }

  if (table && game) {
    return (
      <>
        <Table
          {...table}
          names={game.names}
          onRestart={game.view.seat === game.host ? () => send({ type: 'start' }) : undefined}
        />
        {game.waiting && (
          <p className="online-waiting" role="status">
            等其他玩家按下一局
          </p>
        )}
      </>
    )
  }

  const message = error && (ERRORS[error] ?? '發生錯誤，請重新整理')
  if (room) return <Lobby room={room} message={message} onStart={() => send({ type: 'start' })} />

  return (
    <Entry
      message={message}
      onCreate={(name) => send({ type: 'create', name })}
      onJoin={(name, code) => send({ type: 'join', name, code })}
    />
  )
}

function Entry(props: {
  message: string | null
  onCreate: (name: string) => void
  onJoin: (name: string, code: string) => void
}) {
  const [invited] = useState(() => new URLSearchParams(window.location.search).get('room') ?? '')
  const [name, setName] = useState(readName)
  const [code, setCode] = useState(invited.toUpperCase().slice(0, CODE_LENGTH))
  const nickname = name.trim()

  const join = (event: FormEvent) => {
    event.preventDefault()
    if (!nickname || code.length !== CODE_LENGTH) return
    saveName(nickname)
    props.onJoin(nickname, code)
  }
  const create = () => {
    saveName(nickname)
    props.onCreate(nickname)
  }

  return (
    <main className="setup online">
      <h1>朋友開桌</h1>
      <form onSubmit={join}>
        <label>
          暱稱
          <input value={name} maxLength={NAME_LIMIT} autoComplete="nickname" onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          房號
          <input
            value={code}
            maxLength={CODE_LENGTH}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setCode(e.target.value.toUpperCase().trim())}
          />
        </label>
        <button type="submit" disabled={!nickname || code.length !== CODE_LENGTH}>
          入座
        </button>
        {(!invited || props.message) && (
          <button type="button" disabled={!nickname} onClick={create}>
            開新桌
          </button>
        )}
      </form>
      {props.message && <p role="alert">{props.message}</p>}
      <a href="#/">回首頁</a>
    </main>
  )
}

function Lobby({ room, message, onStart }: { room: RoomInfo; message: string | null; onStart: () => void }) {
  const [copied, setCopied] = useState(false)
  const invite = `${window.location.origin}${window.location.pathname}?room=${room.code}#/online`
  const copy = () =>
    navigator.clipboard?.writeText(invite).then(
      () => setCopied(true),
      // 不給複製就讓玩家自己選取連結。
      () => {},
    )

  return (
    <main className="setup online">
      <h1>等待開打</h1>
      <section>
        <p>
          房號 <output className="online-code" aria-label="房號">{room.code}</output>
        </p>
        <div className="online-invite">
          <input aria-label="邀請連結" readOnly value={invite} onFocus={(e) => e.target.select()} />
          <button type="button" onClick={copy}>
            {copied ? '已複製' : '複製連結'}
          </button>
        </div>
        <ol aria-label="座位">
          {SEATS.map((seat) => (
            <li key={seat} className={room.seats[seat] ? undefined : 'empty'}>
              <span>{room.seats[seat] ?? '空位（開打後由電腦補上）'}</span>
              <span>
                {seat === room.seat && <b>你</b>}
                {seat === room.host && <b>房主</b>}
              </span>
            </li>
          ))}
        </ol>
        {room.seat === room.host ? (
          <button type="button" className="online-start" onClick={onStart}>
            開打
          </button>
        ) : (
          <p>等房主開打…</p>
        )}
      </section>
      {message && <p role="alert">{message}</p>}
      <a href="#/">回首頁</a>
    </main>
  )
}

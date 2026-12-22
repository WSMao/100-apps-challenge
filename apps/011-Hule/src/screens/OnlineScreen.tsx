import { useState, type FormEvent, type ReactNode } from 'react'
import { SEATS } from '../engine'
import { CODE_LENGTH, NAME_LIMIT, type ErrorCode } from '../session/protocol'
import type { TableSettings } from '../session/settings'
import { useRemoteSession, type ConnectionProblem, type RoomInfo } from '../session/useRemoteSession'
import { Emotes } from '../ui/Emotes'
import { RulesSummary } from '../ui/RulesSummary'
import { SettingsForm } from '../ui/SettingsForm'
import { Table } from '../ui/Table'
import '../ui/match.css'
import '../ui/online.css'

const ERRORS: Partial<Record<ErrorCode | ConnectionProblem, string>> = {
  'room-not-found': '找不到這個房號',
  'room-full': '這桌已經坐滿了',
  'already-started': '這桌已經開打了',
  'server-full': '目前開桌數已滿，請稍後再試',
  'bad-message': '暱稱或房號的格式不對',
  'too-many-rooms': '你開的桌太多了，請先離開舊的那桌',
  'seat-lost': '原本的座位已經不在了',
  'too-many-attempts': '房號打錯太多次了，請過幾分鐘再試',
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
  const session = useRemoteSession()
  const { room, game, table, error } = session

  if (error === 'replaced') {
    return (
      <Notice title="已在別處接手">
        <p role="alert">這個座位在另一個分頁或裝置接回去了。</p>
      </Notice>
    )
  }

  if (error === 'lost') {
    return (
      <Notice title="連線中斷">
        <p role="alert">和伺服器的連線斷了，正在接回原座位；這段時間由電腦代打。</p>
        <button type="button" onClick={session.reconnect}>
          重新連線
        </button>
      </Notice>
    )
  }

  if (table && game) {
    return (
      <>
        <Table
          {...table}
          names={game.names}
          onRestart={game.view.seat === game.host ? session.start : undefined}
          onLeave={session.leave}
        />
        <Emotes viewer={game.view.seat} shown={session.emotes} onSend={session.emote} />
        {game.waiting && (
          <p className="online-waiting" role="status">
            等其他玩家按下一局
          </p>
        )}
      </>
    )
  }

  const message = error && (ERRORS[error] ?? '發生錯誤，請重新整理')
  if (room) {
    return (
      <Lobby
        room={room}
        message={message}
        onStart={session.start}
        onConfigure={session.configure}
        onLeave={session.leave}
      />
    )
  }

  if (session.resuming) {
    return (
      <Notice title="朋友開桌">
        <p role="status">正在接回座位…</p>
      </Notice>
    )
  }

  return <Entry message={message} onCreate={session.create} onJoin={session.join} />
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="setup online">
      <h1>{title}</h1>
      {children}
      <a href="#/">回首頁</a>
    </main>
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

function Lobby(props: {
  room: RoomInfo
  message: string | null
  onStart: () => void
  onConfigure: (settings: TableSettings) => void
  onLeave: () => void
}) {
  const { room, message, onStart } = props
  const [copied, setCopied] = useState(false)
  const [editing, setEditing] = useState(false)
  const hosting = room.seat === room.host
  const invite = `${window.location.origin}${window.location.pathname}?room=${room.code}#/online`
  const copy = () =>
    navigator.clipboard?.writeText(invite).then(
      () => setCopied(true),
      // 不給複製就讓玩家自己選取連結。
      () => {},
    )

  if (editing && hosting) {
    return (
      <SettingsForm
        initial={room.settings}
        title="牌桌規則"
        submitLabel="套用規則"
        onCancel={() => setEditing(false)}
        onStart={(settings) => {
          props.onConfigure(settings)
          setEditing(false)
        }}
      />
    )
  }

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
        <RulesSummary settings={room.settings} />
        {hosting ? (
          <>
            <button type="button" className="online-secondary" onClick={() => setEditing(true)}>
              調整規則
            </button>
            <button type="button" className="online-start" onClick={onStart}>
              開打
            </button>
          </>
        ) : (
          <p>等房主開打…</p>
        )}
      </section>
      {message && <p role="alert">{message}</p>}
      <a href="#/" onClick={props.onLeave}>
        回首頁
      </a>
    </main>
  )
}

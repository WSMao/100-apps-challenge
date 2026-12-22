/** 房間與座位。裁判是唯一持有牌局的一方；送出去的一律是 viewFor 的結果。 */
import { randomInt } from 'node:crypto'
import { chooseAction } from '../src/ai'
import {
  applyAction,
  forcedAction,
  IllegalActionError,
  isMatchOver,
  SEATS,
  timeoutAction,
  viewFor,
  type Action,
  type GameState,
  type RuleSettings,
  type Seat,
} from '../src/engine'
import { startCountdown } from '../src/session/countdown'
import { decisionKey } from '../src/session/decision'
import { CODE_LENGTH, type ErrorCode, type ServerMessage } from '../src/session/protocol'
import { DEFAULT_SETTINGS, type TableSettings } from '../src/session/settings'
import { randomSeed } from './shuffle'

export type Send = (message: ServerMessage) => void

/** send 為 null 的座位由電腦打：開打時補的空位，或中途離線的真人。 */
interface Occupant {
  name: string
  send: Send | null
  computer: boolean
}

interface Clock {
  decision: string
  deadline: number
  stop: () => void
}

export interface Membership {
  room: Room
  seat: Seat
}

export interface RoomOptions {
  delayMs: number
  newGame: (rules: RuleSettings) => GameState
}

/** 不含容易看錯的 0/O、1/I。 */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const newCode = () => Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')

/** 計時器裡沒有人接例外；一桌出問題不能拖垮整台伺服器。 */
function guarded(run: () => void) {
  try {
    run()
  } catch (error) {
    console.error(error)
  }
}

export class Room {
  private readonly seats: (Occupant | null)[] = [null, null, null, null]
  private settings: TableSettings = DEFAULT_SETTINGS
  private host: Seat = 0
  private game: GameState | null = null
  /** 這局結束後已按下一局的座位。 */
  private readonly ready = new Set<Seat>()
  private timer: NodeJS.Timeout | undefined
  /** 各真人座位正在倒數的決定。 */
  private readonly clocks = new Map<Seat, Clock>()
  /** 有人按了下一局後，等其他人的期限。 */
  private stopNextHandClock: (() => void) | undefined

  constructor(
    readonly code: string,
    private readonly options: RoomOptions,
  ) {}

  get empty() {
    return this.seats.every((occupant) => !occupant?.send)
  }

  sit(name: string, send: Send): Membership | ErrorCode {
    if (this.game) return 'already-started'
    const seat = SEATS.find((s) => !this.seats[s])
    if (seat === undefined) return 'room-full'
    this.seats[seat] = { name, send, computer: false }
    this.broadcast()
    return { room: this, seat }
  }

  configure(seat: Seat, settings: TableSettings): ErrorCode | null {
    if (seat !== this.host) return 'not-host'
    if (this.game) return 'already-started'
    this.settings = settings
    this.broadcast()
    return null
  }

  /** 開打（或一將打完後再開一將），空位由電腦補上。 */
  start(seat: Seat): ErrorCode | null {
    if (seat !== this.host) return 'not-host'
    if (this.game && !(this.game.result && isMatchOver(this.game))) return 'already-started'
    for (const s of SEATS) this.seats[s] ??= { name: '電腦', send: null, computer: true }
    this.ready.clear()
    this.game = this.newGame()
    this.changed()
    return null
  }

  private newGame() {
    const { thinkSeconds: _, ...rules } = this.settings
    return this.options.newGame(rules)
  }

  act(seat: Seat, action: Action): ErrorCode | null {
    const { game } = this
    if (!game) return 'illegal-action'
    if (action.type === 'next-hand') {
      if (!game.result || isMatchOver(game)) return this.reject(seat)
      this.ready.add(seat)
      this.stopNextHandClock ??= startCountdown(this.settings.thinkSeconds, { onExpire: () => this.nextHand() })
      this.advanceWhenReady()
    } else {
      if (action.seat !== seat) return this.reject(seat)
      try {
        this.game = applyAction(game, action)
      } catch (error) {
        if (error instanceof IllegalActionError) return this.reject(seat)
        throw error
      }
    }
    this.changed()
    return null
  }

  leave(seat: Seat) {
    const occupant = this.seats[seat]!
    occupant.send = null
    if (!this.game) this.seats[seat] = null
    if (this.host === seat) this.host = SEATS.find((s) => this.seats[s]?.send) ?? 0
    if (this.empty) return this.stopTimers()
    this.advanceWhenReady()
    this.changed()
  }

  /** 客戶端的畫面可能落後，被拒絕時補送一次現況（在錯誤訊息之後）。 */
  private reject(seat: Seat): ErrorCode {
    queueMicrotask(() => this.tell(seat))
    return 'illegal-action'
  }

  private advanceWhenReady() {
    const { game } = this
    if (!game?.result || isMatchOver(game)) return
    if (SEATS.some((s) => this.seats[s]?.send && !this.ready.has(s))) return
    this.advance(game)
  }

  /** 等太久：不再等還沒按下一局的人。 */
  private nextHand() {
    guarded(() => {
      const { game } = this
      if (!game?.result || isMatchOver(game)) return
      this.advance(game)
      this.changed()
    })
  }

  private advance(game: GameState) {
    this.stopNextHandClock?.()
    this.stopNextHandClock = undefined
    this.ready.clear()
    this.game = applyAction({ ...game, rng: randomSeed() }, { type: 'next-hand' })
  }

  private changed() {
    this.arm()
    this.broadcast()
    this.schedule()
  }

  private stopTimers() {
    clearTimeout(this.timer)
    this.stopNextHandClock?.()
    this.stopNextHandClock = undefined
    for (const clock of this.clocks.values()) clock.stop()
    this.clocks.clear()
  }

  /** 真人的思考時間：決定沒變就繼續倒數（斷線重連也不會重算），到了由引擎代打。 */
  private arm() {
    const { game, settings } = this
    for (const seat of SEATS) {
      const decision = game && settings.thinkSeconds > 0 ? decisionKey(viewFor(game, seat)) : null
      const clock = this.clocks.get(seat)
      if (clock?.decision === decision) continue
      clock?.stop()
      this.clocks.delete(seat)
      if (decision === null || this.seats[seat]!.computer) continue
      const stop = startCountdown(settings.thinkSeconds, {
        onExpire: () => guarded(() => this.act(seat, timeoutAction(viewFor(this.game!, seat))!)),
      })
      this.clocks.set(seat, { decision, stop, deadline: Date.now() + settings.thinkSeconds * 1000 })
    }
  }

  /** 電腦座位的決定，以及宣告聽牌後的自動打牌，一次排一步。 */
  private schedule() {
    clearTimeout(this.timer)
    const { game } = this
    if (!game || game.result) return
    for (const seat of SEATS) {
      const view = viewFor(game, seat)
      const action = this.seats[seat]!.send ? forcedAction(view) : chooseAction(view)
      if (!action) continue
      this.timer = setTimeout(() => guarded(() => this.act(seat, action)), this.options.delayMs)
      return
    }
  }

  private broadcast() {
    for (const seat of SEATS) this.tell(seat)
  }

  private tell(seat: Seat) {
    const send = this.seats[seat]?.send
    if (!send) return
    const { code, host, game } = this
    if (!game) {
      return send({ type: 'room', code, seat, host, seats: this.seats.map((occupant) => occupant?.name ?? null), settings: this.settings })
    }
    const names = this.seats.map((o) => (o!.send || o!.computer ? o!.name : `${o!.name}（代打）`))
    const clock = this.clocks.get(seat)
    const secondsLeft = clock ? Math.max(0, Math.ceil((clock.deadline - Date.now()) / 1000)) : null
    send({ type: 'view', view: viewFor(game, seat), names, host, waiting: this.ready.has(seat), secondsLeft })
  }
}

export class Lobby {
  private readonly rooms = new Map<string, Room>()

  constructor(
    private readonly maxRooms: number,
    private readonly options: RoomOptions,
  ) {}

  create(name: string, send: Send): Membership | ErrorCode {
    if (this.rooms.size >= this.maxRooms) return 'server-full'
    let code = newCode()
    while (this.rooms.has(code)) code = newCode()
    const room = new Room(code, this.options)
    this.rooms.set(code, room)
    return room.sit(name, send)
  }

  join(code: string, name: string, send: Send): Membership | ErrorCode {
    return this.rooms.get(code)?.sit(name, send) ?? 'room-not-found'
  }

  leave({ room, seat }: Membership) {
    room.leave(seat)
    if (room.empty) this.rooms.delete(room.code)
  }
}

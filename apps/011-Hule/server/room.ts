/** 房間與座位。裁判是唯一持有牌局的一方；送出去的一律是 viewFor 的結果。 */
import { randomInt } from 'node:crypto'
import { chooseAction } from '../src/ai'
import {
  applyAction,
  DEFAULT_RULES,
  forcedAction,
  IllegalActionError,
  isMatchOver,
  SEATS,
  viewFor,
  type Action,
  type GameState,
  type RuleSettings,
  type Seat,
} from '../src/engine'
import { CODE_LENGTH, type ErrorCode, type ServerMessage } from '../src/session/protocol'
import { randomSeed } from './shuffle'

export type Send = (message: ServerMessage) => void

/** send 為 null 的座位由電腦打：開打時補的空位，或中途離線的真人。 */
interface Occupant {
  name: string
  send: Send | null
  computer: boolean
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

export class Room {
  private readonly seats: (Occupant | null)[] = [null, null, null, null]
  private readonly rules: RuleSettings = DEFAULT_RULES
  private host: Seat = 0
  private game: GameState | null = null
  /** 這局結束後已按下一局的座位。 */
  private readonly ready = new Set<Seat>()
  private timer: NodeJS.Timeout | undefined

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

  /** 開打（或一將打完後再開一將），空位由電腦補上。 */
  start(seat: Seat): ErrorCode | null {
    if (seat !== this.host) return 'not-host'
    if (this.game && !(this.game.result && isMatchOver(this.game))) return 'already-started'
    for (const s of SEATS) this.seats[s] ??= { name: '電腦', send: null, computer: true }
    this.ready.clear()
    this.game = this.options.newGame(this.rules)
    this.changed()
    return null
  }

  act(seat: Seat, action: Action): ErrorCode | null {
    const { game } = this
    if (!game) return 'illegal-action'
    if (action.type === 'next-hand') {
      if (!game.result || isMatchOver(game)) return this.reject(seat)
      this.ready.add(seat)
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
    if (this.empty) return clearTimeout(this.timer)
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
    this.ready.clear()
    this.game = applyAction({ ...game, rng: randomSeed() }, { type: 'next-hand' })
  }

  private changed() {
    this.broadcast()
    this.schedule()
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
      this.timer = setTimeout(() => {
        // 計時器裡沒有人接例外；一桌出問題不能拖垮整台伺服器。
        try {
          this.act(seat, action)
        } catch (error) {
          console.error(error)
        }
      }, this.options.delayMs)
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
      return send({ type: 'room', code, seat, host, seats: this.seats.map((occupant) => occupant?.name ?? null) })
    }
    const names = this.seats.map((o) => (o!.send || o!.computer ? o!.name : `${o!.name}（代打）`))
    send({ type: 'view', view: viewFor(game, seat), names, host, waiting: this.ready.has(seat) })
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

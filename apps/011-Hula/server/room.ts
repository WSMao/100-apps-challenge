/** 房間與座位。裁判是唯一持有牌局的一方；送出去的一律是 viewFor 的結果。 */
import { randomBytes, randomInt } from 'node:crypto'
import { chooseAction } from '../src/ai'
import {
  applyAction,
  dealNextHand,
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
  type Tile,
} from '../src/engine'
import { startCountdown } from '../src/session/countdown'
import { decisionKey } from '../src/session/decision'
import { EMOTE_GAP_MS, type EmoteId } from '../src/session/emotes'
import { CODE_LENGTH, type ErrorCode, type ServerMessage } from '../src/session/protocol'
import { DEFAULT_SETTINGS, type TableSettings } from '../src/session/settings'

/** 一條連線。replaced：座位被同一人從別處接回，這條該斷了。 */
export interface Client {
  send: (message: ServerMessage) => void
  replaced: () => void
}

interface Occupant {
  name: string
  computer: boolean
  /** null：電腦補的空位，或目前離線的真人。 */
  client: Client | null
  /** 接回座位的憑證；電腦與主動離開的人沒有。 */
  token: string | null
  /** 剛離線、還替他留著（開打前的座位、房主身分）。 */
  hold?: NodeJS.Timeout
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
  /** 離線多久內保留開打前的座位與房主身分。 */
  holdMs: number
  /** 沒有任何真人連線的房間保留多久。 */
  graceMs: number
  newGame: (rules: RuleSettings) => GameState
  /** 之後每一局的牌牆。 */
  shuffleWall: () => readonly Tile[]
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
  private readonly lastEmote = new Map<Seat, number>()
  /** 有人按了下一局後，等其他人的期限。 */
  private stopNextHandClock: (() => void) | undefined

  constructor(
    readonly code: string,
    private readonly options: RoomOptions,
    /** 座位保留到期等非連線事件造成的變動。 */
    private readonly onExpired: () => void,
  ) {}

  /** 沒有任何真人連線。 */
  get idle() {
    return this.seats.every((occupant) => !occupant?.client)
  }

  /** 沒有人回得來了。 */
  get abandoned() {
    return this.seats.every((occupant) => !occupant?.token)
  }

  /** client 是否仍是這個座位現在的連線。 */
  holds(seat: Seat, client: Client) {
    return this.seats[seat]?.client === client
  }

  sit(name: string, client: Client): Membership | ErrorCode {
    if (this.game) return 'already-started'
    const seat = SEATS.find((s) => !this.seats[s])
    if (seat === undefined) return 'room-full'
    const token = randomBytes(18).toString('base64url')
    this.seats[seat] = { name, computer: false, client, token }
    this.electHost()
    client.send({ type: 'seated', code: this.code, token })
    this.broadcast()
    return { room: this, seat }
  }

  /** 用憑證接回座位。onlyIfAway：座位還連著就不搶。 */
  resume(token: string, client: Client, onlyIfAway = false): Membership | null {
    const seat = SEATS.find((s) => this.seats[s]?.token === token)
    if (seat === undefined) return null
    const occupant = this.seats[seat]!
    if (occupant.client) {
      if (onlyIfAway) return null
      occupant.client.replaced()
    }
    clearTimeout(occupant.hold)
    occupant.hold = undefined
    occupant.client = client
    this.electHost()
    client.send({ type: 'seated', code: this.code, token })
    // 暫停期間該開的下一局，回來時補開。
    if (this.ready.size > 0) this.advanceWhenReady()
    this.changed()
    return { room: this, seat }
  }

  /** 連線斷了：座位留給本人，牌局中由電腦代打。 */
  disconnect(seat: Seat) {
    const occupant = this.seats[seat]!
    occupant.client = null
    occupant.hold = setTimeout(() => guarded(() => this.expire(seat)), this.options.holdMs)
    this.withdraw()
  }

  /** 主動離開：不再保留。 */
  leave(seat: Seat) {
    const occupant = this.seats[seat]!
    occupant.client = null
    occupant.token = null
    this.vacate(seat)
    this.withdraw()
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
    for (const s of SEATS) this.seats[s] ??= { name: '電腦', computer: true, client: null, token: null }
    this.ready.clear()
    const { thinkSeconds: _, ...rules } = this.settings
    this.game = this.options.newGame(rules)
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

  emote(seat: Seat, emote: EmoteId) {
    const now = Date.now()
    if (now - (this.lastEmote.get(seat) ?? 0) < EMOTE_GAP_MS) return
    this.lastEmote.set(seat, now)
    for (const occupant of this.seats) occupant?.client?.send({ type: 'emote', seat, emote })
  }

  /** 收掉房間前停掉所有計時器。 */
  close() {
    this.stopTimers()
    for (const occupant of this.seats) clearTimeout(occupant?.hold)
  }

  private expire(seat: Seat) {
    this.seats[seat]!.hold = undefined
    if (!this.game) this.vacate(seat)
    else this.electHost()
    this.broadcast()
    this.onExpired()
  }

  /** 開打前讓出座位；打到一半的座位留著給電腦。 */
  private vacate(seat: Seat) {
    clearTimeout(this.seats[seat]!.hold)
    if (!this.game) this.seats[seat] = null
    this.electHost()
  }

  /** 房主離開或保留到期才換人。 */
  private electHost() {
    const current = this.seats[this.host]
    if (current?.client || current?.hold) return
    this.host = SEATS.find((s) => this.seats[s]?.client) ?? this.host
  }

  /** 有人離線後的收尾。沒有真人在線時整桌暫停。 */
  private withdraw() {
    if (this.idle) return this.stopTimers()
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
    if (SEATS.some((s) => this.seats[s]?.client && !this.ready.has(s))) return
    this.advance(game)
  }

  /** 等太久：不再等還沒按下一局的人。 */
  private stopWaiting() {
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
    this.game = dealNextHand(game, this.options.shuffleWall())
  }

  private changed() {
    if (this.ready.size > 0) {
      this.stopNextHandClock ??= startCountdown(this.settings.thinkSeconds, { onExpire: () => this.stopWaiting() })
    }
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
    const { game } = this
    const seconds = this.settings.thinkSeconds
    for (const seat of SEATS) {
      const decision = game && seconds > 0 ? decisionKey(viewFor(game, seat)) : null
      const clock = this.clocks.get(seat)
      if (clock && clock.decision === decision) continue
      clock?.stop()
      this.clocks.delete(seat)
      if (decision === null || this.seats[seat]!.computer) continue
      const stop = startCountdown(seconds, {
        onExpire: () => guarded(() => this.act(seat, timeoutAction(viewFor(this.game!, seat))!)),
      })
      this.clocks.set(seat, { decision, stop, deadline: Date.now() + seconds * 1000 })
    }
  }

  /** 電腦與離線座位的決定，以及宣告聽牌後的自動打牌，一次排一步。 */
  private schedule() {
    clearTimeout(this.timer)
    const { game } = this
    if (!game || game.result) return
    for (const seat of SEATS) {
      const view = viewFor(game, seat)
      const action = this.seats[seat]!.client ? forcedAction(view) : chooseAction(view)
      if (!action) continue
      this.timer = setTimeout(() => guarded(() => this.act(seat, action)), this.options.delayMs)
      return
    }
  }

  private broadcast() {
    for (const seat of SEATS) this.tell(seat)
  }

  private tell(seat: Seat) {
    const client = this.seats[seat]?.client
    if (!client) return
    const { code, host, game, settings } = this
    if (!game) {
      const seats = this.seats.map((o) => (o ? (o.client ? o.name : `${o.name}（暫時離線）`) : null))
      return client.send({ type: 'room', code, seat, host, seats, settings })
    }
    const names = this.seats.map((o) => (o!.client || o!.computer ? o!.name : `${o!.name}（代打）`))
    const clock = this.clocks.get(seat)
    const secondsLeft = clock ? Math.max(0, Math.ceil((clock.deadline - Date.now()) / 1000)) : null
    client.send({ type: 'view', view: viewFor(game, seat), names, host, waiting: this.ready.has(seat), secondsLeft })
  }
}

export class Lobby {
  private readonly rooms = new Map<string, Room>()
  /** 等著逾期收掉的房間。 */
  private readonly expiries = new Map<Room, NodeJS.Timeout>()
  /** 每個房間是哪個位址開的。 */
  private readonly owners = new Map<Room, string>()

  constructor(
    private readonly limits: { total: number; perOwner: number },
    private readonly options: RoomOptions,
  ) {}

  create(name: string, client: Client, owner: string): Membership | ErrorCode {
    if (this.rooms.size >= this.limits.total) return 'server-full'
    if ([...this.owners.values()].filter((other) => other === owner).length >= this.limits.perOwner) {
      return 'too-many-rooms'
    }
    let code = newCode()
    while (this.rooms.has(code)) code = newCode()
    const room: Room = new Room(code, this.options, () => this.sweep(room))
    this.rooms.set(code, room)
    this.owners.set(room, owner)
    return room.sit(name, client)
  }

  join(code: string, name: string, client: Client, token?: string): Membership | ErrorCode {
    const room = this.rooms.get(code)
    if (!room) return 'room-not-found'
    const result = (token && room.resume(token, client, true)) || room.sit(name, client)
    this.sweep(room)
    return result
  }

  resume(code: string, token: string, client: Client): Membership | ErrorCode {
    const room = this.rooms.get(code)
    const result = room?.resume(token, client)
    if (!result) return 'seat-lost'
    this.sweep(room!)
    return result
  }

  disconnect({ room, seat }: Membership, client: Client) {
    if (!room.holds(seat, client)) return
    room.disconnect(seat)
    this.sweep(room)
  }

  leave({ room, seat }: Membership, client: Client) {
    if (!room.holds(seat, client)) return
    room.leave(seat)
    this.sweep(room)
  }

  close() {
    for (const room of this.rooms.values()) this.remove(room)
  }

  /** 沒人回得來就立刻收掉；只是暫時沒人則留一陣子。 */
  private sweep(room: Room) {
    clearTimeout(this.expiries.get(room))
    this.expiries.delete(room)
    if (!room.idle) return
    if (room.abandoned) return this.remove(room)
    this.expiries.set(
      room,
      setTimeout(() => this.remove(room), this.options.graceMs),
    )
  }

  private remove(room: Room) {
    clearTimeout(this.expiries.get(room))
    this.expiries.delete(room)
    room.close()
    this.rooms.delete(room.code)
    this.owners.delete(room)
  }
}

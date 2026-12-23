/** 瀏覽器與裁判伺服器之間的訊息（JSON）。客戶端只送意圖，只收自己座位看得到的東西。 */
import type { Action, Seat, SeatView } from '../engine'
import type { EmoteId } from './emotes'
import type { TableSettings } from './settings'

export const NAME_LIMIT = 12
export const CODE_LENGTH = 6
export const TOKEN_LIMIT = 64
/** 同一個座位從別處接回時，舊連線以這個代碼關閉。 */
export const CLOSE_REPLACED = 4000

export type ClientMessage =
  | { type: 'create'; name: string }
  /** 帶著憑證且該座位正離線時，接回原座位而不是另外入座。 */
  | { type: 'join'; code: string; name: string; token?: string }
  /** 重新整理或斷線後接回原座位。 */
  | { type: 'resume'; code: string; token: string }
  | { type: 'emote'; emote: EmoteId }
  /** 主動離開：放棄座位，憑證失效。 */
  | { type: 'leave' }
  /** 房主在開打前改牌局規則與思考時間。 */
  | { type: 'settings'; settings: TableSettings }
  /** 只有房主能開打；打完一將後再送一次即開下一將。 */
  | { type: 'start' }
  /** next-hand 表示「我看完了」，在座真人都送過才開下一局。 */
  | { type: 'action'; action: Action }

export type ErrorCode =
  | 'bad-message'
  | 'room-not-found'
  | 'room-full'
  | 'already-started'
  | 'already-seated'
  | 'not-seated'
  | 'not-host'
  | 'illegal-action'
  | 'server-full'
  | 'too-many-rooms'
  | 'too-many-attempts'
  | 'seat-lost'

export type ServerMessage =
  /** 入座成功。token 只給本人，用來接回這個座位。 */
  | { type: 'seated'; code: string; token: string }
  /** 開打前的座位表；seat 是收訊者自己的座位。 */
  | { type: 'room'; code: string; seat: Seat; host: Seat; seats: (string | null)[]; settings: TableSettings }
  /** 開打後收訊者看得到的牌局。waiting：自己已按下一局、在等其他人。 */
  | { type: 'view'; view: SeatView; names: string[]; host: Seat; waiting: boolean; secondsLeft: number | null }
  | { type: 'emote'; seat: Seat; emote: EmoteId }
  | { type: 'error'; code: ErrorCode }

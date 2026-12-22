/** 瀏覽器與裁判伺服器之間的訊息（JSON）。客戶端只送意圖，只收自己座位看得到的東西。 */
import type { Action, Seat, SeatView } from '../engine'
import type { TableSettings } from './settings'

export const NAME_LIMIT = 12
export const CODE_LENGTH = 6

export type ClientMessage =
  | { type: 'create'; name: string }
  | { type: 'join'; code: string; name: string }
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

export type ServerMessage =
  /** 開打前的座位表；seat 是收訊者自己的座位。 */
  | { type: 'room'; code: string; seat: Seat; host: Seat; seats: (string | null)[]; settings: TableSettings }
  /** 開打後收訊者看得到的牌局。waiting：自己已按下一局、在等其他人。 */
  | { type: 'view'; view: SeatView; names: string[]; host: Seat; waiting: boolean; secondsLeft: number | null }
  | { type: 'error'; code: ErrorCode }

/** 客戶端送來的一切都不可信：只放行形狀完全符合的訊息，並重建物件丟掉多餘欄位。 */
import { SEATS, TILE_KINDS, type Action, type Seat, type Tile } from '../src/engine'
import { isEmote } from '../src/session/emotes'
import { toSettings } from '../src/session/settings'
import { CODE_LENGTH, NAME_LIMIT, TOKEN_LIMIT, type ClientMessage } from '../src/session/protocol'

type Fields = Record<string, unknown>

const isObject = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value)
const isTile = (value: unknown): value is Tile => TILE_KINDS.includes(value as Tile)
const isSeat = (value: unknown): value is Seat => SEATS.includes(value as Seat)

function toName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.trim()
  const length = [...name].length
  return length >= 1 && length <= NAME_LIMIT && !/\p{C}/u.test(name) ? name : null
}

const toCode = (value: unknown) =>
  typeof value === 'string' && value.length === CODE_LENGTH ? value.toUpperCase() : null
const toToken = (value: unknown) =>
  typeof value === 'string' && value.length > 0 && value.length <= TOKEN_LIMIT ? value : null

function toAction(value: unknown): Action | null {
  if (!isObject(value)) return null
  const { type, seat, tile, using } = value
  if (type === 'next-hand') return { type }
  if (!isSeat(seat) || !isTile(tile)) return null
  switch (type) {
    case 'discard':
    case 'declare-ready':
    case 'hu':
    case 'kong':
    case 'pung':
    case 'pass':
      return { type, seat, tile }
    case 'chow':
      return Array.isArray(using) && using.length === 2 && using.every(isTile)
        ? { type, seat, tile, using: [using[0]!, using[1]!] }
        : null
    default:
      return null
  }
}

function toMessage(value: unknown): ClientMessage | null {
  if (!isObject(value)) return null
  switch (value.type) {
    case 'create': {
      const name = toName(value.name)
      return name === null ? null : { type: 'create', name }
    }
    case 'join': {
      const name = toName(value.name)
      const code = toCode(value.code)
      const token = toToken(value.token)
      if (name === null || code === null) return null
      return token === null ? { type: 'join', code, name } : { type: 'join', code, name, token }
    }
    case 'resume': {
      const code = toCode(value.code)
      const token = toToken(value.token)
      return code !== null && token !== null ? { type: 'resume', code, token } : null
    }
    case 'emote':
      return isEmote(value.emote) ? { type: 'emote', emote: value.emote } : null
    case 'leave':
      return { type: 'leave' }
    case 'settings':
      // 超出範圍的欄位由 toSettings 退回預設。
      return isObject(value.settings) ? { type: 'settings', settings: toSettings(value.settings) } : null
    case 'start':
      return { type: 'start' }
    case 'action': {
      const action = toAction(value.action)
      return action && { type: 'action', action }
    }
    default:
      return null
  }
}

export function parseClientMessage(raw: string): ClientMessage | null {
  try {
    return toMessage(JSON.parse(raw))
  } catch {
    return null
  }
}

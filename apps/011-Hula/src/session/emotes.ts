/** 牌桌上的快捷表情與短語。只能送清單裡的，伺服器不轉發任意文字。 */
export const EMOTES = {
  smile: '開心',
  cry: '哭哭',
  shock: '嚇到',
  angry: '生氣',
  hurry: '快一點啦',
  nice: '好牌！',
  oops: '哎呀',
  sorry: '不好意思',
  thanks: '謝謝',
  again: '再來一局',
} as const

export type EmoteId = keyof typeof EMOTES

export const isEmote = (value: unknown): value is EmoteId =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(EMOTES, value)

/** 同一座位兩次發送的最短間隔。 */
export const EMOTE_GAP_MS = 1500

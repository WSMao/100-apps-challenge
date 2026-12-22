/** 測試用：每一關每一步的正確操作（單元測試與 E2E 共用）。 */
export type Move =
  | { answer: string }
  /** 手牌點兩下打出；declare 先按「聽牌」。 */
  | { discard: string; declare?: boolean }
  /** 按動作按鈕；有多種組法時再按 option。 */
  | { call: string; option?: string }

export const SOLUTIONS: Record<string, Move[]> = {
  認牌: [{ answer: '五筒' }, { answer: '白板' }, { answer: '梅' }, { answer: '二萬三萬四萬' }],
  摸打: [{ discard: '北風' }, { discard: '西風' }],
  吃碰槓: [
    { call: '吃', option: '吃 一萬二萬三萬' },
    { call: '碰' },
    { call: '槓' },
    { answer: '不能吃，只能吃上家打的牌' },
  ],
  胡牌: [{ answer: '一萬二萬三萬五筒五筒五筒八條八條' }, { call: '胡' }, { call: '胡' }],
  聽牌: [{ answer: '一萬、四萬' }, { discard: '七萬', declare: true }, { answer: '摸到不能胡的牌就自動打出' }],
  台數: [{ answer: '4 台' }, { answer: '3 台' }, { answer: '5 台' }, { answer: '6 台' }, { answer: '160 分' }],
}

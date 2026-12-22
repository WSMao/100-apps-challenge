/** 開房時可調的規則。 */
export interface RuleSettings {
  /** 一炮多響：同一張牌可多家胡；關閉時只有放槍者下手最近的一家胡。 */
  multiWin: boolean
}

export const DEFAULT_RULES: RuleSettings = { multiWin: true }

/** 開房時可調的規則。 */
export interface RuleSettings {
  /** 一炮多響：同一張牌可多家胡；關閉時只有放槍者下手最近的一家胡。 */
  multiWin: boolean
  /** 花牌與風牌：見花見字（all），或只算正花與圈風門風（own）。 */
  flowerRule: 'all' | 'own'
  /** 每次胡牌的基本分。 */
  base: number
  /** 每台的分數。 */
  perTai: number
  /** 一將打幾圈（1 到 4）。 */
  rounds: number
}

export const DEFAULT_RULES: RuleSettings = { multiWin: true, flowerRule: 'all', base: 100, perTai: 20, rounds: 4 }

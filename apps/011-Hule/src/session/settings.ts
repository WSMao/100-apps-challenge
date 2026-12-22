/** 開局前的設定：牌局規則加思考時間，存在本機。 */
import { DEFAULT_RULES, type RuleSettings } from '../engine'

export interface TableSettings extends RuleSettings {
  /** 每次決定的思考秒數；0 代表不限時。 */
  thinkSeconds: number
}

export const DEFAULT_SETTINGS: TableSettings = { ...DEFAULT_RULES, thinkSeconds: 15 }

const KEY = 'hule.settings'

/** 各欄位可接受的範圍；設定表單與讀檔共用。 */
export const LIMITS = {
  base: { min: 0, max: 10000 },
  perTai: { min: 0, max: 1000 },
  rounds: { min: 1, max: 4 },
  thinkSeconds: { min: 0, max: 120 },
} as const

type Store = Pick<Storage, 'getItem' | 'setItem'>

/** 不合理的欄位各自退回預設。 */
export function toSettings(value: unknown): TableSettings {
  const input = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  const number = (key: keyof typeof LIMITS) => {
    const found = input[key]
    const { min, max } = LIMITS[key]
    return Number.isInteger(found) && (found as number) >= min && (found as number) <= max
      ? (found as number)
      : DEFAULT_SETTINGS[key]
  }
  return {
    base: number('base'),
    perTai: number('perTai'),
    rounds: number('rounds'),
    thinkSeconds: number('thinkSeconds'),
    multiWin: typeof input.multiWin === 'boolean' ? input.multiWin : DEFAULT_SETTINGS.multiWin,
    flowerRule: input.flowerRule === 'own' || input.flowerRule === 'all' ? input.flowerRule : DEFAULT_SETTINGS.flowerRule,
  }
}

export function loadSettings(store?: Store): TableSettings {
  try {
    return toSettings(JSON.parse((store ?? localStorage).getItem(KEY) ?? 'null'))
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function saveSettings(settings: TableSettings, store?: Store): void {
  try {
    ;(store ?? localStorage).setItem(KEY, JSON.stringify(settings))
  } catch {
    // 存不了（無痕模式等）就只用這一次。
  }
}

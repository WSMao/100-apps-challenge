import type { Tile, Wind } from '../engine'

export const NUMERALS = ['一', '二', '三', '四', '五', '六', '七', '八', '九']
const SUIT_NAMES = { m: '萬', p: '筒', s: '條' } as const
const HONOR_NAMES = { E: '東風', S: '南風', W: '西風', N: '北風', Z: '紅中', F: '青發', P: '白板' }

export const WIND_NAMES: Record<Wind, string> = { E: '東', S: '南', W: '西', N: '北' }

export function tileName(tile: Tile): string {
  if (tile.length === 1) return HONOR_NAMES[tile as keyof typeof HONOR_NAMES]
  return NUMERALS[Number(tile[1]) - 1] + SUIT_NAMES[tile[0] as keyof typeof SUIT_NAMES]
}

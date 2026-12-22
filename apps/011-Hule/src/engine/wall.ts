import type { Seat } from './seats'
import { TILE_KINDS, type Tile } from './tiles'

export const HAND_SIZE = 16
/** 牌牆剩下這麼多張時不再摸牌。 */
export const DEAD_WALL_SIZE = 16

/** 一副牌：34 種各 4 張（花牌尚未入牌）。 */
export const FULL_WALL: readonly Tile[] = TILE_KINDS.flatMap((tile) => [tile, tile, tile, tile])

export interface StackedDeal {
  dealer: Seat
  /** 依座位編號排列的四家起手牌，各 16 張。 */
  hands: readonly (readonly Tile[])[]
  /** 起手之後依序摸到的牌，第一張是莊家的第 17 張。 */
  draws?: readonly Tile[]
}

/** 排出指定的牌牆（固定牌局、測試與教學用），未指定的牌依理牌順序接在後面。 */
export function stackWall({ dealer, hands, draws = [] }: StackedDeal): Tile[] {
  const dealt = [0, 1, 2, 3].flatMap((i) => hands[(dealer + i) % 4]!)
  const used = [...dealt, ...draws]
  const rest = [...FULL_WALL]
  for (const tile of used) {
    const index = rest.indexOf(tile)
    if (index < 0) throw new Error(`牌數超過四張：${tile}`)
    rest.splice(index, 1)
  }
  return [...used, ...rest]
}

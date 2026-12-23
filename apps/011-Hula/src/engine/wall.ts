import type { Seat } from './seats'
import { FLOWERS, isFlower, TILE_KINDS, type Tile } from './tiles'

export const HAND_SIZE = 16
/** 牌牆剩下這麼多張時不再摸牌。 */
export const DEAD_WALL_SIZE = 16

/** 一副牌 144 張：34 種各 4 張，加 8 張花牌。 */
export const FULL_WALL: readonly Tile[] = [
  ...TILE_KINDS.flatMap((tile) => [tile, tile, tile, tile]),
  ...FLOWERS,
]

export interface StackedDeal {
  dealer: Seat
  /** 依座位編號排列的四家起手牌，各 16 張。 */
  hands: readonly (readonly Tile[])[]
  /** 起手之後依序摸到的牌，第一張是莊家的第 17 張。 */
  draws?: readonly Tile[]
  /** 補花時由牌尾依序摸到的牌。 */
  replacements?: readonly Tile[]
}

/**
 * 排出指定的牌牆（固定牌局、測試與教學用），未指定的牌依理牌順序接在後面。
 * 未指定的花牌藏在靠牌尾處，不會意外摸到。
 */
export function stackWall({ dealer, hands, draws = [], replacements = [] }: StackedDeal): Tile[] {
  const dealt = [0, 1, 2, 3].flatMap((i) => hands[(dealer + i) % 4]!)
  const front = [...dealt, ...draws]
  const rest = [...FULL_WALL]
  for (const tile of [...front, ...replacements]) {
    const index = rest.indexOf(tile)
    if (index < 0) throw new Error(`牌數超過上限：${tile}`)
    rest.splice(index, 1)
  }
  const plain = rest.filter((tile) => !isFlower(tile))
  const cut = plain.length - 6
  const tail = [...plain.slice(cut), ...[...replacements].reverse()]
  return [...front, ...plain.slice(0, cut), ...rest.filter(isFlower), ...tail]
}

/** 槓要由牌尾補牌；只剩保留的牌時不能槓。 */
export function canDrawReplacement(state: { wall: readonly Tile[] }): boolean {
  return state.wall.length > DEAD_WALL_SIZE
}

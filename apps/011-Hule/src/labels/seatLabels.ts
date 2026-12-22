import type { Seat } from '../engine'

/** 從觀看者的角度稱呼各座位；下家坐在右手邊。 */
export const POSITIONS = [
  { label: '你', area: 'bottom' },
  { label: '下家', area: 'right' },
  { label: '對家', area: 'top' },
  { label: '上家', area: 'left' },
] as const

export function positionOf(seat: Seat, viewer: Seat) {
  return POSITIONS[(seat - viewer + 4) % 4]!
}

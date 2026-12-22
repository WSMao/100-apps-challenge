import type { ReactNode } from 'react'
import { isFlower, type Tile } from '../engine'
import { FLOWER_NAMES, NUMERALS } from '../labels/tileName'

const GREEN = '#1d7a4f'
const RED = '#b3261e'
const BLUE = '#1f4e8c'
const INK = '#23303a'

/** 筒與條的排列座標（畫布 30×40）。 */
const LAYOUT: Record<number, [number, number][]> = {
  1: [[15, 20]],
  2: [[15, 11], [15, 29]],
  3: [[7, 9], [15, 20], [23, 31]],
  4: [[9, 11], [21, 11], [9, 29], [21, 29]],
  5: [[8, 9], [22, 9], [15, 20], [8, 31], [22, 31]],
  6: [[9, 8], [21, 8], [9, 21], [21, 21], [9, 32], [21, 32]],
  7: [[6, 7], [15, 10], [24, 13], [9, 23], [21, 23], [9, 33], [21, 33]],
  8: [[9, 6], [21, 6], [9, 15], [21, 15], [9, 25], [21, 25], [9, 34], [21, 34]],
  9: [[6, 8], [15, 8], [24, 8], [6, 20], [15, 20], [24, 20], [6, 32], [15, 32], [24, 32]],
}

function glyph(text: string, y: number, size: number, fill: string) {
  return (
    <text x="15" y={y} fontSize={size} fill={fill} textAnchor="middle" fontWeight="700">
      {text}
    </text>
  )
}

function dots(rank: number): ReactNode {
  const radius = rank === 1 ? 10 : rank < 4 ? 5.5 : rank < 7 ? 4.8 : 3.9
  return LAYOUT[rank]!.map(([x, y], i) => (
    <g key={i}>
      <circle cx={x} cy={y} r={radius} fill="none" stroke={i % 2 ? GREEN : BLUE} strokeWidth="1.8" />
      <circle cx={x} cy={y} r={radius / 3} fill={i % 2 ? BLUE : RED} />
    </g>
  ))
}

function bamboos(rank: number): ReactNode {
  const [width, height] = rank === 1 ? [8, 28] : rank < 4 ? [4.5, 12] : rank < 7 ? [4, 10] : [3.6, 8]
  return LAYOUT[rank]!.map(([x, y], i) => {
    const fill = rank === 5 && i === 2 ? RED : GREEN
    return (
      <g key={i}>
        <rect x={x - width / 2} y={y - height / 2} width={width} height={height} rx={width / 2} fill={fill} />
        <rect x={x - width / 2 - 0.5} y={y - 0.6} width={width + 1} height="1.2" fill="#fffdf6" />
      </g>
    )
  })
}

function face(tile: Tile): ReactNode {
  if (isFlower(tile)) return glyph(FLOWER_NAMES[tile], 28, 22, Number(tile[1]) <= 4 ? RED : GREEN)
  switch (tile) {
    case 'E':
    case 'S':
    case 'W':
    case 'N':
      return glyph({ E: '東', S: '南', W: '西', N: '北' }[tile], 28, 22, INK)
    case 'Z':
      return glyph('中', 28, 22, RED)
    case 'F':
      return glyph('發', 28, 22, GREEN)
    case 'P':
      return <rect x="6" y="8" width="18" height="24" rx="2" fill="none" stroke={BLUE} strokeWidth="2.4" />
  }
  const rank = Number(tile[1])
  if (tile[0] === 'p') return dots(rank)
  if (tile[0] === 's') return bamboos(rank)
  return (
    <>
      {glyph(NUMERALS[rank - 1]!, 17, 17, INK)}
      {glyph('萬', 35, 16, RED)}
    </>
  )
}

/** 原創牌面圖案。大小與牌身外觀由外層的 .tile 決定。 */
export function TileFace({ tile }: { tile: Tile }) {
  return (
    <svg viewBox="0 0 30 40" aria-hidden="true">
      {face(tile)}
    </svg>
  )
}

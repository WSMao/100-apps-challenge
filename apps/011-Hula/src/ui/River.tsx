import type { Tile } from '../engine'
import { TileFace } from './TileFace'
import { tileName } from '../labels/tileName'

interface RiverProps {
  label: string
  tiles: readonly Tile[]
  /** 最後一張是否為全桌最後打出的牌。 */
  markLast: boolean
  className: string
}

export function River({ label, tiles, markLast, className }: RiverProps) {
  return (
    <ul className={`river ${className}`} aria-label={`${label}的牌河`}>
      {tiles.map((tile, index) => {
        const last = markLast && index === tiles.length - 1
        return (
          <li
            key={index}
            className={`tile river-tile${last ? ' last' : ''}`}
            aria-label={last ? `${tileName(tile)}（最後打出）` : tileName(tile)}
          >
            <TileFace tile={tile} />
          </li>
        )
      })}
    </ul>
  )
}

import type { Flower } from '../engine'
import { TileFace } from './TileFace'
import { tileName } from '../labels/tileName'

export function Flowers({ label, flowers }: { label: string; flowers: readonly Flower[] }) {
  if (flowers.length === 0) return null
  return (
    <div className="flowers" role="img" aria-label={`${label}的花牌：${flowers.map(tileName).join('、')}`}>
      {flowers.map((flower) => (
        <span key={flower} className="tile small-tile">
          <TileFace tile={flower} />
        </span>
      ))}
    </div>
  )
}

import type { PublicMeld, Seat } from '../engine'
import { positionOf } from '../labels/seatLabels'
import { TileFace } from './TileFace'
import { tileName } from '../labels/tileName'

interface MeldsProps {
  label: string
  melds: readonly PublicMeld[]
  viewer: Seat
}

function describe(meld: PublicMeld, viewer: Seat) {
  if (meld.type === 'kong' && meld.kind === 'concealed') {
    return meld.tiles ? `暗槓：${meld.tiles.map(tileName).join('、')}` : '暗槓（未亮牌）'
  }
  const name = meld.type === 'kong' ? (meld.kind === 'added' ? '加槓' : '明槓') : meld.type === 'pung' ? '碰' : '吃'
  const source = `叫${positionOf(meld.from, viewer).label}的${tileName(meld.claimed)}`
  return `${name}：${meld.tiles.map(tileName).join('、')}（${source}）`
}

/** 暗槓蓋住兩端（自己的）或全部（別家的）；叫來的那張另外上色。 */
function faces(meld: PublicMeld) {
  if (meld.type === 'kong' && meld.kind === 'concealed') {
    return [0, 1, 2, 3].map((i) => ({ tile: i === 1 || i === 2 ? (meld.tiles?.[i] ?? null) : null, taken: false }))
  }
  const taken = meld.tiles.indexOf(meld.claimed)
  return meld.tiles.map((tile, i) => ({ tile, taken: i === taken }))
}

export function Melds({ label, melds, viewer }: MeldsProps) {
  if (melds.length === 0) return null
  return (
    <ul className="melds" aria-label={`${label}的副露`}>
      {melds.map((meld, index) => (
        <li key={index} className="meld" aria-label={describe(meld, viewer)}>
          {faces(meld).map(({ tile, taken }, i) =>
            tile ? (
              <span key={i} className={`tile small-tile${taken ? ' taken' : ''}`}>
                <TileFace tile={tile} />
              </span>
            ) : (
              <span key={i} className="face-down small-tile" />
            ),
          )}
        </li>
      ))}
    </ul>
  )
}

import { decomposeHand, sortTiles, type Meld, type Tile } from '../engine'
import { TileFace } from './TileFace'
import { tileName } from '../labels/tileName'

interface Group {
  kind: '順子' | '刻子' | '將眼'
  tiles: Tile[]
}

/** 胡牌型拆成五組面子（依理牌順序）加一對將眼。有多種拆法時取第一種。 */
function groupsOf(winning: readonly Tile[]): Group[] {
  const { melds, pair } = decomposeHand(winning)[0]!
  const order = sortTiles(melds.map((meld) => meld.tiles[0]))
  const byFirst = (a: Meld, b: Meld) => order.indexOf(a.tiles[0]) - order.indexOf(b.tiles[0])
  return [
    ...[...melds].sort(byFirst).map((meld): Group => ({ kind: meld.type === 'chow' ? '順子' : '刻子', tiles: meld.tiles })),
    { kind: '將眼', tiles: [pair, pair] },
  ]
}

/** 聽牌手牌進了 wait 之後怎麼組成胡牌；胡的那張另外標示。 */
export function WaitDiagram({ tiles, wait }: { tiles: readonly Tile[]; wait: Tile }) {
  const groups = groupsOf([...tiles, wait])
  const winningGroup = groups.findIndex((group) => group.tiles.includes(wait))
  const winningIndex = groups[winningGroup]!.tiles.indexOf(wait)

  return (
    <figure className="wait-diagram" aria-label={`聽 ${tileName(wait)} 的胡法`}>
      <figcaption>聽 {tileName(wait)}</figcaption>
      <div className="wait-groups">
        {groups.map((group, g) => (
          <div
            key={g}
            className="wait-group"
            role="group"
            aria-label={`${group.kind} ${group.tiles.map(tileName).join('')}`}
          >
            <div>
              {group.tiles.map((tile, i) => {
                const winning = g === winningGroup && i === winningIndex
                return (
                  <span
                    key={i}
                    className={`tile${winning ? ' winning' : ''}`}
                    role="img"
                    aria-label={`${tileName(tile)}${winning ? '（胡的牌）' : ''}`}
                  >
                    <TileFace tile={tile} />
                  </span>
                )
              })}
            </div>
            <small aria-hidden="true">{group.kind}</small>
          </div>
        ))}
      </div>
    </figure>
  )
}

import { DEAD_WALL_SIZE, dealerStays, type Action, type SeatView, type Winner } from '../engine'
import { Flowers } from './Flowers'
import { Melds } from './Melds'
import { positionOf } from './seatLabels'
import { TileFace } from './TileFace'
import { tileName } from './tileName'

/** 一局結束的結果；台數與分數之後在胡牌者下方加入。 */
export function ResultDialog({ view, act }: { view: SeatView; act: (action: Action) => void }) {
  const result = view.result!
  const label = (seat: Winner['seat']) => positionOf(seat, view.seat).label
  const title = result.type === 'draw' ? '流局' : '胡牌'
  return (
    <div className="overlay">
      <div className="dialog" role="dialog" aria-label={title}>
        <h2>{title}</h2>
        {result.type === 'draw' ? (
          <p>牌牆剩 {DEAD_WALL_SIZE} 張仍無人胡牌。</p>
        ) : (
          <>
            <p>
              {result.from === null
                ? `${label(result.winners[0]!.seat)}自摸`
                : `${result.winners.map((w) => label(w.seat)).join('、')}${
                    result.robbingKong
                      ? `搶槓胡（${label(result.from)}加槓）`
                      : `胡牌（${label(result.from)}放槍）`
                  }`}
            </p>
            {result.winners.map((winner) => {
              const winning = winner.hand.indexOf(result.tile)
              return (
                <div key={winner.seat} className="winner">
                  <span>{label(winner.seat)}</span>
                  <Melds label={label(winner.seat)} melds={winner.melds} viewer={view.seat} />
                  <ul aria-label={`${label(winner.seat)}的胡牌手牌`}>
                    {winner.hand.map((tile, index) => (
                      <li
                        key={index}
                        className={`tile small-tile${index === winning ? ' winning' : ''}`}
                        aria-label={index === winning ? `${tileName(tile)}（胡的牌）` : tileName(tile)}
                      >
                        <TileFace tile={tile} />
                      </li>
                    ))}
                  </ul>
                  <Flowers label={label(winner.seat)} flowers={view.players[winner.seat]!.flowers} />
                </div>
              )
            })}
          </>
        )}
        <button type="button" autoFocus onClick={() => act({ type: 'next-hand' })}>
          下一局{dealerStays(result, view.dealer) ? '（莊家連莊）' : ''}
        </button>
      </div>
    </div>
  )
}

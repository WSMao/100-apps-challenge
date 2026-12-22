import { useState } from 'react'
import { DEAD_WALL_SIZE, dealerStays, isWinningHand, type Action, type SeatView, type Winner } from '../engine'
import { Flowers } from './Flowers'
import { MatchSummary } from './MatchSummary'
import { Melds } from './Melds'
import { positionOf } from '../labels/seatLabels'
import { TileFace } from './TileFace'
import { tileName } from '../labels/tileName'

const signed = (delta: number) => (delta > 0 ? `+${delta}` : `${delta}`)

/** 一位胡牌者的每一項台數；莊家台另列，只算在與莊家之間。 */
function Tally({ winner, label }: { winner: Winner; label: string }) {
  return (
    <div className="tally">
      <ul aria-label={`${label}的台數`}>
        {winner.score.items.map((item) => (
          <li key={item.name}>
            <span>{item.name}</span>
            <b>{item.tai} 台</b>
          </li>
        ))}
      </ul>
      <strong>牌型 {winner.score.tai} 台</strong>
      {winner.dealerItems.length > 0 && (
        <span>與莊家之間另加：{winner.dealerItems.map((item) => `${item.name} ${item.tai} 台`).join('、')}</span>
      )}
    </div>
  )
}

/** 四家這局的增減與累計分數。 */
function Scores({ view, deltas }: { view: SeatView; deltas: readonly number[] }) {
  return (
    <table className="scores" aria-label="分數增減">
      <thead>
        <tr>
          <th />
          <th scope="col">這局</th>
          <th scope="col">累計</th>
        </tr>
      </thead>
      <tbody>
        {view.players.map(({ seat, score }) => (
          <tr key={seat}>
            <th scope="row">{positionOf(seat, view.seat).label}</th>
            <td className={deltas[seat]! > 0 ? 'gain' : deltas[seat]! < 0 ? 'loss' : undefined}>
              {signed(deltas[seat]!)}
            </td>
            <td>{score}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** 一局結束的結果。 */
export function ResultDialog({
  view,
  act,
  onRestart,
}: {
  view: SeatView
  act: (action: Action) => void
  onRestart?: () => void
}) {
  const [ranking, setRanking] = useState(false)
  if (ranking) return <MatchSummary view={view} onRestart={onRestart} />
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
                ? `${label(result.winners[0]!.seat)}${
                    result.winners[0]!.score.items.some((item) => item.name === '八仙過海') ? '八仙過海' : '自摸'
                  }`
                : `${result.winners.map((w) => label(w.seat)).join('、')}${
                    result.robbingKong
                      ? `搶槓胡（${label(result.from)}加槓）`
                      : `胡牌（${label(result.from)}放槍）`
                  }`}
            </p>
            {result.winners.map((winner) => {
              // 八仙過海的手牌不一定成牌型，那就沒有「胡的那張」。
              const winning = isWinningHand(winner.hand) ? winner.hand.indexOf(result.tile) : -1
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
                  <Tally winner={winner} label={label(winner.seat)} />
                </div>
              )
            })}
            <Scores view={view} deltas={result.deltas} />
          </>
        )}
        {view.matchOver ? (
          <button type="button" autoFocus onClick={() => setRanking(true)}>
            看最後名次
          </button>
        ) : (
          <button type="button" autoFocus onClick={() => act({ type: 'next-hand' })}>
            下一局{dealerStays(result, view.dealer) ? '（莊家連莊）' : ''}
          </button>
        )}
      </div>
    </div>
  )
}

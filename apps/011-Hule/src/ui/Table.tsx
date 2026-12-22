import type { Action, SeatView } from '../engine'
import { Hand } from './Hand'
import { PlayerBadge } from './PlayerBadge'
import { ResultDialog } from './ResultDialog'
import { River } from './River'
import { RotateHint } from './RotateHint'
import { positionOf } from './seatLabels'
import { WIND_NAMES } from './tileName'
import './table.css'

interface TableProps {
  view: SeatView
  act: (action: Action) => void
}

/** 牌桌畫面：只吃座位可見狀態、只送出動作，單機與遠端共用。 */
export function Table({ view, act }: TableProps) {
  return (
    <main className="table">
      {view.players.map((player) => {
        const { label, area } = positionOf(player.seat, view.seat)
        const mine = player.seat === view.seat
        return (
          <section key={player.seat} className={`seat seat-${area}`} aria-label={label}>
            <PlayerBadge
              player={player}
              label={label}
              dealer={player.seat === view.dealer}
              active={player.seat === view.turn && !view.result}
            />
            {mine ? (
              <Hand key={view.dealerStreak} view={view} act={act} />
            ) : (
              <div className="backs" role="img" aria-label={`${label}手牌 ${player.handCount} 張`}>
                {Array.from({ length: player.handCount }, (_, i) => (
                  <span key={i} className="back" />
                ))}
              </div>
            )}
          </section>
        )
      })}

      <div className="center">
        {view.players.map((player) => {
          const { label, area } = positionOf(player.seat, view.seat)
          return (
            <River
              key={player.seat}
              label={label}
              tiles={player.river}
              markLast={view.lastDiscard?.seat === player.seat}
              className={`river-${area}`}
            />
          )
        })}
        <div className="info">
          <strong>{WIND_NAMES[view.roundWind]}風圈</strong>
          {view.dealerStreak > 0 && <span>連莊 {view.dealerStreak}</span>}
          <span>剩 {view.wallRemaining} 張</span>
        </div>
      </div>

      {view.result && <ResultDialog result={view.result} act={act} />}
      <RotateHint />
    </main>
  )
}

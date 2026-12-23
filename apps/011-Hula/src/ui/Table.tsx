import type { Action, SeatView } from '../engine'
import { useTableSound } from '../sound/useTableSound'
import { useRecordHands } from '../stats/useRecordHands'
import { Flowers } from './Flowers'
import { Melds } from './Melds'
import { MySeat } from './MySeat'
import { PlayerBadge } from './PlayerBadge'
import { ResultDialog } from './ResultDialog'
import { River } from './River'
import { RotateHint } from './RotateHint'
import { positionOf } from '../labels/seatLabels'
import { TableToolbar } from './TableToolbar'
import { TileFace } from './TileFace'
import { tileName, WIND_NAMES } from '../labels/tileName'
import './match.css'
import './table.css'

interface TableProps {
  view: SeatView
  act: (action: Action) => void
  /** 自己這次決定剩下的秒數。 */
  secondsLeft?: number | null
  /** 一將打完後再開一將。 */
  onRestart?: () => void
  /** 依座位編號的暱稱（遠端對戰）。 */
  names?: readonly string[]
  /** 確認離開、回首頁之前呼叫（連線牌桌退房用）。 */
  onLeave?: () => void
}

/** 牌桌畫面：只吃座位可見狀態、只送出動作，單機與遠端共用。 */
export function Table({ view, act, secondsLeft, onRestart, onLeave, names }: TableProps) {
  const { muted, toggleMuted } = useTableSound(view)
  useRecordHands(view)
  return (
    <main className="table">
      {view.players.map((player) => {
        const { label, area } = positionOf(player.seat, view.seat)
        const mine = player.seat === view.seat
        return (
          <section key={player.seat} className={`seat seat-${area}`} aria-label={label}>
            <div className="head">
              <PlayerBadge
                player={player}
                label={label}
                name={mine ? undefined : names?.[player.seat]}
                dealer={player.seat === view.dealer}
                active={player.seat === view.turn && !view.result}
              />
              <Flowers label={label} flowers={player.flowers} />
              {!mine && <Melds label={label} melds={player.melds} viewer={view.seat} />}
              {mine && view.passedWin && !view.result && (
                <span className="passed">過水中：摸牌前不能胡別人打的牌</span>
              )}
            </div>
            {mine ? (
              <MySeat key={view.result ? 'over' : 'playing'} view={view} act={act} />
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
          {secondsLeft != null && (
            <span className="countdown" role="timer" aria-label="剩下思考時間">
              {secondsLeft} 秒
            </span>
          )}
          {view.robbing && (
            <span className="robbing" role="status">
              {positionOf(view.robbing.seat, view.seat).label}加槓
              <span className="tile small-tile" role="img" aria-label={`加槓的牌：${tileName(view.robbing.tile)}`}>
                <TileFace tile={view.robbing.tile} />
              </span>
            </span>
          )}
        </div>
      </div>

      {view.result && <ResultDialog view={view} act={act} onRestart={onRestart} />}
      <TableToolbar muted={muted} onToggleMuted={toggleMuted} onLeave={onLeave} />
      <RotateHint />
    </main>
  )
}

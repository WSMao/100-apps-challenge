import { standings, type SeatView } from '../engine'
import { positionOf } from '../labels/seatLabels'
import './match.css'

/** 一將打完的名次與總分。 */
export function MatchSummary({ view, onRestart }: { view: SeatView; onRestart?: () => void }) {
  const ranked = standings(view.players.map((player) => player.score))
  return (
    <div className="overlay">
      <div className="dialog" role="dialog" aria-label="一將結束">
        <h2>一將結束</h2>
        <table className="standings" aria-label="最後名次">
          <thead>
            <tr>
              <th scope="col">名次</th>
              <th scope="col">玩家</th>
              <th scope="col">總分</th>
            </tr>
          </thead>
          <tbody>
            {ranked.map(({ seat, score, rank }) => (
              <tr key={seat} className={seat === view.seat ? 'mine' : undefined}>
                <td>{rank}</td>
                <th scope="row">{positionOf(seat, view.seat).label}</th>
                <td>{score > 0 ? `+${score}` : score}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="summary-actions">
          {onRestart && (
            <button type="button" autoFocus onClick={onRestart}>
              再打一將
            </button>
          )}
          <a href="#/">回首頁</a>
        </div>
      </div>
    </div>
  )
}

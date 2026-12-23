import { useState } from 'react'
import { applyAction, viewFor, type Action } from '../engine'
import { Flowers } from '../ui/Flowers'
import { MySeat } from '../ui/MySeat'
import { River } from '../ui/River'
import { positionOf } from '../labels/seatLabels'
import { TileFace } from '../ui/TileFace'
import { tileName } from '../labels/tileName'
import { dealLesson, passOthers } from './deal'
import type { TableStep } from './lessons'

interface Props {
  step: TableStep
  locked: boolean
  /** 換值時收掉點選到一半的牌與選單。 */
  attempt: number
  onAnswer: (why: string | undefined) => void
}

export function TableStepView({ step, locked, attempt, onAnswer }: Props) {
  const [game, setGame] = useState(() => dealLesson(step.deal))
  const view = viewFor(game, 0)
  const me = view.players[0]!

  const act = (action: Action) => {
    const why = step.check(action)
    if (why === null) setGame(passOthers(applyAction(game, action)))
    onAnswer(why ?? undefined)
  }

  return (
    <div className="lesson-table">
      {view.lastDiscard && view.lastDiscard.seat !== 0 && (
        <p className="called">
          {positionOf(view.lastDiscard.seat, 0).label}打出
          <span className="tile lesson-tile" role="img" aria-label={tileName(view.lastDiscard.tile)}>
            <TileFace tile={view.lastDiscard.tile} />
          </span>
        </p>
      )}
      {view.result?.type === 'win' && (
        <ul className="tai-items" aria-label="這次胡牌的台數">
          {view.result.winners.flatMap((winner) =>
            [...winner.score.items, ...winner.dealerItems].map((item) => (
              <li key={item.name}>
                {item.name} {item.tai} 台
              </li>
            )),
          )}
        </ul>
      )}
      <Flowers label="你" flowers={me.flowers} />
      <River label="你" tiles={me.river} markLast={false} className="lesson-river" />
      <div className="seat-bottom">
        <MySeat key={attempt} view={locked ? { ...view, legalActions: [] } : view} act={act} />
      </div>
    </div>
  )
}

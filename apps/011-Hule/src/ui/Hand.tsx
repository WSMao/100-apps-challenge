import { useState } from 'react'
import type { Action, SeatView, Tile } from '../engine'
import { TileFace } from './TileFace'
import { tileName } from '../labels/tileName'

interface HandProps {
  view: SeatView
  act: (action: Action) => void
  /** 點兩下要做的動作。 */
  playing: 'discard' | 'declare-ready'
}

/** 自己的手牌：第一次點選取，再點同一張打出。剛摸到的牌分開放在右側。 */
export function Hand({ view, act, playing }: HandProps) {
  const [selected, setSelected] = useState<number | null>(null)
  const tiles = [...view.hand]
  if (view.drawn) {
    tiles.splice(tiles.indexOf(view.drawn), 1)
    tiles.push(view.drawn)
  }

  const discardOf = (tile: Tile) =>
    view.legalActions.find((action) => action.type === playing && action.tile === tile)

  const press = (index: number, action: Action) => {
    if (selected !== index) return setSelected(index)
    setSelected(null)
    act(action)
  }

  return (
    <div className="hand" role="group" aria-label="你的手牌">
      {tiles.map((tile, index) => {
        const action = discardOf(tile)
        const isDrawn = view.drawn !== null && index === tiles.length - 1
        return (
          <button
            key={index}
            type="button"
            className={`tile hand-tile${isDrawn ? ' drawn' : ''}`}
            aria-label={tileName(tile)}
            aria-pressed={selected === index}
            disabled={!action}
            onClick={() => action && press(index, action)}
          >
            <TileFace tile={tile} />
          </button>
        )
      })}
    </div>
  )
}

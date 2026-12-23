import type { Tile } from '../engine'
import { TileFace } from '../ui/TileFace'
import { tileName } from '../labels/tileName'
import type { ChoiceStep } from './lessons'

interface Props {
  step: ChoiceStep
  /** 有錯誤訊息或已答對時不能再選。 */
  locked: boolean
  onAnswer: (why: string | undefined) => void
}

export function ChoiceStepView({ step, locked, onAnswer }: Props) {
  return (
    <>
      {step.tiles && <TileRow label="題目的牌" tiles={step.tiles} />}
      {step.melds?.map((meld) => <TileRow key={meld.join()} label="副露" tiles={meld} />)}
      <div className="options">
      {step.options.map((option) => (
        <button
          key={option.label}
          type="button"
          aria-label={option.label}
          disabled={locked}
          onClick={() => onAnswer(option.why)}
        >
          {option.tiles
            ? option.tiles.map((tile, i) => (
                <span key={i} className="tile lesson-tile">
                  <TileFace tile={tile} />
                </span>
              ))
            : option.label}
        </button>
      ))}
      </div>
    </>
  )
}

function TileRow({ label, tiles }: { label: string; tiles: readonly Tile[] }) {
  return (
    <div className="tile-row" role="img" aria-label={`${label}：${tiles.map(tileName).join('、')}`}>
      {tiles.map((tile, i) => (
        <span key={i} className="tile lesson-tile">
          <TileFace tile={tile} />
        </span>
      ))}
    </div>
  )
}

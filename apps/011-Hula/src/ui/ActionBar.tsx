import { useState } from 'react'
import { sortTiles, type Action, type SeatView } from '../engine'
import { TileFace } from './TileFace'
import { tileName } from '../labels/tileName'

interface ActionBarProps {
  view: SeatView
  act: (action: Action) => void
  /** 正在挑宣告聽牌要打的牌。 */
  declaring: boolean
  setDeclaring: (declaring: boolean) => void
}

const CALLS = { hu: '胡', kong: '槓', pung: '碰', chow: '吃', pass: '過' } as const

type Call = Extract<Action, { type: keyof typeof CALLS }>

const isCall = (action: Action): action is Call => action.type in CALLS

/** 這個組法亮出來的牌：吃是整組順子，槓是那一種牌。 */
const optionTiles = (action: Call) =>
  action.type === 'chow' ? sortTiles([...action.using, action.tile]) : 'tile' in action ? [action.tile] : []

/** 手牌上方的動作按鈕，只列出現在能做的；同一種動作有多種組法時再點一次挑。 */
export function ActionBar({ view, act, declaring, setDeclaring }: ActionBarProps) {
  const [choosing, setChoosing] = useState<Call['type'] | null>(null)
  const calls = view.legalActions.filter(isCall)
  const types = [...new Set(calls.map((action) => action.type))]
  const options = calls.filter((action) => action.type === choosing)
  const canDeclare = view.legalActions.some((action) => action.type === 'declare-ready')

  const perform = (action: Action) => {
    setChoosing(null)
    act(action)
  }

  return (
    <div className="actions">
      {options.length > 1 && (
        <div className="choices">
          {options.map((action) => {
            const tiles = optionTiles(action)
            return (
              <button
                key={tiles.join()}
                type="button"
                aria-label={`${CALLS[action.type]} ${tiles.map(tileName).join('')}`}
                onClick={() => perform(action)}
              >
                {tiles.map((tile) => (
                  <span key={tile} className="tile small-tile">
                    <TileFace tile={tile} />
                  </span>
                ))}
              </button>
            )
          })}
        </div>
      )}
      {canDeclare && (
        <button type="button" onClick={() => setDeclaring(!declaring)}>
          {declaring ? '取消聽牌' : '聽牌'}
        </button>
      )}
      {types.map((type) => {
        const [first, ...others] = calls.filter((action) => action.type === type)
        return (
          <button
            key={type}
            type="button"
            className={`call-${type}`}
            aria-expanded={others.length > 0 ? choosing === type : undefined}
            onClick={() => (others.length > 0 ? setChoosing(choosing === type ? null : type) : perform(first!))}
          >
            {CALLS[type]}
          </button>
        )
      })}
    </div>
  )
}

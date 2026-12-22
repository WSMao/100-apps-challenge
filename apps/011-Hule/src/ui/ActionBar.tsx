import type { Action, SeatView } from '../engine'

interface ActionBarProps {
  view: SeatView
  act: (action: Action) => void
  /** 正在挑宣告聽牌要打的牌。 */
  declaring: boolean
  setDeclaring: (declaring: boolean) => void
}

const CALLS = { hu: '胡', pass: '過' } as const

/** 手牌上方的動作按鈕，只列出現在能做的。吃、碰、槓在 CALLS 加入。 */
export function ActionBar({ view, act, declaring, setDeclaring }: ActionBarProps) {
  const calls = view.legalActions.filter((action) => action.type === 'hu' || action.type === 'pass')
  const canDeclare = view.legalActions.some((action) => action.type === 'declare-ready')
  return (
    <div className="actions">
      {canDeclare && (
        <button type="button" onClick={() => setDeclaring(!declaring)}>
          {declaring ? '取消聽牌' : '聽牌'}
        </button>
      )}
      {calls.map((action) => (
        <button key={action.type} type="button" className={`call-${action.type}`} onClick={() => act(action)}>
          {CALLS[action.type]}
        </button>
      ))}
    </div>
  )
}

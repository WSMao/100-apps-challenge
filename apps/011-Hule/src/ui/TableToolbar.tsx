import { LeaveButton } from './LeaveButton'
import './toolbar.css'

/** 牌桌右上角的工具列。 */
export function TableToolbar(props: { muted: boolean; onToggleMuted: () => void; onLeave?: () => void }) {
  const { muted, onToggleMuted, onLeave } = props
  return (
    <div className="toolbar">
      <button type="button" aria-label="音效" aria-pressed={!muted} title={muted ? '開啟音效' : '靜音'} onClick={onToggleMuted}>
        <span aria-hidden="true">{muted ? '音效關' : '音效開'}</span>
      </button>
      <LeaveButton onLeave={onLeave} />
    </div>
  )
}

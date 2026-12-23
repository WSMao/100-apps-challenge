import { useState } from 'react'
import type { Action, SeatView } from '../engine'
import { ActionBar } from './ActionBar'
import { Hand } from './Hand'
import { Melds } from './Melds'

/** 自己座位的可操作部分：動作按鈕與手牌。 */
export function MySeat({ view, act }: { view: SeatView; act: (action: Action) => void }) {
  const [wantsReady, setWantsReady] = useState(false)
  const declaring = wantsReady && view.legalActions.some((action) => action.type === 'declare-ready')
  const { melds } = view.players[view.seat]!
  return (
    <>
      {/* 局面往前走就收起挑組法的選單。 */}
      <ActionBar
        key={`${view.turn}-${view.wallRemaining}-${melds.length}`}
        view={view}
        act={act}
        declaring={declaring}
        setDeclaring={setWantsReady}
      />
      <div className="hand-row">
        <Melds label="你" melds={melds} viewer={view.seat} />
        {/* 切換模式時清掉選取，避免下一下就打出。 */}
        <Hand key={String(declaring)} view={view} act={act} playing={declaring ? 'declare-ready' : 'discard'} />
      </div>
    </>
  )
}

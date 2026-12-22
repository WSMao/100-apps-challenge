import { useState } from 'react'
import type { Action, SeatView } from '../engine'
import { ActionBar } from './ActionBar'
import { Hand } from './Hand'

/** 自己座位的可操作部分：動作按鈕與手牌。 */
export function MySeat({ view, act }: { view: SeatView; act: (action: Action) => void }) {
  const [wantsReady, setWantsReady] = useState(false)
  const declaring = wantsReady && view.legalActions.some((action) => action.type === 'declare-ready')
  return (
    <>
      <ActionBar view={view} act={act} declaring={declaring} setDeclaring={setWantsReady} />
      {/* 切換模式時清掉選取，避免下一下就打出。 */}
      <Hand key={String(declaring)} view={view} act={act} playing={declaring ? 'declare-ready' : 'discard'} />
    </>
  )
}

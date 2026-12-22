import { useState } from 'react'
import { useLocalSession } from '../session/useLocalSession'
import { HintPanel } from '../ui/HintPanel'
import { Table } from '../ui/Table'
import { readOptions } from './PlayScreen'

/** 練習模式：單機對戰加上提示，任何人都沒有思考時間限制。網址參數同單機對戰。 */
export function PracticeScreen() {
  // 只取牌局需要的設定：單機對戰之後加的時限不帶進來。
  const [{ seed, delayMs, rules }] = useState(readOptions)
  const { view, act } = useLocalSession({ seed, delayMs, rules })
  return (
    <>
      <Table view={view} act={act} />
      <HintPanel view={view} />
    </>
  )
}

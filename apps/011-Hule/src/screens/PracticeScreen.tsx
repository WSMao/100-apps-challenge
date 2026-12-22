import { useState } from 'react'
import { useLocalSession } from '../session/useLocalSession'
import type { TableSettings } from '../session/settings'
import { HintPanel } from '../ui/HintPanel'
import { Table } from '../ui/Table'
import { readOptions } from './PlayScreen'

const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]!

/**
 * 練習模式：單機對戰加上提示，任何人都沒有思考時間限制。
 * 牌局設定沿用單機對戰存下的（網址參數相同），不經設定畫面直接開打。
 */
export function PracticeScreen() {
  const [options] = useState(readOptions)
  const [seed, setSeed] = useState(() => options.seed ?? randomSeed())
  return (
    <Practice
      key={seed}
      seed={seed}
      delayMs={options.delayMs}
      settings={options.settings}
      onRestart={() => setSeed(randomSeed())}
    />
  )
}

/** 一將；再開一將時重新掛載。 */
function Practice(props: { seed: number; delayMs: number; settings: TableSettings; onRestart: () => void }) {
  const { seed, delayMs, settings, onRestart } = props
  // 思考秒數不帶進牌局。
  const { thinkSeconds: _, ...rules } = settings
  const { view, act } = useLocalSession({ seed, delayMs, rules })
  return (
    <>
      <Table view={view} act={act} onRestart={onRestart} />
      <HintPanel view={view} />
    </>
  )
}

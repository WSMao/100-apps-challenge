import { useState } from 'react'
import { useLocalSession } from './session/useLocalSession'
import { Table } from './ui/Table'

/** 網址參數 ?seed= 重現牌局、?delay= 調整電腦出牌停頓（毫秒）、?multiWin=0 關閉一炮多響。 */
function readOptions() {
  const params = new URLSearchParams(window.location.search)
  const number = (key: string) => (params.has(key) ? Number(params.get(key)) : NaN)
  const seed = number('seed')
  const delay = number('delay')
  return {
    seed: Number.isFinite(seed) ? seed : crypto.getRandomValues(new Uint32Array(1))[0]!,
    delayMs: delay >= 0 ? delay : 600,
    rules: { multiWin: params.get('multiWin') !== '0' },
  }
}

export function App() {
  const [options] = useState(readOptions)
  const { view, act } = useLocalSession(options)
  return <Table view={view} act={act} />
}

import { useState } from 'react'
import { LEVELS } from '../ai'
import { DEFAULT_RULES } from '../engine'
import { useLocalSession } from '../session/useLocalSession'
import { LevelPicker } from '../ui/LevelPicker'
import { Table } from '../ui/Table'

/**
 * 網址參數 ?seed= 重現牌局、?delay= 調整電腦出牌停頓（毫秒）、?multiWin=0 關閉一炮多響、
 * ?level=easy|normal|hard 電腦難度、?base= 底、?perTai= 每台、?flowers=own 只算正花與圈風門風。
 */
function readOptions() {
  const params = new URLSearchParams(window.location.search)
  const number = (key: string) => (params.has(key) ? Number(params.get(key)) : NaN)
  const seed = number('seed')
  const delay = number('delay')
  const points = (key: string, fallback: number) => (number(key) >= 0 ? number(key) : fallback)
  return {
    seed: Number.isFinite(seed) ? seed : crypto.getRandomValues(new Uint32Array(1))[0]!,
    delayMs: delay >= 0 ? delay : 600,
    level: LEVELS.find((level) => level === params.get('level')) ?? 'normal',
    rules: {
      multiWin: params.get('multiWin') !== '0',
      flowerRule: params.get('flowers') === 'own' ? ('own' as const) : ('all' as const),
      base: points('base', DEFAULT_RULES.base),
      perTai: points('perTai', DEFAULT_RULES.perTai),
    },
  }
}

export function PlayScreen() {
  const [options] = useState(readOptions)
  const [level, setLevel] = useState(options.level)
  const { view, act } = useLocalSession({ ...options, level })
  return (
    <>
      <Table view={view} act={act} />
      <LevelPicker level={level} onChange={setLevel} />
    </>
  )
}

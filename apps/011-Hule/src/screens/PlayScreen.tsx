import { useState } from 'react'
import { randomSeed } from '../session/randomSeed'
import { useLocalSession } from '../session/useLocalSession'
import type { Level } from '../ai'
import { loadSettings, saveSettings, toSettings, type TableSettings } from '../session/settings'
import { LevelPicker, useLevel } from '../ui/LevelPicker'
import { SettingsForm } from '../ui/SettingsForm'
import { Table } from '../ui/Table'

/** 網址參數與它蓋掉的設定欄位。 */
const URL_SETTINGS = [
  ['base', 'base'],
  ['perTai', 'perTai'],
  ['rounds', 'rounds'],
  ['think', 'thinkSeconds'],
  ['multiWin', 'multiWin'],
  ['flowers', 'flowerRule'],
] as const

/** 要存下的設定：網址蓋過、玩家又沒改的欄位，保留原本存的值。 */
function toStore(chosen: TableSettings, { settings, overridden }: ReturnType<typeof readOptions>): TableSettings {
  const stored = loadSettings()
  const kept = overridden.filter((key) => chosen[key] === settings[key]).map((key) => [key, stored[key]])
  return { ...chosen, ...Object.fromEntries(kept) }
}

/**
 * 網址參數 ?seed= 重現牌局（略過設定畫面）、?delay= 調整電腦出牌停頓（毫秒）。
 * ?level=easy|normal|hard 電腦難度。其餘參數蓋過存下的設定：?multiWin=0 關閉一炮多響、?base= 底、?perTai= 每台、
 * ?flowers=own 只算正花與圈風門風、?rounds= 圈數、?think= 思考秒數（0 不限時）。
 */
export function readOptions() {
  const params = new URLSearchParams(window.location.search)
  const number = (key: string) => (params.has(key) ? Number(params.get(key)) : NaN)
  const seed = number('seed')
  const delay = number('delay')
  const stored = loadSettings()
  const override = (key: string, fallback: number) => (params.has(key) ? number(key) : fallback)
  const overridden = URL_SETTINGS.filter(([param]) => params.has(param)).map(([, key]) => key)
  const fromUrl = toSettings({
    base: override('base', stored.base),
    perTai: override('perTai', stored.perTai),
    rounds: override('rounds', stored.rounds),
    thinkSeconds: override('think', stored.thinkSeconds),
    multiWin: params.has('multiWin') ? params.get('multiWin') !== '0' : stored.multiWin,
    flowerRule: params.get('flowers') ?? stored.flowerRule,
  })
  return {
    seed: Number.isFinite(seed) ? seed : null,
    delayMs: delay >= 0 ? delay : 600,
    settings: fromUrl,
    overridden,
  }
}

export function PlayScreen() {
  const [options] = useState(readOptions)
  const [settings, setSettings] = useState(options.settings)
  const [level, setLevel] = useLevel()
  const [match, setMatch] = useState(() => (options.seed === null ? null : { seed: options.seed }))

  const start = (chosen: TableSettings) => {
    saveSettings(toStore(chosen, options))
    setSettings(chosen)
    setMatch({ seed: randomSeed() })
  }

  return (
    <>
      {match ? (
        <Match seed={match.seed} delayMs={options.delayMs} level={level} settings={settings} onRestart={() => setMatch(null)} />
      ) : (
        <SettingsForm initial={settings} onStart={start} />
      )}
      <LevelPicker level={level} onChange={setLevel} />
    </>
  )
}

/** 一將；結束後回設定畫面，下一將重新掛載。 */
function Match(props: { seed: number; delayMs: number; level: Level; settings: TableSettings; onRestart: () => void }) {
  const { seed, delayMs, level, settings, onRestart } = props
  const { thinkSeconds, ...rules } = settings
  const { view, act, secondsLeft } = useLocalSession({ seed, delayMs, level, rules, thinkSeconds })
  return <Table view={view} act={act} secondsLeft={secondsLeft} onRestart={onRestart} />
}

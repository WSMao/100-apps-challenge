import { useState } from 'react'
import { LEVELS, type Level } from '../ai'
import './level.css'

const LEVEL_NAMES: Record<Level, string> = { easy: '新手', normal: '一般', hard: '高手' }

const KEY = 'hule.level'

const asLevel = (value: string | null) => LEVELS.find((level) => level === value)

function initialLevel(): Level {
  const fromUrl = asLevel(new URLSearchParams(window.location.search).get('level'))
  try {
    return fromUrl ?? asLevel(localStorage.getItem(KEY)) ?? 'normal'
  } catch {
    return fromUrl ?? 'normal'
  }
}

/** 目前的難度：網址 ?level= 優先，其次上次選的（存在本機），預設一般。 */
export function useLevel(): [Level, (level: Level) => void] {
  const [level, setLevel] = useState(initialLevel)
  const choose = (chosen: Level) => {
    setLevel(chosen)
    try {
      localStorage.setItem(KEY, chosen)
    } catch {
      // 存不了（無痕模式等）就只用這一次。
    }
  }
  return [level, choose]
}

/** 畫面左上角的電腦難度選單；換了立刻生效。 */
export function LevelPicker({ level, onChange }: { level: Level; onChange: (level: Level) => void }) {
  return (
    <label className="level-picker">
      電腦
      <select aria-label="電腦難度" value={level} onChange={(event) => onChange(event.target.value as Level)}>
        {LEVELS.map((option) => (
          <option key={option} value={option}>
            {LEVEL_NAMES[option]}
          </option>
        ))}
      </select>
    </label>
  )
}

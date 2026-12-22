import { LEVELS, type Level } from '../ai'
import './level.css'

const LEVEL_NAMES: Record<Level, string> = { easy: '新手', normal: '一般', hard: '高手' }

/** 牌桌左上角的電腦難度選單；換了立刻生效。 */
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

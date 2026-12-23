import type { FormEvent } from 'react'
import { LIMITS, toSettings, type TableSettings } from '../session/settings'
import './match.css'

const THINK_CHOICES = [5, 10, 15, 30, 60, 0]

/** 開局前的規則與思考時間。給了 onCancel 代表嵌在別的畫面裡，左下角改成返回而不是回首頁。 */
export function SettingsForm({
  initial,
  onStart,
  title = '開局設定',
  submitLabel = '開始對戰',
  onCancel,
}: {
  initial: TableSettings
  onStart: (settings: TableSettings) => void
  title?: string
  submitLabel?: string
  onCancel?: () => void
}) {
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const number = (key: string) => (data.get(key) === '' ? null : Number(data.get(key)))
    onStart(
      toSettings({
        base: number('base'),
        perTai: number('perTai'),
        rounds: number('rounds'),
        thinkSeconds: number('thinkSeconds'),
        multiWin: data.has('multiWin'),
        flowerRule: data.get('flowerRule'),
      }),
    )
  }
  const thinkChoices = THINK_CHOICES.includes(initial.thinkSeconds)
    ? THINK_CHOICES
    : [initial.thinkSeconds, ...THINK_CHOICES]

  return (
    <main className="setup">
      <h1>{title}</h1>
      <form onSubmit={submit}>
        <label>
          底
          <input name="base" type="number" inputMode="numeric" required {...LIMITS.base} defaultValue={initial.base} />
        </label>
        <label>
          每台
          <input name="perTai" type="number" inputMode="numeric" required {...LIMITS.perTai} defaultValue={initial.perTai} />
        </label>
        <label>
          圈數
          <select name="rounds" defaultValue={initial.rounds}>
            <option value={1}>1 圈</option>
            <option value={2}>2 圈</option>
            <option value={3}>3 圈</option>
            <option value={4}>4 圈（一將）</option>
          </select>
        </label>
        <label>
          思考時間
          <select name="thinkSeconds" defaultValue={initial.thinkSeconds}>
            {thinkChoices.map((seconds) => (
              <option key={seconds} value={seconds}>
                {seconds === 0 ? '不限時' : `${seconds} 秒`}
              </option>
            ))}
          </select>
        </label>
        <label>
          花牌與風牌
          <select name="flowerRule" defaultValue={initial.flowerRule}>
            <option value="all">見花見字</option>
            <option value="own">只算正花與圈風門風</option>
          </select>
        </label>
        <label className="check">
          一炮多響
          <input name="multiWin" type="checkbox" defaultChecked={initial.multiWin} />
        </label>
        <button type="submit">{submitLabel}</button>
      </form>
      {onCancel ? (
        <button type="button" className="setup-cancel" onClick={onCancel}>
          返回
        </button>
      ) : (
        <a href="#/">回首頁</a>
      )}
    </main>
  )
}

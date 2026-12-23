import type { TableSettings } from '../session/settings'

/** 一行看完這桌的規則。 */
export function RulesSummary({ settings }: { settings: TableSettings }) {
  const { base, perTai, rounds, thinkSeconds, flowerRule, multiWin } = settings
  const items = [
    `底 ${base}`,
    `每台 ${perTai}`,
    `${rounds} 圈`,
    thinkSeconds > 0 ? `思考 ${thinkSeconds} 秒` : '不限時',
    flowerRule === 'all' ? '見花見字' : '只算正花與圈風門風',
    multiWin ? '一炮多響' : '一炮一家',
  ]
  return (
    <ul className="online-rules" aria-label="牌桌規則">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  )
}

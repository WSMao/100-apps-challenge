import { useState } from 'react'
import { loadStats } from '../stats/stats'
import './stats.css'

export function StatsScreen() {
  const [{ hands, wins, dealIns, maxTai }] = useState(loadStats)
  const rows = [
    ['局數', hands],
    ['胡牌', wins],
    ['放槍', dealIns],
    ['最大台數', `${maxTai} 台`],
  ] as const
  return (
    <main className="stats">
      <h1>戰績</h1>
      <dl>
        {rows.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p>{hands === 0 ? '打完第一局就會開始記錄。' : '只存在這台裝置。最大台數不含莊家台與連莊台。'}</p>
      <a href="#/">回首頁</a>
    </main>
  )
}

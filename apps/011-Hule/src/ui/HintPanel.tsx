import { useState } from 'react'
import type { DiscardOption, Prospect } from '../analysis/analyze'
import type { SeatView, Tile } from '../engine'
import { TileFace } from './TileFace'
import { tileName } from './tileName'
import { useAnalysis } from './useAnalysis'
import './hint.css'

/** 練習模式的提示：左上角的按鈕打開側邊面板，打牌時可以一直開著。 */
export function HintPanel({ view }: { view: SeatView }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <div className="practice-bar">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          提示
        </button>
        <span>練習模式・不限時</span>
      </div>
      {open && <Hints view={view} close={() => setOpen(false)} />}
    </>
  )
}

/** 面板開著才分析。 */
function Hints({ view, close }: { view: SeatView; close: () => void }) {
  return (
    <aside className="hints" aria-label="提示">
      <header>
        <h2>提示</h2>
        <span className="estimate">推估值</span>
        <button type="button" aria-label="關閉提示" onClick={close}>
          ✕
        </button>
      </header>
      {view.result ? <p>這局結束了。</p> : <Options view={view} />}
      <footer>只看你看得到的牌。機率是下一張摸到進張的機率；台數以放槍胡計，不含自摸、莊家台與連莊台。</footer>
    </aside>
  )
}

function Options({ view }: { view: SeatView }) {
  const analysis = useAnalysis(view)
  if (!analysis) return <p role="status">計算中…</p>
  if (analysis.options.length === 0) return <p>現在沒有要打的牌。</p>
  return (
    <ul className="options">
      {[...analysis.options].sort(better).map((option) => (
        <Option key={option.discard ?? 'now'} option={option} />
      ))}
    </ul>
  )
}

/** 離聽牌近的在前，一樣近比進張多寡，再比台數。 */
function better(a: DiscardOption, b: DiscardOption) {
  const tai = (option: DiscardOption) => Math.max(0, ...option.prospects.map((prospect) => prospect.tai))
  return a.shanten - b.shanten || b.remaining - a.remaining || tai(b) - tai(a)
}

/** 一種打法。 */
function Option({ option }: { option: DiscardOption }) {
  const { discard, shanten, draws, remaining, probability, prospects } = option
  const title = discard ? `打 ${tileName(discard)}` : '目前手牌'
  return (
    <li className="option" aria-label={title}>
      <h3>
        {discard && (
          <>
            打 <SmallTile tile={discard} />
          </>
        )}
        {!discard && title}
        <span className="shanten">{shanten === 0 ? '聽牌' : `還差 ${shanten} 張聽牌`}</span>
      </h3>
      <p>
        進張 {remaining} 張・{Math.round(probability * 1000) / 10}%
      </p>
      <ul className="draws" aria-label="進張">
        {draws.map((draw) => (
          <li key={draw.tile} className={draw.remaining === 0 ? 'gone' : undefined}>
            <SmallTile tile={draw.tile} />
            <span>{draw.remaining} 張</span>
          </li>
        ))}
      </ul>
      <ul className="prospects" aria-label="可能台型">
        {prospects.map((prospect) => (
          <li key={prospect.tile ?? prospect.items.map((item) => item.name).join()}>
            <ProspectLine prospect={prospect} />
          </li>
        ))}
      </ul>
    </li>
  )
}

function ProspectLine({ prospect: { tile, missing, tai, items } }: { prospect: Prospect }) {
  return (
    <>
      <span>{tile ? `胡${tileName(tile)}` : `再進 ${missing} 張`}</span>
      <strong>{tai} 台</strong>
      <span className="items">{items.map((item) => item.name).join('、') || '無台'}</span>
    </>
  )
}

function SmallTile({ tile }: { tile: Tile }) {
  return (
    <span className="tile small-tile" role="img" aria-label={tileName(tile)}>
      <TileFace tile={tile} />
    </span>
  )
}

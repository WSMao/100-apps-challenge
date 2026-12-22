import { useState } from 'react'
import { byEfficiency, LEVEL_NAMES, type Advice, type Stance } from '../analysis/advice'
import type { DiscardOption, OpponentRisk, Prospect } from '../analysis/analyze'
import type { SeatView, Tile } from '../engine'
import { positionOf } from '../labels/seatLabels'
import { TileFace } from './TileFace'
import { tileName } from '../labels/tileName'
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
      {view.result ? <p>這局結束了。</p> : <Analysis view={view} />}
      <footer>
        只看你看得到的牌。機率是下一張摸到進張的機率；台數以放槍胡計，不含自摸、莊家台與連莊台。放槍只有「安全」是確定的。
      </footer>
    </aside>
  )
}

function Analysis({ view }: { view: SeatView }) {
  const analysis = useAnalysis(view)
  if (!analysis) return <p role="status">計算中…</p>
  const { options, advice } = analysis
  if (options.length === 0) return <p>現在沒有要打的牌。</p>
  return (
    <div className="analysis">
      {advice && <Recommendation advice={advice} />}
      <ul className="options">
        {[...options].sort(byEfficiency).map((option) => (
          <Option
            key={option.discard ?? 'now'}
            option={option}
            viewer={view.seat}
            recommended={option.discard !== null && option.discard === advice?.discard}
          />
        ))}
      </ul>
    </div>
  )
}

const STANCES: Record<Stance, string> = { attack: '進攻', balance: '攻守兼顧', defend: '防守' }

function Recommendation({ advice: { discard, stance, reasons } }: { advice: Advice }) {
  // 矮畫面（手機橫向）先收起理由，把地方留給打法清單。
  const [open] = useState(() => window.innerHeight > 500)
  return (
    <section className={`advice ${stance}`} aria-label="綜合建議">
      <h3>
        建議打 <SmallTile tile={discard} />
        <span className="stance">{STANCES[stance]}</span>
      </h3>
      <details open={open}>
        <summary>取捨原因</summary>
        <ul>
          {reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </details>
    </section>
  )
}

/** 打這張對各家的風險；點開看理由。 */
function Risks({ risks, viewer }: { risks: OpponentRisk[]; viewer: SeatView['seat'] }) {
  const label = (risk: OpponentRisk) => positionOf(risk.seat, viewer).label
  // 打法一多理由很長：點開才畫。
  const [open, setOpen] = useState(false)
  return (
    <details className="risks" role="group" aria-label="放槍風險" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <span className="risks-title">放槍</span>
        {risks.map((risk) => (
          <span key={risk.seat} className={`risk ${risk.level}`}>
            {label(risk)} {LEVEL_NAMES[risk.level]}
          </span>
        ))}
        <span className="why">理由</span>
      </summary>
      {open && <dl>
        {risks.map((risk) => (
          <div key={risk.seat}>
            <dt>{label(risk)}</dt>
            <dd>{risk.reasons.join('；')}</dd>
          </div>
        ))}
      </dl>}
    </details>
  )
}

/** 一種打法。 */
function Option({ option, viewer, recommended }: { option: DiscardOption; viewer: SeatView['seat']; recommended: boolean }) {
  const { discard, shanten, draws, remaining, probability, prospects, risks } = option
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
        {recommended && <span className="recommended">建議</span>}
        <span className="shanten">{shanten === 0 ? '聽牌' : `還差 ${shanten} 張聽牌`}</span>
      </h3>
      <p>
        進張 {remaining} 張・{Math.round(probability * 1000) / 10}%
      </p>
      {risks.length > 0 && <Risks risks={risks} viewer={viewer} />}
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

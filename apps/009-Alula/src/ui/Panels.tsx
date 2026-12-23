import { useMemo, useState } from 'react'
import { getSpec, SPECS } from '../core/catalog'
import { bomToCsv, computeBom, STOCK_LENGTH } from '../core/bom'
import * as edit from '../core/edit'
import { bracketSites, choiceFor, findJoints } from '../core/joints'
import { useStore } from '../store'
import * as act from './actions'
import { SectionIcon } from './SectionIcon'

export function Library() {
  const spec = useStore((s) => s.spec)
  const [series, setSeries] = useState(40)
  return (
    <aside className="library" aria-label="型材庫">
      <h2>型材庫</h2>
      <div className="tabs" role="tablist">
        {[20, 30, 40, 45].map((n) => (
          <button key={n} role="tab" aria-selected={series === n} onClick={() => setSeries(n)}>{n}</button>
        ))}
      </div>
      <ul>
        {SPECS.filter((s) => s.series === series).map((s) => (
          <li key={s.id}>
            <button className={spec === s.id ? 'spec active' : 'spec'} aria-pressed={spec === s.id} data-testid={`spec-${s.id}`}
              onClick={() => { const st = useStore.getState(); st.set({ spec: s.id }); if (st.tool !== 'brace') st.setTool('extrude') }}>
              <SectionIcon spec={s.id} />
              <span><b>{s.id}</b><small>{Math.min(s.x, s.z)}×{Math.max(s.x, s.z)}{s.light ? ' 輕型' : ''}</small></span>
            </button>
          </li>
        ))}
      </ul>
      <p className="note">截面依公開標準尺寸參數化生成，重量為估算值。</p>
    </aside>
  )
}

export function Inspector() {
  const tool = useStore((s) => s.tool)
  return tool === 'connect' ? <JointPanel /> : <SelectionPanel />
}

function LengthField({ id, length }: { id: string; length: number }) {
  return (
    <label className="row">長度 mm
      <input key={`${id}:${length}`} type="number" data-testid="length-input" defaultValue={length} min={edit.MIN_LENGTH} max={edit.MAX_LENGTH}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = String(length); e.currentTarget.blur() } }}
        onBlur={(e) => {
          const v = Number(e.target.value)
          const s = useStore.getState()
          if (v > 0 && v !== length) s.commit(edit.setLength(s.doc, id, v))
          else e.target.value = String(length)
        }} />
    </label>
  )
}

function SelectionPanel() {
  const doc = useStore((s) => s.doc)
  const selection = useStore((s) => s.selection)
  const profiles = doc.profiles.filter((p) => selection.includes(p.id))
  const others = [...doc.accessories, ...doc.panels].filter((i) => selection.includes(i.id))

  if (!selection.length) return (
    <div className="pane">
      <h3>專案</h3>
      <label className="row">名稱
        <input key={doc.name} defaultValue={doc.name} onBlur={(e) => { const s = useStore.getState(); if (e.target.value && e.target.value !== s.doc.name) s.commit({ ...s.doc, name: e.target.value }) }} />
      </label>
      <label className="check">
        <input type="checkbox" checked={doc.autoConnect} onChange={(e) => useStore.getState().commit({ ...doc, autoConnect: e.target.checked })} />
        型材相接時自動加內置連接件
      </label>
      <h3>整組加裝</h3>
      <div className="buttons">
        <button onClick={act.bracketAll}>全部接點上角碼</button>
        <button onClick={() => act.addToEnds('endcap')}>空端加端蓋</button>
        <button onClick={() => act.addToEnds('foot')}>加調整腳</button>
        <button onClick={() => act.addToEnds('caster')}>加腳輪</button>
      </div>
      <p className="note">點型材看屬性；Ctrl/⌘ 點選多根。</p>
    </div>
  )

  const single = profiles.length === 1 && !others.length ? profiles[0] : null
  const common = profiles.length && profiles.every((p) => p.spec === profiles[0].spec) ? profiles[0].spec : ''
  return (
    <div className="pane">
      <h3>{single ? `型材 ${single.spec}` : `已選 ${selection.length} 個物件`}</h3>
      {single && <LengthField id={single.id} length={single.length} />}
      {profiles.length > 0 && (
        <>
          <label className="row">規格
            <select value={common} onChange={(e) => { const s = useStore.getState(); s.commit(edit.patchProfiles(s.doc, selection, { spec: e.target.value })) }}>
              {!common && <option value="">（多種）</option>}
              {common && !SPECS.some((s) => s.id === common) && <option value={common}>{common}</option>}
              {SPECS.map((s) => <option key={s.id} value={s.id}>{s.id}</option>)}
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={profiles.every((p) => p.black)} onChange={(e) => { const s = useStore.getState(); s.commit(edit.patchProfiles(s.doc, selection, { black: e.target.checked })) }} />
            黑色陽極
          </label>
        </>
      )}
      <div className="buttons">
        <button onClick={() => useStore.getState().setTool('stretch')} disabled={!single}>拉伸 <kbd>T</kbd></button>
        <button onClick={() => act.rotate([0, 1, 0])}>水平轉 90° <kbd>R</kbd></button>
        <button onClick={() => act.rotate([1, 0, 0])}>繞 X 轉 90°</button>
        <button onClick={() => act.rotate([0, 0, 1])}>繞 Z 轉 90°</button>
        <button onClick={act.duplicate}>複製一份</button>
        <button onClick={act.hide}>隱藏 <kbd>H</kbd></button>
        <button onClick={act.remove} className="danger">刪除</button>
      </div>
      {profiles.length > 0 && (
        <>
          <h3>加裝</h3>
          <div className="buttons">
            <button onClick={() => act.addToEnds('endcap')}>端蓋</button>
            <button onClick={() => act.addToEnds('foot')}>調整腳</button>
            <button onClick={() => act.addToEnds('caster')}>腳輪</button>
            <button onClick={act.bracketAll}>角碼</button>
            <button onClick={act.addPanel} disabled={profiles.length < 2}>蓋板材 <kbd>P</kbd></button>
          </div>
        </>
      )}
    </div>
  )
}

const SIDE_NAMES = (n: number[]) => (Math.abs(n[1]) > 0.7 ? (n[1] > 0 ? '上' : '下') : Math.abs(n[0]) > 0.7 ? (n[0] > 0 ? '右' : '左') : n[2] > 0 ? '前' : '後')

function JointPanel() {
  const doc = useStore((s) => s.doc)
  const key = useStore((s) => s.joint)
  const joints = useMemo(() => findJoints(doc), [doc])
  const joint = joints.find((j) => j.key === key)
  if (!joint) return (
    <div className="pane">
      <h3>編輯連接件</h3>
      <p>{joints.length ? `共 ${joints.length} 個接點。點 3D 畫面上的綠色圓點來更換。` : '目前沒有型材相接。'}</p>
      <div className="buttons"><button onClick={act.bracketAll}>全部接點上角碼</button></div>
    </div>
  )
  const choice = choiceFor(doc, joint.key)
  const sites = bracketSites(doc, joint)
  const apply = (patch: Partial<typeof choice>) => { const s = useStore.getState(); s.commit(edit.setJoint(s.doc, joint.key, { ...choice, ...patch })) }
  const spec = (id: string) => getSpec(doc.profiles.find((p) => p.id === id)!.spec).id
  return (
    <div className="pane">
      <h3>接點：{spec(joint.butt)} 頂 {spec(joint.host)}</h3>
      <label className="check"><input type="checkbox" data-testid="joint-internal" checked={choice.internal} onChange={(e) => apply({ internal: e.target.checked })} />內置連接件（藍色帶）</label>
      <h3>L 型角碼</h3>
      {sites.length ? sites.map((site) => (
        <label className="check" key={site.index}>
          <input type="checkbox" data-testid={`bracket-${site.index}`} checked={choice.brackets.includes(site.index)}
            onChange={(e) => apply({ brackets: e.target.checked ? [...choice.brackets, site.index] : choice.brackets.filter((i) => i !== site.index) })} />
          {SIDE_NAMES(site.normal)}側
        </label>
      )) : <p className="note">這個接點四周沒有可靠住角碼的面。</p>}
    </div>
  )
}

export function BomPanel() {
  const doc = useStore((s) => s.doc)
  const bom = useMemo(() => computeBom(doc), [doc])
  const name = doc.name.replace(/[\\/:*?"<>|]/g, '_')
  if (!doc.profiles.length && !doc.accessories.length && !doc.panels.length) return <div className="pane"><p>畫出第一根型材後，這裡會列出裁切清單。</p></div>
  return (
    <div className="pane bom" data-testid="bom">
      <dl className="totals">
        <div><dt>型材總長</dt><dd>{(bom.totalLength / 1000).toFixed(2)} m</dd></div>
        <div><dt>型材重量（估）</dt><dd>{bom.weight.toFixed(1)} kg</dd></div>
      </dl>
      <h3>裁切清單</h3>
      <table>
        <thead><tr><th>規格</th><th>長度 mm</th><th>數量</th></tr></thead>
        <tbody>{bom.profiles.map((l) => <tr key={`${l.spec}-${l.length}-${l.black}-${l.cut}`}><td>{l.spec}{l.black ? ' 黑' : ''}{l.cut && <small className="cut">{l.cut}</small>}</td><td>{l.length}</td><td>{l.qty}</td></tr>)}</tbody>
      </table>
      {bom.items.length > 0 && (
        <>
          <h3>配件</h3>
          <table>
            <thead><tr><th>品名</th><th>數量</th></tr></thead>
            <tbody>{bom.items.map((i) => <tr key={i.category + i.name}><td>{i.name}</td><td>{i.qty}</td></tr>)}</tbody>
          </table>
        </>
      )}
      <h3>定尺料 {STOCK_LENGTH / 1000} m（估算）</h3>
      <p>{bom.stock.map((s) => `${s.spec}：${s.bars} 支`).join('、') || '無'}</p>
      <div className="buttons">
        <button onClick={() => act.download(`${name}-BOM.csv`, bomToCsv(bom), 'text/csv;charset=utf-8')}>匯出 CSV</button>
        <button onClick={() => act.download(`${name}-BOM.json`, JSON.stringify(bom, null, 2), 'application/json')}>匯出 JSON</button>
      </div>
    </div>
  )
}

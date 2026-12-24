import { useEffect, useRef, useState } from 'react'
import type { Doc } from '../core/model'
import { EXAMPLES } from '../examples'
import { useStore, parseProject, type Tool, type WheelMode } from '../store'
import { Viewport, type Draft, type Menu, type Prompt } from '../view/Viewport'
import * as act from './actions'
import { BomPanel, Inspector, Library } from './Panels'

const SAVE_KEY = 'alula:autosave'
const OLD_SAVE_KEY = 'alu-frame:autosave' // 改名前的暫存
const TOOLS: [Tool, string, string][] = [
  ['select', '選取', 'V'], ['extrude', '拉型材', 'E'], ['brace', '斜撐', 'A'], ['stretch', '拉伸', 'T'], ['connect', '連接件', 'K'],
]
const HINTS: Record<Tool, string> = {
  select: '點選物件；拖空白處旋轉視角，右鍵拖曳平移，滾輪縮放。',
  stretch: '拖藍色箭頭改長度，或點一下箭頭輸入加減量。',
  extrude: '點起點，移動滑鼠決定方向與長度，再點一下。可直接輸入長度按 Enter；X/Y/Z 鎖定軸向。',
  brace: '點兩個位置拉出任意角度的斜撐。',
  connect: '點綠色圓點，在右側更換該接點的連接件。',
}

function autosave(doc: Doc) {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(doc)) } catch { useStore.getState().set({ message: '瀏覽器空間不足，自動暫存失敗；請按「存檔」' }) }
}

function loadExample(i: number) {
  if (act.confirmDiscard()) useStore.getState().load(EXAMPLES[i].build())
}

export function App() {
  const host = useRef<HTMLDivElement>(null)
  const viewport = useRef<Viewport | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [prompt, setPrompt] = useState<Prompt | null>(null)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [typed, setTyped] = useState('')
  const [tab, setTab] = useState<'props' | 'bom'>('props')
  const [failed, setFailed] = useState('')
  const { tool, doc, past, future, selection, grid, wheel, axisLock, message } = useStore()

  useEffect(() => {
    try {
      const saved = localStorage.getItem(SAVE_KEY) ?? localStorage.getItem(OLD_SAVE_KEY)
      if (saved) useStore.getState().load(parseProject(saved), { restored: true })
    } catch { localStorage.removeItem(SAVE_KEY) }
    try {
      viewport.current = new Viewport(host.current!, { prompt: setPrompt, menu: setMenu, draft: (d) => { setDraft(d); if (!d) setTyped('') } })
    } catch (e) { setFailed((e as Error).message) }
    ;(window as any).__alu = { store: useStore, viewport: viewport.current }
    return () => { viewport.current?.dispose(); viewport.current = null }
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => autosave(doc), 400)
    return () => clearTimeout(timer)
  }, [doc])

  // 改完立刻關分頁也不能掉資料
  useEffect(() => {
    const flush = () => autosave(useStore.getState().doc)
    window.addEventListener('pagehide', flush)
    return () => window.removeEventListener('pagehide', flush)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState()
      const target = e.target as HTMLElement
      // 只讓打字中的欄位吃掉按鍵；核取方塊、按鈕有焦點時快捷鍵照常
      if (target.matches('textarea, select, input:not([type=checkbox]):not([type=radio])')) return
      const key = e.key.toLowerCase()
      const mod = e.ctrlKey || e.metaKey
      const run = (fn: () => void) => { e.preventDefault(); fn() }
      if (mod) {
        const map: Record<string, () => void> = {
          z: e.shiftKey ? act.redo : act.undo, y: act.redo, c: act.copy, v: act.paste, d: act.duplicate,
          a: act.selectAll, s: act.saveProject, o: () => file.current?.click(),
        }
        if (map[key]) run(map[key])
        return
      }
      // 拉型材時直接打數字
      if (viewport.current?.hasDraft && /^[0-9.]$/.test(e.key)) return run(() => setTyped((t) => t + e.key))
      if (key === 'backspace' && viewport.current?.hasDraft) return run(() => setTyped((t) => t.slice(0, -1)))
      if (key === 'enter' && viewport.current?.hasDraft) return run(() => { setTyped((t) => { const n = Number(t); queueMicrotask(() => viewport.current?.finishDraft(n > 0 ? n : undefined)); return '' }) })
      if (key === 'escape') return run(() => {
        setMenu(null); setPrompt(null)
        if (viewport.current?.hasDraft) viewport.current.cancelDraft()
        else if (s.tool !== 'select') s.setTool('select')
        else s.select([])
      })
      const step = e.shiftKey ? s.grid * 10 : s.grid
      const map: Record<string, () => void> = {
        v: () => s.setTool('select'), e: () => s.setTool('extrude'), a: () => s.setTool('brace'), t: () => s.setTool('stretch'), k: () => s.setTool('connect'),
        p: act.addPanel, delete: act.remove, backspace: act.remove,
        r: () => act.rotate(e.shiftKey ? [1, 0, 0] : [0, 1, 0]),
        h: e.shiftKey ? act.showAll : act.hide,
        f: () => s.view('fit'), c: () => s.view('all'),
        '1': () => s.view('iso'), '2': () => s.view('front'), '3': () => s.view('side'), '4': () => s.view('top'),
        arrowleft: () => act.nudge([-step, 0, 0]), arrowright: () => act.nudge([step, 0, 0]),
        arrowup: () => act.nudge([0, 0, -step]), arrowdown: () => act.nudge([0, 0, step]),
        pageup: () => act.nudge([0, step, 0]), pagedown: () => act.nudge([0, -step, 0]),
        x: () => s.set({ axisLock: s.axisLock === 'x' ? null : 'x' }),
        y: () => s.set({ axisLock: s.axisLock === 'y' ? null : 'y' }),
        z: () => s.set({ axisLock: s.axisLock === 'z' ? null : 'z' }),
      }
      if (map[key]) run(map[key])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const empty = !doc.profiles.length && !doc.accessories.length && !doc.panels.length
  return (
    <div className="app">
      <header className="toolbar">
        <img className="logo" src="/logo.svg" alt="alula" />
        <div className="group">
          <button onClick={act.newProject}>新增</button>
          <button onClick={() => file.current?.click()}>開啟／匯入 .scene</button>
          <button onClick={act.saveProject}>存檔</button>
          <button onClick={act.exportScene} disabled={empty}>匯出 .scene</button>
          <select aria-label="載入範例" value="" data-testid="examples" onChange={(e) => { loadExample(Number(e.target.value)); e.target.blur() }}>
            <option value="" disabled>範例…</option>
            {EXAMPLES.map((x, i) => <option key={x.name} value={i}>{x.name}（{x.description}）</option>)}
          </select>
          <input ref={file} type="file" accept=".scene,.json" hidden data-testid="file-input"
            onChange={(e) => { const f = e.target.files?.[0]; if (f && act.confirmDiscard()) void act.openFile(f); e.target.value = '' }} />
        </div>
        <div className="group tools" role="toolbar" aria-label="工具">
          {TOOLS.map(([id, label, k]) => (
            <button key={id} aria-pressed={tool === id} data-testid={`tool-${id}`} onClick={() => useStore.getState().setTool(id)}>{label} <kbd>{k}</kbd></button>
          ))}
        </div>
        <div className="group">
          <button onClick={act.undo} disabled={!past.length} title="Ctrl/⌘ Z">復原</button>
          <button onClick={act.redo} disabled={!future.length} title="Ctrl/⌘ Shift Z">重做</button>
        </div>
        <div className="group">
          {([['iso', '等角', 1], ['front', '正視', 2], ['side', '側視', 3], ['top', '俯視', 4]] as const).map(([v, label, k]) => (
            <button key={v} data-testid={`view-${v}`} title={`快捷鍵 ${k}`} onClick={() => useStore.getState().view(v)}>{label}</button>
          ))}
          <button onClick={() => useStore.getState().view(selection.length ? 'fit' : 'all')} data-testid="view-fit" title="F">置中</button>
        </div>
      </header>

      <Library />

      <main className="stage" onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f && act.confirmDiscard()) void act.openFile(f) }}>
        <div ref={host} className={`canvas tool-${tool}`} data-testid="viewport" />
        {failed && <div className="empty"><p>無法啟動 3D 畫面（需要 WebGL）：{failed}</p></div>}
        {empty && !draft && !failed && (
          <div className="empty">
            <h1>拉出第一根型材</h1>
            <ol><li>左邊挑一個截面</li><li>在地面點起點，移動滑鼠</li><li>再點一下，或打長度按 Enter</li></ol>
            <div className="buttons">{EXAMPLES.map((x, i) => <button key={x.name} onClick={() => loadExample(i)}>開啟{x.name}</button>)}</div>
            <p>也可以把 .scene 檔拖進來。</p>
          </div>
        )}
        {draft && (
          <form className="length-box" onSubmit={(e) => { e.preventDefault(); viewport.current?.finishDraft(Number(typed) || undefined); setTyped('') }}>
            <label>長度
              <input inputMode="decimal" data-testid="draft-length" value={typed} placeholder={String(draft.length || '')}
                onChange={(e) => setTyped(e.target.value.replace(/[^0-9.]/g, ''))}
                onKeyDown={(e) => { if (e.key === 'Escape') viewport.current?.cancelDraft() }} />
              mm
            </label>
            {axisLock && <span>鎖定 {axisLock.toUpperCase()} 軸</span>}
          </form>
        )}
      </main>

      <aside className="side">
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'props'} onClick={() => setTab('props')}>屬性</button>
          <button role="tab" aria-selected={tab === 'bom'} onClick={() => setTab('bom')} data-testid="tab-bom">BOM</button>
        </div>
        {tab === 'bom' && tool !== 'connect' ? <BomPanel /> : <Inspector />}
      </aside>

      <footer className="status">
        <span className="hint" role="status">{message || HINTS[tool]}</span>
        <label>格點
          <select value={grid} onChange={(e) => useStore.getState().set({ grid: Number(e.target.value) })}>
            {[1, 5, 10, 50].map((g) => <option key={g} value={g}>{g} mm</option>)}
          </select>
        </label>
        <label>滾輪
          <select value={wheel} onChange={(e) => useStore.getState().set({ wheel: e.target.value as WheelMode })}>
            <option value="auto">自動判斷</option><option value="mouse">滑鼠（縮放）</option><option value="trackpad">觸控板（旋轉）</option>
          </select>
        </label>
        <span>型材 {doc.profiles.length}{selection.length ? `｜已選 ${selection.length}` : ''}</span>
      </footer>

      {menu && (
        <ul className="menu" style={{ left: Math.min(menu.x, window.innerWidth - 190), top: Math.min(menu.y, window.innerHeight - 330) }} onClick={() => setMenu(null)}>
          {(selection.length ? [
            ['拉伸', 'T', () => useStore.getState().setTool('stretch')],
            ['水平轉 90°', 'R', () => act.rotate([0, 1, 0])],
            ['複製', '⌘C', act.copy], ['貼上', '⌘V', act.paste], ['複製一份', '⌘D', act.duplicate],
            ['更換連接件', 'K', () => useStore.getState().setTool('connect')],
            ['加端蓋', '', () => act.addToEnds('endcap')], ['加調整腳', '', () => act.addToEnds('foot')], ['加腳輪', '', () => act.addToEnds('caster')],
            ['隱藏', 'H', act.hide], ['刪除', 'Del', act.remove],
          ] : [
            ['貼上', '⌘V', act.paste], ['全選', '⌘A', act.selectAll], ['顯示全部', '⇧H', act.showAll], ['看全部', 'C', () => useStore.getState().view('all')],
          ]).map(([label, k, fn]) => (
            <li key={label as string}><button onClick={fn as () => void}>{label as string}<kbd>{k as string}</kbd></button></li>
          ))}
        </ul>
      )}

      {prompt && (
        <form className="prompt" style={{ left: Math.min(prompt.x, window.innerWidth - 240), top: Math.min(prompt.y, window.innerHeight - 110) }}
          onSubmit={(e) => { e.preventDefault(); const v = Number(new FormData(e.currentTarget).get('v')); if (Number.isFinite(v) && v) prompt.apply(v); setPrompt(null) }}>
          <label>{prompt.title}<input name="v" data-testid="prompt-input" type="number" step="any" autoFocus onKeyDown={(e) => { if (e.key === 'Escape') setPrompt(null) }} /></label>
          <button type="submit">套用</button>
        </form>
      )}
    </div>
  )
}

/** 工具列、快捷鍵、右鍵選單共用的動作。 */
import * as edit from '../core/edit'
import { findJoints, freeEnds, choiceFor, bracketSites } from '../core/joints'
import { emptyDoc, type AccessoryType, type V3 } from '../core/model'
import { parseScene, writeScene } from '../scene'
import { parseProject, useStore } from '../store'

const S = () => useStore.getState()
const allIds = () => [...S().doc.profiles, ...S().doc.accessories.filter((a) => !a.hostId), ...S().doc.panels].map((i) => i.id)

export const undo = () => S().undo()
export const redo = () => S().redo()
export const remove = () => { const s = S(); if (s.selection.length) s.commit(edit.remove(s.doc, s.selection)) }
export const selectAll = () => S().select(allIds())
export const copy = () => { const s = S(); if (s.selection.length) s.set({ clipboard: edit.copy(s.doc, s.selection), message: `已複製 ${s.selection.length} 個物件` }) }

function place(clip: edit.Clipboard, label: string) {
  const s = S()
  const size = Math.max(100, s.grid * 10)
  const r = edit.paste(s.doc, clip, [size, 0, size])
  if (!r.ids.length) return
  s.commit(r.doc)
  s.select(r.ids)
  s.set({ message: `${label}，偏移 ${size} mm，可用箭頭移到定位` })
}
export const paste = () => { const c = S().clipboard; if (c) place(c, '已貼上') }
export const duplicate = () => { const s = S(); if (s.selection.length) place(edit.copy(s.doc, s.selection), '已建立副本') }

export function rotate(axis: V3) {
  const s = S()
  if (s.selection.length) s.commit(edit.rotate(s.doc, s.selection, axis, Math.PI / 2))
}
export function nudge(delta: V3) {
  const s = S()
  if (s.selection.length) s.commit(edit.move(s.doc, s.selection, delta))
}
export const hide = () => { const s = S(); if (s.selection.length) { s.commit(edit.setHidden(s.doc, s.selection, true)); s.select([]) } }
export const showAll = () => { const s = S(); if ([...s.doc.profiles, ...s.doc.accessories, ...s.doc.panels].some((i) => i.hidden)) s.commit(edit.setHidden(s.doc, 'all', false)) }

export function addPanel() {
  const s = S()
  const r = edit.addPanelBetween(s.doc, s.selection)
  if (!r) return s.set({ message: '補板材：請先按住 Ctrl/⌘ 選 2 根以上、位在同一平面的型材' })
  s.commit(r.doc)
  s.select([r.id])
}

/** 在選取型材的端面加配件；端蓋加在所有空端，腳件加在直立型材下端 */
export function addToEnds(type: Extract<AccessoryType, 'endcap' | 'foot' | 'caster'>) {
  const s = S()
  const picked = s.doc.profiles.filter((p) => !s.selection.length || s.selection.includes(p.id))
  const free = freeEnds(s.doc)
  const targets = free.filter((f) => {
    const p = picked.find((q) => q.id === f.id)
    if (!p) return false
    if (type === 'endcap') return !s.doc.accessories.some((a) => a.hostId === f.id && a.end === f.end)
    const [x, y, z, w] = p.quaternion
    const up = 1 - 2 * (x * x + z * z) // 局部 Y 軸的世界 y 分量
    void y, void w
    return Math.abs(up) > 0.9 && f.end === (up > 0 ? 'start' : 'end')
  })
  if (!targets.length) return s.set({ message: type === 'endcap' ? '沒有需要端蓋的空端' : '腳件只裝在直立型材沒有接東西的下端' })
  let doc = s.doc
  for (const t of targets) doc = edit.addHosted(doc, t.id, t.end, type).doc
  s.commit(edit.restOnGround(doc))
  s.set({ message: `已加上 ${targets.length} 個${{ endcap: '端蓋', foot: '調整腳', caster: '腳輪' }[type]}` })
}

/** 每個接點的所有內角都上角碼 */
export function bracketAll() {
  const s = S()
  let doc = s.doc
  let n = 0
  for (const joint of findJoints(doc)) {
    if (s.selection.length && !s.selection.includes(joint.butt)) continue
    const sites = bracketSites(doc, joint).map((x) => x.index)
    n += sites.length
    doc = edit.setJoint(doc, joint.key, { ...choiceFor(doc, joint.key), brackets: sites })
  }
  if (!n) return s.set({ message: '沒有可放角碼的內角' })
  s.commit(doc)
  s.set({ message: `已放置 ${n} 個角碼` })
}

export function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const safeName = () => S().doc.name.replace(/[\\/:*?"<>|]/g, '_')
export const saveProject = () => {
  download(`${safeName()}.aluframe.json`, JSON.stringify(S().doc, null, 2), 'application/json')
  S().set({ unsaved: false })
}
export const exportScene = () => download(`${safeName()}.scene`, writeScene(S().doc), 'application/xml')

export const confirmDiscard = () => {
  const { unsaved, doc } = S()
  const hasWork = doc.profiles.length + doc.accessories.length + doc.panels.length > 0
  return !unsaved || !hasWork || window.confirm('目前還沒存檔的設計會被取代（可先按「存檔」）。繼續嗎？')
}
export const newProject = () => { if (confirmDiscard()) S().load(emptyDoc()) }

export async function openFile(file: File) {
  try {
    if (file.size > 20 * 1024 * 1024) throw new Error('檔案超過 20 MB')
    if (/\.scene$/i.test(file.name)) {
      const { doc, report } = parseScene(new Uint8Array(await file.arrayBuffer()))
      if (doc.name === '匯入的 .scene') doc.name = file.name.replace(/\.scene$/i, '')
      S().load(edit.recenter(doc))
      S().set({ message: `已匯入 ${file.name}（格式 v${report.version}）：型材 ${doc.profiles.length}、配件 ${doc.accessories.length}、板材 ${doc.panels.length}${report.warnings.length ? `；${report.warnings.length} 項警告` : ''}` })
    } else S().load(parseProject(await file.text()))
  } catch (e) {
    S().set({ message: `開啟失敗：${(e as Error).message}` })
  }
}

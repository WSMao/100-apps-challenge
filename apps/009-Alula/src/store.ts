import { create } from 'zustand'
import { emptyDoc, type Doc } from './core/model'
import type { Clipboard } from './core/edit'
import type { ViewName } from './view/camera'

export type Tool = 'select' | 'stretch' | 'extrude' | 'brace' | 'connect'
export type WheelMode = 'auto' | 'mouse' | 'trackpad'
export type ViewRequest = { kind: ViewName | 'fit' | 'all'; n: number }

interface State {
  doc: Doc
  /** 拖曳中的暫時結果，不進歷史 */
  preview: Doc | null
  past: Doc[]
  future: Doc[]
  selection: string[]
  joint: string | null
  tool: Tool
  spec: string
  grid: number
  wheel: WheelMode
  axisLock: 'x' | 'y' | 'z' | null
  clipboard: Clipboard | null
  viewRequest: ViewRequest
  message: string
  /** 有沒有還沒存成檔案的工作（取代前要先確認） */
  unsaved: boolean
  commit(doc: Doc): void
  setPreview(doc: Doc | null): void
  undo(): void
  redo(): void
  load(doc: Doc, from?: { restored: boolean }): void
  select(ids: string[]): void
  setTool(tool: Tool): void
  view(kind: ViewRequest['kind']): void
  set(patch: Partial<Pick<State, 'spec' | 'grid' | 'wheel' | 'axisLock' | 'clipboard' | 'joint' | 'message' | 'unsaved'>>): void
}

const LIMIT = 200
const alive = (doc: Doc, ids: string[]) => {
  const all = new Set([...doc.profiles, ...doc.accessories, ...doc.panels].map((i) => i.id))
  return ids.filter((id) => all.has(id))
}

export const useStore = create<State>()((set) => ({
  doc: emptyDoc(), preview: null, past: [], future: [], selection: [], joint: null,
  tool: 'select', spec: '4040', grid: 10, wheel: 'auto', axisLock: null, clipboard: null,
  viewRequest: { kind: 'iso', n: 0 }, message: '', unsaved: false,
  commit: (doc) => set((s) => (doc === s.doc ? { preview: null } : { doc, preview: null, past: [...s.past, s.doc].slice(-LIMIT), future: [], selection: alive(doc, s.selection), message: '', unsaved: true })),
  setPreview: (preview) => set({ preview }),
  undo: () => set((s) => (s.past.length ? { doc: s.past.at(-1)!, past: s.past.slice(0, -1), future: [s.doc, ...s.future], preview: null, selection: alive(s.past.at(-1)!, s.selection) } : {})),
  redo: () => set((s) => (s.future.length ? { doc: s.future[0], past: [...s.past, s.doc], future: s.future.slice(1), preview: null, selection: alive(s.future[0], s.selection) } : {})),
  load: (doc, from) => set((s) => ({ unsaved: !!from?.restored, doc, preview: null, past: [], future: [], selection: [], joint: null, tool: 'select', viewRequest: { kind: 'iso', n: s.viewRequest.n + 1 }, message: '' })),
  select: (selection) => set({ selection, joint: null }),
  setTool: (tool) => set({ tool, axisLock: null, joint: null }),
  view: (kind) => set((s) => ({ viewRequest: { kind, n: s.viewRequest.n + 1 } })),
  set: (patch) => set(patch),
}))

const isVec = (v: unknown, n: number) => Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(x))

/** 讀專案檔；外來內容要驗過形狀才進畫面 */
export function parseProject(json: string): Doc {
  const d = JSON.parse(json) as Doc
  if ((d?.format as string) === 'alu-frame') d.format = 'alula' // 改名前的存檔
  if (d?.format !== 'alula' || d.version !== 1) throw new Error('不是 alula 專案檔')
  if (![d.profiles, d.accessories, d.panels, d.hardware].every(Array.isArray) || typeof d.joints !== 'object') throw new Error('專案檔缺少欄位')
  if (!d.profiles.every((p) => typeof p.id === 'string' && typeof p.spec === 'string' && p.length > 0 && isVec(p.position, 3) && isVec(p.quaternion, 4)))
    throw new Error('型材資料不完整')
  if (!d.panels.every((p) => Array.isArray(p.points) && p.points.every((q) => isVec(q, 2)) && isVec(p.position, 3) && isVec(p.quaternion, 4)))
    throw new Error('板材資料不完整')
  return d
}

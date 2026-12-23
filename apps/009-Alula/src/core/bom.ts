import { getSpec } from './catalog'
import { activeConnectors, endCuts, findJoints, sideLinks } from './joints'
import type { Doc } from './model'

export interface ProfileLine { spec: string; length: number; qty: number; black: boolean; totalLength: number; weight: number; cut: string }
export interface ItemLine { category: string; name: string; qty: number }
export interface Bom {
  profiles: ProfileLine[]
  items: ItemLine[]
  totalLength: number
  weight: number
  /** 以定尺料估算的支數 (first-fit decreasing，鋸路 3 mm) */
  stock: { spec: string; bars: number }[]
}

export const STOCK_LENGTH = 6000
const KERF = 3

const ACCESSORY: Record<string, [string, string]> = {
  endcap: ['端蓋', '端蓋'], foot: ['腳件', '調整腳'], caster: ['腳件', '腳輪'], bracket: ['連接件', '角碼'],
  plate: ['連接件', '連接板'], tnut: ['緊固件', 'T 型螺母'], bolt: ['緊固件', 'T 型螺栓'], cornerpiece: ['連接件', '轉角件'], other: ['其他', '配件'],
}

export function computeBom(doc: Doc): Bom {
  const lines = new Map<string, ProfileLine>()
  const joints = findJoints(doc)
  const cuts = endCuts(doc, joints)
  const cutNote = (id: string) => {
    const own = cuts.filter((c) => c.id === id).sort((a, b) => a.end.localeCompare(b.end))
    if (!own.length) return ''
    if (own.length === 2 && own[0].angle === own[1].angle) return `兩端斜切 ${own[0].angle}°`
    return own.map((c) => `${c.end === 'start' ? '起端' : '末端'}斜切 ${c.angle}°`).join('、')
  }
  for (const p of doc.profiles) {
    const length = Math.round(p.length * 10) / 10
    const cut = cutNote(p.id)
    const key = `${p.spec}|${length}|${!!p.black}|${cut}`
    const line = lines.get(key) ?? { spec: p.spec, length, qty: 0, black: !!p.black, totalLength: 0, weight: 0, cut }
    line.qty++
    line.totalLength += length
    line.weight += (length / 1000) * getSpec(p.spec).kgPerM
    lines.set(key, line)
  }
  const profiles = [...lines.values()].sort((a, b) => a.spec.localeCompare(b.spec) || b.length - a.length)

  const items = new Map<string, ItemLine>()
  const add = (category: string, name: string, qty = 1) => {
    const line = items.get(`${category}|${name}`) ?? { category, name, qty: 0 }
    line.qty += qty
    items.set(`${category}|${name}`, line)
  }
  for (const c of activeConnectors(doc, joints))
    add('連接件', c.kind === 'internal' ? `內置連接件 ${c.code ?? `${c.series} 系列`}` : `角碼 ${c.series} 系列`)
  for (const c of sideLinks(doc, joints)) add('連接件', `內置連接件 ${c.code ?? `${c.series} 系列`}`)
  for (const a of doc.accessories) {
    const [category, label] = ACCESSORY[a.type]
    const host = doc.profiles.find((p) => p.id === a.hostId)
    add(category, `${label} ${a.code || (host ? host.spec : `${a.size} 系列`)}`)
  }
  for (const panel of doc.panels) {
    const xs = panel.points.map((p) => p[0]), ys = panel.points.map((p) => p[1])
    const size = `${Math.round(Math.max(...xs) - Math.min(...xs))}×${Math.round(Math.max(...ys) - Math.min(...ys))}`
    add('板材', `${panel.material} ${size} 厚${panel.thickness}`)
  }
  for (const h of doc.hardware) add('緊固件', h.code, h.qty)

  const bars = new Map<string, number[]>()
  for (const p of [...doc.profiles].sort((a, b) => b.length - a.length)) {
    const open = bars.get(p.spec) ?? []
    const i = open.findIndex((rest) => rest >= p.length + KERF)
    if (i >= 0) open[i] -= p.length + KERF
    else open.push(STOCK_LENGTH - p.length)
    bars.set(p.spec, open)
  }

  return {
    profiles,
    items: [...items.values()].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)),
    totalLength: profiles.reduce((n, l) => n + l.totalLength, 0),
    weight: profiles.reduce((n, l) => n + l.weight, 0),
    stock: [...bars].map(([spec, b]) => ({ spec, bars: b.length })).sort((a, b) => a.spec.localeCompare(b.spec)),
  }
}

export function bomToCsv(bom: Bom): string {
  const cell = (v: string | number) => {
    let s = String(v)
    if (typeof v === 'string' && /^[=+\-@]/.test(s)) s = `'${s}` // 避免試算表當公式執行
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const rows: (string | number)[][] = [['類別', '規格', '長度(mm)', '數量', '備註']]
  for (const l of bom.profiles) rows.push(['型材', l.spec, l.length, l.qty, [l.black && '黑色', l.cut && `${l.cut}（長度為中心線）`].filter(Boolean).join('；')])
  for (const i of bom.items) rows.push([i.category, i.name, '', i.qty, ''])
  for (const s of bom.stock) rows.push(['定尺料', s.spec, STOCK_LENGTH, s.bars, '估算'])
  return '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}

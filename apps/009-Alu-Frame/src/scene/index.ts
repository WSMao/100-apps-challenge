/**
 * MayCAD `.scene` ⇄ 內部文件。格式說明見 docs/SCENE_FORMAT.md。
 * 只處理明文 XML；其他封裝由呼叫端提供 SceneCodec（本專案不內建任何金鑰）。
 */
import { DOMParser, XMLSerializer, type Element } from '@xmldom/xmldom'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { getSpec } from '../core/catalog'
import { emptyDoc, jointKey, type Accessory, type AccessoryType, type Doc, type Panel, type Profile, type Quat, type V3 } from '../core/model'

export interface SceneCodec {
  id: string
  canDecode(bytes: Uint8Array): boolean
  decode(bytes: Uint8Array): string
}

export const plainXmlCodec: SceneCodec = {
  id: 'plain-xml',
  canDecode: (b) => new TextDecoder().decode(b.slice(0, 64)).replace(/^﻿/, '').trimStart().startsWith('<'),
  decode: (b) => new TextDecoder().decode(b).replace(/^﻿/, ''),
}

export class SceneFormatError extends Error {}

export interface ParseReport {
  version: string
  objects: Record<string, number>
  warnings: string[]
}

const CM = 10
/** 90° 繞局部 Y：截面寬高對調 */
const ROLL = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)

const kids = (el: Element, name?: string): Element[] => {
  const out: Element[] = []
  for (let n = el.firstChild; n; n = n.nextSibling)
    if (n.nodeType === 1 && (!name || n.nodeName === name)) out.push(n as Element)
  return out
}
const kid = (el: Element, name: string) => kids(el, name)[0] as Element | undefined
const text = (el: Element, name: string) => kid(el, name)?.textContent?.trim() ?? ''
const num = (el: Element, name: string, fallback = 0) => {
  const v = Number(text(el, name))
  return text(el, name) !== '' && Number.isFinite(v) ? v : fallback
}
const vec = (el: Element): V3 => [num(el, 'x') * CM, num(el, 'y') * CM, num(el, 'z') * CM]
const round = (v: number) => Math.round(v * 1e4) / 1e4 + 0

function parseXml(source: string): Element {
  let problem = ''
  const doc = new DOMParser({ onError: (level, msg) => { if (level !== 'warning') problem ||= msg } }).parseFromString(source, 'text/xml')
  const root = doc.documentElement
  if (!root || root.nodeName !== 'scene') throw new SceneFormatError(`根節點不是 <scene>${problem ? `：${problem}` : ''}`)
  return root
}

/** 16 個浮點數。columnBasis=true 表示基底在直欄、平移在第 4 欄（<rotation>）；false 為其轉置（<transform>）。 */
function pose(raw: string, columnBasis: boolean): { position: V3; quaternion: Quat } | null {
  const m = raw.split(',').map(Number)
  if (m.length !== 16 || m.some((v) => !Number.isFinite(v))) return null
  const mat = new Matrix4().set(...(m as Parameters<Matrix4['set']>))
  if (!columnBasis) mat.transpose()
  const p = new Vector3(), q = new Quaternion(), s = new Vector3()
  mat.decompose(p, q, s)
  q.normalize()
  return { position: [p.x * CM, p.y * CM, p.z * CM], quaternion: [q.x, q.y, q.z, q.w] }
}

function matrixString(position: V3, q: Quat, columnBasis: boolean): string {
  const mat = new Matrix4().compose(new Vector3(...position).divideScalar(CM), new Quaternion(...q), new Vector3(1, 1, 1))
  if (columnBasis) mat.transpose() // elements 為欄主序，轉置後即列主序
  return mat.elements.map((v) => { const r = round(v); return Number.isInteger(r) ? `${r}.0` : String(r) }).join(',')
}

export function classifyAccessory(code: string): { type: AccessoryType; size: number } {
  const type: AccessoryType = /FOOT/i.test(code) ? 'foot'
    : /^CAST/i.test(code) ? 'caster'
    : /GUS|ANGLE/i.test(code) && !/^GUSSET_/i.test(code) ? 'bracket'
    : /^JP|^GUSSET_|PLATE/i.test(code) ? 'plate'
    : /^FSNR/i.test(code) ? 'tnut'
    : /BOLT/i.test(code) ? 'bolt'
    : /^CAP/i.test(code) ? 'endcap' : 'other'
  const hint = /(?:_|SQ|REC|JP)(20|30|40|45)/.exec(code)
  return { type, size: hint ? Number(hint[1]) : 40 }
}

function specFromObject(el: Element): { spec: string; swapped: boolean } {
  const name = text(el, 'profile')
  const x = num(el, 'width') * CM
  const z = num(el, 'length') * CM
  const m = /^PROF(\d+)-(\d+?)(20|30|40|45|60|80|90)(L?)$/.exec(name)
  const long = x && z ? Math.max(x, z) : m ? Number(m[3]) : 40
  const short = x && z ? Math.min(x, z) : m ? Number(m[2]) : 40
  const light = m?.[4] === 'L'
  const swapped = x > 0 && z > 0 && x < z
  const squareOrWide = `${short}${long}`
  const known = getSpec(`${squareOrWide}${light ? 'L' : ''}`)
  const id = known.x === long && known.z === short ? known.id : `${long}x${short}`
  return { spec: id, swapped }
}

export function parseScene(bytes: Uint8Array, codecs: SceneCodec[] = []): { doc: Doc; report: ParseReport } {
  const codec = [...codecs, plainXmlCodec].find((c) => c.canDecode(bytes))
  if (!codec) {
    const hex = [...bytes.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join(' ')
    throw new SceneFormatError(`無法解開：不是明文 XML（可能是加密存檔）。大小 ${bytes.length} bytes，開頭 ${hex}`)
  }
  const source = codec.decode(bytes)
  const root = parseXml(source)
  const report: ParseReport = { version: text(root, 'version') || '?', objects: {}, warnings: [] }
  const doc = emptyDoc(text(root, 'design_title') || '匯入的 .scene')
  doc.autoConnect = false
  doc.scene = { source }

  const objects = kid(root, 'objects')
  const list = objects ? kids(objects, 'object') : []
  const covers = new Map<string, { hostId: string; end: 'start' | 'end' }>()
  for (const o of list) {
    if (text(o, 'type') !== 'Profile') continue
    const top = text(o, 'topcoverid'), bot = text(o, 'botcoverid')
    if (top) covers.set(top, { hostId: text(o, 'id'), end: 'end' })
    if (bot) covers.set(bot, { hostId: text(o, 'id'), end: 'start' })
  }

  for (const o of list) {
    const type = text(o, 'type') || '?'
    const id = text(o, 'id')
    report.objects[type] = (report.objects[type] ?? 0) + 1
    const black = text(o, 'black_finish') === '1' || undefined
    const placed = type === 'CornerPiece' ? pose(text(o, 'transform'), false) : pose(text(o, 'rotation'), true)
    if (!placed) {
      report.warnings.push(`物件 ${id}（${type}）沒有可解讀的矩陣，未顯示但會保留`)
      report.objects[type] -= 1
      continue
    }
    const name = text(o, 'name') || undefined
    if (type === 'Profile') {
      const { spec, swapped } = specFromObject(o)
      const q = new Quaternion(...placed.quaternion)
      if (swapped) q.multiply(ROLL)
      const length = round(num(o, 'height') * CM)
      doc.profiles.push({ id, spec, length, position: placed.position, quaternion: [q.x, q.y, q.z, q.w], name, black, ...(swapped && { swapped }) })
    } else if (type === 'Panel') {
      const contour = kid(o, 'contour')
      const points = contour ? kids(contour, 'Vector3d').map((v) => { const p = vec(v); return [p[0], p[1]] as [number, number] }) : []
      const code = text(o, 'profile')
      const thickness = Number(/-(\d+(?:\.\d+)?)MM/i.exec(code)?.[1] ?? 10)
      doc.panels.push({ id, material: code, thickness, points, ...placed, color: text(o, 'cust_color').slice(0, 7) || undefined })
    } else {
      const code = type === 'CornerPiece' ? text(o, 'template') : text(o, 'profile')
      const cls = type === 'CornerPiece' ? { type: 'cornerpiece' as const, size: 40 } : type === 'Cover' ? { ...classifyAccessory(code), type: 'endcap' as const } : classifyAccessory(code)
      const host = type === 'Cover' ? covers.get(id) : undefined
      const item: Accessory = { id, code, ...cls, ...(host ?? placed) }
      doc.accessories.push(item)
    }
  }

  const connections = kid(root, 'connection_data')
  const profileIds = new Set(doc.profiles.map((p) => p.id))
  const hardware = new Map<string, number>()
  for (const set of connections ? kids(connections, 'connectorset') : []) {
    const src = text(set, 'src_id'), dst = text(set, 'dst_id')
    const [kind = '', code = '', , , , , nut = ''] = text(set, 'data').split(',')
    if (profileIds.has(src) && profileIds.has(dst)) {
      doc.joints[jointKey(src, dst)] = { internal: true, brackets: [], ...(code && { code }) }
    } else {
      for (const part of [code, nut]) if (part && part !== kind) hardware.set(part, (hardware.get(part) ?? 0) + 1)
    }
  }
  doc.hardware = [...hardware].map(([c, qty]) => ({ code: c, qty }))
  return { doc, report }
}

// ---------------------------------------------------------------- 匯出

const SKELETON = '<?xml version="1.0" encoding="UTF-8" ?>\n<scene><version>14</version><software_branch_uid>win_maytec_maycad_64</software_branch_uid><software_version>12.10</software_version><isparamsample>0</isparamsample><vendors>MAYTEC</vendors><metric>1</metric><enable_parallels>1</enable_parallels><objects></objects><connection_data></connection_data><variable_manager></variable_manager><design_title></design_title></scene>'

function setText(el: Element, name: string, value: string) {
  let child = kid(el, name)
  if (!child) child = el.appendChild(el.ownerDocument!.createElement(name)) as Element
  child.textContent = value
}
function clear(el: Element) {
  while (el.firstChild) el.removeChild(el.firstChild)
}

export function writeScene(doc: Doc): string {
  const root = parseXml(doc.scene?.source ?? SKELETON)
  const xml = root.ownerDocument!
  const ensure = (name: string) => kid(root, name) ?? (root.appendChild(xml.createElement(name)) as Element)
  const objects = ensure('objects'), connections = ensure('connection_data')
  const originals = new Map(kids(objects, 'object').map((o) => [text(o, 'id'), o]))
  const oldSets = kids(connections, 'connectorset')

  // .scene 的 id 是整數；編輯器新增的項目另外編號
  const items = [...doc.accessories, ...doc.profiles, ...doc.panels]
  let next = 1 + Math.max(0, ...items.map((i) => Number(i.id)).filter(Number.isInteger), ...[...originals.keys()].map(Number).filter(Number.isInteger))
  const ids = new Map(items.map((i) => [i.id, /^\d+$/.test(i.id) ? i.id : String(next++)]))

  const object = (itemId: string, type: string) => {
    const original = originals.get(itemId)
    const el = (original && text(original, 'type') === type ? original.cloneNode(true) : xml.createElement('object')) as Element
    const fresh = !el.firstChild
    setText(el, 'type', type)
    setText(el, 'id', ids.get(itemId)!)
    if (fresh) {
      setText(el, 'name', `${type}(${ids.get(itemId)})`)
      setText(el, 'bom_exclude', '0')
      setText(el, 'is_anchored', '0')
    }
    return el
  }
  const place = (el: Element, position: V3, quaternion: Quat) => {
    setText(el, 'rotation', matrixString(position, quaternion, true))
    if (!kid(el, 'position')) {
      const v = (el.appendChild(xml.createElement('position')) as Element).appendChild(xml.createElement('Vector3d')) as Element
      for (const axis of 'xyz') setText(v, axis, '0.0')
    }
  }

  const out: Element[] = []
  // 端蓋必須排在父型材之前
  for (const a of doc.accessories) {
    if (a.type === 'cornerpiece') {
      const el = object(a.id, 'CornerPiece')
      setText(el, 'template', a.code)
      setText(el, 'transform', matrixString(a.position!, a.quaternion!, false))
      out.push(el)
      continue
    }
    const host = a.hostId ? doc.profiles.find((p) => p.id === a.hostId) : undefined
    const el = object(a.id, a.type === 'endcap' ? 'Cover' : 'SlotAccessory')
    setText(el, 'profile', a.code)
    if (host) {
      const axis = new Vector3(0, 1, 0).applyQuaternion(new Quaternion(...host.quaternion))
      const at = new Vector3(...host.position).addScaledVector(axis, a.end === 'end' ? host.length : 0)
      setText(el, 'orient', a.end === 'end' ? 'top' : 'bot')
      place(el, [at.x, at.y, at.z], host.quaternion)
    } else place(el, a.position!, a.quaternion!)
    out.push(el)
  }

  for (const p of doc.profiles) {
    const el = object(p.id, 'Profile')
    const spec = getSpec(p.spec)
    const q = new Quaternion(...p.quaternion)
    if (p.swapped) q.multiply(ROLL.clone().invert())
    setText(el, 'height', String(p.length / CM))
    setText(el, 'width', String((p.swapped ? spec.z : spec.x) / CM))
    setText(el, 'length', String((p.swapped ? spec.x : spec.z) / CM))
    if (!originals.has(p.id)) setText(el, 'profile', spec.sceneName)
    setText(el, 'black_finish', p.black ? '1' : '0')
    for (const [tag, end] of [['topcoverid', 'end'], ['botcoverid', 'start']]) {
      const cap = doc.accessories.find((a) => a.type === 'endcap' && a.hostId === p.id && a.end === end)
      const old = kid(el, tag)
      if (cap) setText(el, tag, ids.get(cap.id)!)
      else if (old) el.removeChild(old)
    }
    place(el, p.position, [q.x, q.y, q.z, q.w])
    out.push(el)
  }

  for (const panel of doc.panels) out.push(writePanel(panel, object(panel.id, 'Panel'), place))

  // 解讀不了的物件原樣保留
  const known = new Set(doc.scene ? parseKnownIds(doc.scene.source) : [])
  for (const [id, el] of originals) if (!known.has(id)) out.push(el)

  clear(objects)
  for (const el of out) objects.appendChild(el)

  clear(connections)
  const alive = new Set(ids.values())
  const covered = new Set<string>()
  for (const set of oldSets) {
    const src = text(set, 'src_id'), dst = text(set, 'dst_id')
    if (!alive.has(src) || !alive.has(dst)) continue
    const key = jointKey(src, dst)
    if (doc.joints[key] && !doc.joints[key].internal) continue
    covered.add(key)
    connections.appendChild(set)
  }
  for (const [key, choice] of Object.entries(doc.joints)) {
    const [a, b] = key.split('|')
    const src = ids.get(a), dst = ids.get(b)
    if (!choice.internal || !src || !dst || covered.has(jointKey(src, dst))) continue
    const set = connections.appendChild(xml.createElement('connectorset')) as Element
    setText(set, 'src_id', src)
    setText(set, 'dst_id', dst)
    setText(set, 'data', `CT_THREAD_TO_SLOT,${choice.code ?? ''},R0,0,0,,,0,0.0,${src},${dst},0,`)
  }
  setText(root, 'design_title', doc.name)
  return new XMLSerializer().serializeToString(xml)
}

/** 原始檔中「本模組讀得懂」的物件 id（讀得懂的若不在文件裡，代表使用者刪掉了） */
function parseKnownIds(source: string): string[] {
  const objects = kid(parseXml(source), 'objects')
  return (objects ? kids(objects, 'object') : [])
    .filter((o) => (text(o, 'type') === 'CornerPiece' ? pose(text(o, 'transform'), false) : pose(text(o, 'rotation'), true)))
    .map((o) => text(o, 'id'))
}

function writePanel(panel: Panel, el: Element, place: (el: Element, p: V3, q: Quat) => void): Element {
  const xml = el.ownerDocument!
  setText(el, 'profile', panel.material)
  setText(el, 'points_count', String(panel.points.length))
  let contour = kid(el, 'contour')
  if (!contour) contour = el.appendChild(xml.createElement('contour')) as Element
  clear(contour)
  for (const [x, y] of panel.points) {
    const v = contour.appendChild(xml.createElement('Vector3d')) as Element
    setText(v, 'x', String(x / CM))
    setText(v, 'y', String(y / CM))
    setText(v, 'z', '0.0')
  }
  if (panel.color) setText(el, 'cust_color', `${panel.color}ff`)
  place(el, panel.position, panel.quaternion)
  return el
}

export type { Profile }

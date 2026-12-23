/** 編輯指令：全部是 (doc, …) => 新 doc 的純函式，供復原堆疊使用。 */
import { Matrix4, Quaternion, Vector3 } from 'three'
import { arr, axisOf, clean, obb, unionBox, vec } from './geometry'
import { getSpec } from './catalog'
import type { Accessory, AccessoryType, Doc, JointChoice, Panel, Profile, V3 } from './model'

export const MIN_LENGTH = 10
export const MAX_LENGTH = 6000
export const clampLength = (v: number) => clean(Math.min(MAX_LENGTH, Math.max(MIN_LENGTH, v)))

export function nextId(doc: Doc): string {
  const used = new Set([...doc.profiles, ...doc.accessories, ...doc.panels].map((i) => i.id))
  let n = used.size + 1
  while (used.has(String(n))) n++
  return String(n)
}

export function addProfile(doc: Doc, profile: Profile): { doc: Doc; id: string } {
  const id = nextId(doc)
  return { id, doc: { ...doc, profiles: [...doc.profiles, { ...profile, id, length: clampLength(profile.length) }] } }
}

const mapProfiles = (doc: Doc, ids: string[], fn: (p: Profile) => Profile): Doc =>
  ({ ...doc, profiles: doc.profiles.map((p) => (ids.includes(p.id) ? fn(p) : p)) })

/** amount > 0 加長；拉動 end 那一端，另一端不動 */
export function stretch(doc: Doc, id: string, end: 'start' | 'end', amount: number): Doc {
  return mapProfiles(doc, [id], (p) => {
    const length = clampLength(p.length + amount)
    const position = end === 'start' ? arr(vec(p.position).addScaledVector(axisOf(p), p.length - length)) : p.position
    return { ...p, length, position }
  })
}

export const setLength = (doc: Doc, id: string, length: number) => {
  const p = doc.profiles.find((q) => q.id === id)
  return p ? stretch(doc, id, 'end', length - p.length) : doc
}

export function patchProfiles(doc: Doc, ids: string[], patch: Partial<Pick<Profile, 'spec' | 'black' | 'name'>>): Doc {
  return mapProfiles(doc, ids, (p) => ({ ...p, ...patch }))
}

export function move(doc: Doc, ids: string[], delta: V3): Doc {
  const shift = (p: V3): V3 => arr(vec(p).add(vec(delta)))
  return {
    ...doc,
    profiles: doc.profiles.map((p) => (ids.includes(p.id) ? { ...p, position: shift(p.position) } : p)),
    accessories: doc.accessories.map((a) => (a.position && ids.includes(a.id) ? { ...a, position: shift(a.position) } : a)),
    panels: doc.panels.map((p) => (ids.includes(p.id) ? { ...p, position: shift(p.position) } : p)),
  }
}

export function rotate(doc: Doc, ids: string[], axis: V3, angle: number): Doc {
  const picked = doc.profiles.filter((p) => ids.includes(p.id))
  const loose = [...doc.accessories, ...doc.panels].filter((i) => ids.includes(i.id) && i.position)
  if (!picked.length && !loose.length) return doc
  const center = picked.length ? unionBox(picked).getCenter(new Vector3()) : vec(loose[0].position!)
  const q = new Quaternion().setFromAxisAngle(vec(axis), angle)
  const turn = <T extends { position?: V3; quaternion?: [number, number, number, number] }>(i: T): T => {
    if (!i.position || !i.quaternion) return i
    const position = arr(vec(i.position).sub(center).applyQuaternion(q).add(center))
    const r = q.clone().multiply(new Quaternion(...i.quaternion))
    return { ...i, position, quaternion: [r.x, r.y, r.z, r.w] }
  }
  return {
    ...doc,
    profiles: doc.profiles.map((p) => (ids.includes(p.id) ? turn(p) : p)),
    accessories: doc.accessories.map((a) => (ids.includes(a.id) ? turn(a) : a)),
    panels: doc.panels.map((p) => (ids.includes(p.id) ? turn(p) : p)),
  }
}

export function remove(doc: Doc, ids: string[]): Doc {
  const gone = new Set(ids)
  return {
    ...doc,
    profiles: doc.profiles.filter((p) => !gone.has(p.id)),
    accessories: doc.accessories.filter((a) => !gone.has(a.id) && !(a.hostId && gone.has(a.hostId))),
    panels: doc.panels.filter((p) => !gone.has(p.id)),
    joints: Object.fromEntries(Object.entries(doc.joints).filter(([k]) => !k.split('|').some((id) => gone.has(id)))),
  }
}

export function duplicate(doc: Doc, ids: string[], offset: V3): { doc: Doc; ids: string[] } {
  return paste(doc, copy(doc, ids), offset)
}

export type Clipboard = Pick<Doc, 'profiles' | 'accessories' | 'panels' | 'joints'>

export function copy(doc: Doc, ids: string[]): Clipboard {
  const sel = new Set(ids)
  return {
    profiles: doc.profiles.filter((p) => sel.has(p.id)),
    accessories: doc.accessories.filter((a) => sel.has(a.id) || (a.hostId && sel.has(a.hostId))),
    panels: doc.panels.filter((p) => sel.has(p.id)),
    joints: Object.fromEntries(Object.entries(doc.joints).filter(([k]) => k.split('|').every((id) => sel.has(id)))),
  }
}

export function paste(doc: Doc, clip: Clipboard, offset: V3): { doc: Doc; ids: string[] } {
  let out = doc
  const map = new Map<string, string>()
  const ids: string[] = []
  const shift = (p: V3): V3 => arr(vec(p).add(vec(offset)))
  for (const p of clip.profiles) {
    const id = nextId(out)
    map.set(p.id, id)
    ids.push(id)
    out = { ...out, profiles: [...out.profiles, { ...p, id, position: shift(p.position) }] }
  }
  for (const a of clip.accessories) {
    if (a.hostId && !map.has(a.hostId)) continue
    const id = nextId(out)
    if (!a.hostId) ids.push(id)
    out = { ...out, accessories: [...out.accessories, { ...a, id, ...(a.hostId && { hostId: map.get(a.hostId) }), ...(a.position && { position: shift(a.position) }) }] }
  }
  for (const p of clip.panels) {
    const id = nextId(out)
    ids.push(id)
    out = { ...out, panels: [...out.panels, { ...p, id, position: shift(p.position) }] }
  }
  const joints = { ...out.joints }
  for (const [key, choice] of Object.entries(clip.joints)) {
    const [a, b] = key.split('|').map((k) => map.get(k))
    if (a && b) joints[a < b ? `${a}|${b}` : `${b}|${a}`] = choice
  }
  return { doc: { ...out, joints }, ids }
}

export function addHosted(doc: Doc, hostId: string, end: 'start' | 'end', type: AccessoryType): { doc: Doc; id: string } {
  const host = doc.profiles.find((p) => p.id === hostId)
  if (!host) return { doc, id: '' }
  const rest = doc.accessories.filter((a) => !(a.hostId === hostId && a.end === end))
  const id = nextId(doc)
  const item: Accessory = { id, type, code: '', size: getSpec(host.spec).series, hostId, end }
  return { id, doc: { ...doc, accessories: [...rest, item] } }
}

export const removeHosted = (doc: Doc, hostId: string, end: 'start' | 'end'): Doc =>
  ({ ...doc, accessories: doc.accessories.filter((a) => !(a.hostId === hostId && a.end === end)) })

export const setJoint = (doc: Doc, key: string, choice: JointChoice): Doc => ({ ...doc, joints: { ...doc.joints, [key]: choice } })

export function setHidden(doc: Doc, ids: string[] | 'all', hidden: boolean): Doc {
  const apply = <T extends { id: string; hidden?: boolean }>(list: T[]) =>
    list.map((i) => (ids === 'all' || ids.includes(i.id) ? { ...i, hidden: hidden || undefined } : i))
  return { ...doc, profiles: apply(doc.profiles), accessories: apply(doc.accessories), panels: apply(doc.panels) }
}

/** 在選取型材圍出的範圍外側蓋一片板（水平框→頂面，直立框→外側面） */
export function addPanelBetween(doc: Doc, ids: string[], thickness = 12): { doc: Doc; id: string } | null {
  const picked = doc.profiles.filter((p) => ids.includes(p.id))
  if (picked.length < 2) return null
  const box = unionBox(picked)
  const centers = picked.map((p) => obb(p).center)
  const spread = (['x', 'y', 'z'] as const).map((a) => Math.max(...centers.map((c) => c[a])) - Math.min(...centers.map((c) => c[a])))
  // 法線：型材中心分佈最薄、且第一根型材沒有沿著它跑的那個軸
  const along = axisOf(picked[0])
  const n = ([1, 0, 2] as const).filter((i) => Math.abs(along.getComponent(i)) < 0.5).sort((a, b) => spread[a] - spread[b])[0]
  if (n === undefined || spread[n] > 1) return null
  const normal = new Vector3().setComponent(n, 1)
  const u = new Vector3().setComponent(([0, 1, 2] as const).find((i) => i !== n && Math.abs(along.getComponent(i)) >= 0.5) ?? (n + 1) % 3, 1)
  const v = new Vector3().crossVectors(normal, u)
  const size = box.getSize(new Vector3())
  const extent = (d: Vector3) => Math.abs(d.x) * size.x + Math.abs(d.y) * size.y + Math.abs(d.z) * size.z
  const w = clean(extent(u)), h = clean(extent(v))
  const corner = box.getCenter(new Vector3()).addScaledVector(u, -w / 2).addScaledVector(v, -h / 2).addScaledVector(normal, size.getComponent(n) / 2)
  const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(u, v, normal))
  const id = nextId(doc)
  const panel: Panel = { id, material: '鋁複合板', thickness, points: [[0, 0], [w, 0], [w, h], [0, h]], position: arr(corner), quaternion: [q.x, q.y, q.z, q.w], color: '#c9b99a' }
  return { id, doc: { ...doc, panels: [...doc.panels, panel] } }
}

export const FOOT_HEIGHT = 50
export const CASTER_HEIGHT = 102

/** 腳件或型材低於地面時，整體抬高到剛好落地 */
export function restOnGround(doc: Doc): Doc {
  if (!doc.profiles.length) return doc
  let lowest = unionBox(doc.profiles).min.y
  for (const a of doc.accessories) {
    const host = doc.profiles.find((p) => p.id === a.hostId)
    if (!host || (a.type !== 'foot' && a.type !== 'caster')) continue
    const axis = axisOf(host)
    const y = host.position[1] + (a.end === 'end' ? axis.y * host.length : 0)
    lowest = Math.min(lowest, y - (a.type === 'foot' ? FOOT_HEIGHT : CASTER_HEIGHT))
  }
  if (lowest >= -0.001) return doc
  return move(doc, [...doc.profiles, ...doc.accessories, ...doc.panels].map((i) => i.id), [0, -lowest, 0])
}

/** 匯入的設計常離原點很遠：整體平移到原點上方、最低點貼地（不改相對幾何） */
export function recenter(doc: Doc): Doc {
  if (!doc.profiles.length) return doc
  const box = unionBox(doc.profiles)
  const c = box.getCenter(new Vector3())
  let lowest = box.min.y
  for (const a of doc.accessories) {
    if (!a.position || !a.quaternion || (a.type !== 'foot' && a.type !== 'caster')) continue
    const reach = new Vector3(0, a.type === 'foot' ? FOOT_HEIGHT : CASTER_HEIGHT, 0).applyQuaternion(new Quaternion(...a.quaternion))
    lowest = Math.min(lowest, a.position[1] + reach.y)
  }
  return move(doc, [...doc.profiles, ...doc.accessories, ...doc.panels].map((i) => i.id), arr(new Vector3(-c.x, -lowest, -c.z)))
}

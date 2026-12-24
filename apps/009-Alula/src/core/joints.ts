import { Vector3 } from 'three'
import { getSpec } from './catalog'
import { arr, axisOf, inside, obb, profileEnds, vec, type Obb } from './geometry'
import { jointKey, type Doc, type JointChoice, type Profile, type V3 } from './model'

export interface Joint {
  key: string
  /** 用端面頂上來的型材 */
  butt: string
  buttEnd: 'start' | 'end'
  host: string
  hostEnd?: 'start' | 'end'
  point: V3
  /** host 接觸面的外法線 */
  normal: V3
}

const TOL = 0.6

export function findJoints(doc: Doc): Joint[] {
  const boxes = new Map(doc.profiles.map((p) => [p.id, obb(p)]))
  const out = new Map<string, Joint>()
  for (const a of doc.profiles) {
    const ends = profileEnds(a)
    ends.forEach((point, i) => {
      const outward = point.clone().sub(ends[1 - i]).normalize()
      for (const b of doc.profiles) {
        if (a.id === b.id || out.has(jointKey(a.id, b.id))) continue
        const box = boxes.get(b.id)!
        if (!box.aabb.clone().expandByScalar(TOL).containsPoint(point) || !inside(box, point, TOL)) continue
        const face = faceAt(box, point, outward)
        if (!face) continue
        out.set(jointKey(a.id, b.id), {
          key: jointKey(a.id, b.id), butt: a.id, buttEnd: i ? 'end' : 'start', host: b.id,
          hostEnd: face.hostEnd, point: arr(point), normal: arr(face.normal),
        })
      }
    })
  }
  return [...out.values()]
}

/** point 落在 box 的哪個面上，且 outward 是往那個面裡頂 */
function faceAt(box: Obb, point: Vector3, outward: Vector3) {
  const d = point.clone().sub(box.center)
  for (const i of [0, 2, 1]) {
    const local = d.dot(box.axes[i])
    if (Math.abs(Math.abs(local) - box.half[i]) > TOL) continue
    const normal = box.axes[i].clone().multiplyScalar(Math.sign(local))
    if (outward.dot(normal) > -0.25) continue
    return { normal, hostEnd: i === 1 ? ((local > 0 ? 'end' : 'start') as 'start' | 'end') : undefined }
  }
  return null
}

export const choiceFor = (doc: Doc, key: string): JointChoice =>
  doc.joints[key] ?? { internal: doc.autoConnect, brackets: [] }

export interface BracketSite {
  index: number
  /** 內角頂點 */
  position: V3
  /** 由型材側面朝外 */
  normal: V3
  /** host 面朝外 */
  outward: V3
}

/** 型材四個側面中，host 有延伸出去、角碼靠得住的內角 */
export function bracketSites(doc: Doc, joint: Joint): BracketSite[] {
  const butt = doc.profiles.find((p) => p.id === joint.butt)
  const host = doc.profiles.find((p) => p.id === joint.host)
  if (!butt || !host) return []
  const a = obb(butt), h = obb(host)
  const n = vec(joint.normal)
  const sides: [Vector3, number][] = [
    [a.axes[0].clone(), a.half[0]], [a.axes[0].clone().negate(), a.half[0]],
    [a.axes[2].clone(), a.half[2]], [a.axes[2].clone().negate(), a.half[2]],
  ]
  return sides.flatMap(([d, half], index) => {
    const corner = vec(joint.point).addScaledVector(d, half)
    const probe = corner.clone().addScaledVector(d, 10).addScaledVector(n, -1)
    return inside(h, probe, 0) ? [{ index, position: arr(corner), normal: arr(d), outward: joint.normal }] : []
  })
}

export interface Connector {
  kind: 'internal' | 'bracket'
  series: number
  joint: Joint
  site?: BracketSite
  code?: string
}

const seriesOf = (p?: Profile) => getSpec(p?.spec ?? '4040').series

export function activeConnectors(doc: Doc, joints = findJoints(doc)): Connector[] {
  const byId = new Map(doc.profiles.map((p) => [p.id, p]))
  return joints.flatMap((joint) => {
    const choice = choiceFor(doc, joint.key)
    const series = Math.min(seriesOf(byId.get(joint.butt)), seriesOf(byId.get(joint.host)))
    const list: Connector[] = choice.internal ? [{ kind: 'internal', series, joint, code: choice.code }] : []
    if (choice.brackets.length) {
      for (const site of bracketSites(doc, joint))
        if (choice.brackets.includes(site.index)) list.push({ kind: 'bracket', series, joint, site })
    }
    return list
  })
}

/** 使用者或匯入檔宣告、但不是端面頂接（側面貼合鎖固）的連接：只計數，型材分開就不算 */
export function sideLinks(doc: Doc, joints = findJoints(doc)): { key: string; series: number; code?: string }[] {
  const found = new Set(joints.map((j) => j.key))
  const byId = new Map(doc.profiles.map((p) => [p.id, p]))
  return Object.entries(doc.joints).flatMap(([key, choice]) => {
    const [a, b] = key.split('|').map((id) => byId.get(id))
    if (!choice.internal || found.has(key) || !a || !b || !obb(a).aabb.expandByScalar(TOL).intersectsBox(obb(b).aabb)) return []
    return [{ key, series: Math.min(seriesOf(a), seriesOf(b)), code: choice.code }]
  })
}

export function freeEnds(doc: Doc, joints = findJoints(doc)): { id: string; end: 'start' | 'end' }[] {
  const used = new Set(joints.flatMap((j) => [`${j.butt}:${j.buttEnd}`, `${j.host}:${j.hostEnd}`]))
  return doc.profiles.flatMap((p) => (['start', 'end'] as const).filter((e) => !used.has(`${p.id}:${e}`)).map((end) => ({ id: p.id, end })))
}

export interface EndCut { id: string; end: 'start' | 'end'; normal: V3; angle: number }

/** 斜著頂上別根型材的端面要切成和對方的面貼平 */
export function endCuts(doc: Doc, joints = findJoints(doc)): EndCut[] {
  return joints.flatMap((j) => {
    const p = doc.profiles.find((q) => q.id === j.butt)!
    const dot = Math.min(1, Math.abs(axisOf(p).dot(vec(j.normal))))
    const angle = Math.round((Math.acos(dot) * 1800) / Math.PI) / 10
    return angle > 0.5 ? [{ id: p.id, end: j.buttEnd, normal: j.normal, angle }] : []
  })
}

import { Box3, Vector3 } from 'three'
import type { Spec } from './catalog'
import { getSpec } from './catalog'
import { arr, clean, inside, makeProfile, obb, unionBox, vec } from './geometry'
import type { Doc, V3 } from './model'

const THRESHOLD = 15
const AXES = ['x', 'y', 'z'] as const
export const toGrid = (v: number, grid: number) => Math.round(v / grid) * grid + 0

export interface Hit { point: V3; profileId?: string; normal?: V3 }
export interface StartSnap { point: V3; normal?: V3; ground?: boolean; label: string }

export function snapStart(doc: Doc, hit: Hit, spec: Spec, grid: number): StartSnap {
  const host = doc.profiles.find((p) => p.id === hit.profileId)
  if (!host || !hit.normal) {
    const [x, , z] = hit.point
    return { point: [toGrid(x, grid), spec.z / 2, toGrid(z, grid)], ground: true, label: '地面格點' }
  }
  const box = obb(host)
  const hostSpec = getSpec(host.spec)
  const normal = vec(hit.normal).normalize()
  const local = vec(hit.point).sub(box.center)
  const faceAxis = [0, 1, 2].reduce((best, i) => (Math.abs(normal.dot(box.axes[i])) > Math.abs(normal.dot(box.axes[best])) ? i : best), 0)

  if (faceAxis === 1) {
    const point = box.center.clone().addScaledVector(box.axes[1], Math.sign(normal.dot(box.axes[1])) * box.half[1])
    return { point: arr(point), normal: arr(normal), label: '端面中心' }
  }

  // 橫向：吸附槽口中心線
  const side = faceAxis === 0 ? 2 : 0
  const width = side === 0 ? hostSpec.x : hostSpec.z
  const n = Math.max(1, Math.round(width / hostSpec.series))
  const lines = Array.from({ length: n }, (_, i) => -width / 2 + (width / n) * (i + 0.5))
  const lateral = local.dot(box.axes[side])
  const slot = lines.reduce((a, b) => (Math.abs(b - lateral) < Math.abs(a - lateral) ? b : a))

  // 沿長度：齊平端面 > 中點 > 格點
  const trial = makeProfile(spec.id, hit.point, arr(vec(hit.point).addScaledVector(normal, 100)))
  const size = obb(trial).aabb.getSize(new Vector3())
  const half = (Math.abs(box.axes[1].x) * size.x + Math.abs(box.axes[1].y) * size.y + Math.abs(box.axes[1].z) * size.z) / 2
  const fromStart = local.dot(box.axes[1]) + host.length / 2
  const targets: [number, string][] = [[half, '齊平端面'], [host.length - half, '齊平端面'], [host.length / 2, '中點']]
  const near = targets.filter(([t]) => Math.abs(t - fromStart) <= THRESHOLD).sort((a, b) => Math.abs(a[0] - fromStart) - Math.abs(b[0] - fromStart))[0]
  const along = near ? near[0] : Math.min(host.length, Math.max(0, toGrid(fromStart, grid)))

  const point = box.center.clone()
    .addScaledVector(box.axes[faceAxis], Math.sign(normal.dot(box.axes[faceAxis])) * box.half[faceAxis])
    .addScaledVector(box.axes[side], slot)
    .addScaledVector(box.axes[1], along - host.length / 2)
  return { point: arr(point), normal: arr(normal), label: near ? `槽中心・${near[1]}` : '槽中心' }
}

export interface EndSnap { length: number; label: string; guide?: [V3, V3] }

export function snapEnd(doc: Doc, start: V3, dir: V3, raw: number, spec: Spec, grid: number): EndSnap {
  const origin = vec(start), d = vec(dir).normalize()
  const boxes = doc.profiles.map((p) => obb(p).aabb)

  // 1. 頂到其他型材表面
  const trial = makeProfile(spec.id, start, arr(origin.clone().addScaledVector(d, 1)))
  const half = obb({ ...trial, length: 0 }).aabb.getSize(new Vector3()).multiplyScalar(0.5)
  const hits: number[] = []
  for (const box of boxes) {
    const grown = box.clone()
    for (const a of AXES) if (Math.abs(d[a]) < 0.5) { grown.min[a] -= half[a] - 1; grown.max[a] += half[a] - 1 }
    const t = rayBox(origin, d, grown)
    if (t !== null && t > 1) hits.push(t)
  }
  const nearest = (list: number[]) => list.filter((t) => Math.abs(t - raw) <= THRESHOLD).sort((a, b) => Math.abs(a - raw) - Math.abs(b - raw))[0]
  const hit = nearest(hits)
  if (hit !== undefined) return { length: clean(hit), label: '頂到型材' }

  // 2. 與其他型材端面／側面對齊
  const axis = AXES.find((a) => Math.abs(d[a]) > 0.999)
  if (axis) {
    let best: { t: number; point: Vector3 } | undefined
    for (const box of boxes) {
      for (const value of [box.min[axis], box.max[axis]]) {
        const t = (value - origin[axis]) * Math.sign(d[axis])
        if (t > 1 && Math.abs(t - raw) <= THRESHOLD && (!best || Math.abs(t - raw) < Math.abs(best.t - raw))) {
          const point = box.getCenter(new Vector3())
          point[axis] = value
          best = { t, point }
        }
      }
    }
    if (best) return { length: clean(best.t), label: '端面對齊', guide: [arr(origin.clone().addScaledVector(d, best.t)), arr(best.point)] }
  }
  return { length: Math.max(grid, toGrid(raw, grid)), label: '' }
}

function rayBox(o: Vector3, d: Vector3, box: Box3): number | null {
  let near = -Infinity, far = Infinity
  for (const a of AXES) {
    if (Math.abs(d[a]) < 1e-9) {
      if (o[a] < box.min[a] || o[a] > box.max[a]) return null
      continue
    }
    const t1 = (box.min[a] - o[a]) / d[a], t2 = (box.max[a] - o[a]) / d[a]
    near = Math.max(near, Math.min(t1, t2))
    far = Math.min(far, Math.max(t1, t2))
  }
  return near <= far ? near : null
}

export interface MoveSnap { delta: V3; label: string; gap?: number; guide?: [V3, V3] }

export function snapMove(doc: Doc, ids: string[], delta: V3, grid: number): MoveSnap {
  const moving = doc.profiles.filter((p) => ids.includes(p.id))
  const out: V3 = [...delta]
  let label = '', guide: [V3, V3] | undefined
  if (!moving.length) return { delta: [toGrid(delta[0], grid), toGrid(delta[1], grid), toGrid(delta[2], grid)], label }
  const others = doc.profiles.filter((p) => !ids.includes(p.id)).map((p) => obb(p).aabb)
  const base = unionBox(moving)

  AXES.forEach((axis, i) => {
    if (!delta[i]) return
    const box = base.clone().translate(vec(delta))
    let best: { adjust: number; label: string; target: Box3 } | undefined
    const consider = (adjust: number, l: string, target: Box3) => {
      if (Math.abs(adjust) <= THRESHOLD - 3 && (!best || Math.abs(adjust) < Math.abs(best.adjust))) best = { adjust, label: l, target }
    }
    for (const other of others) {
      consider(other.max[axis] - box.min[axis], '貼合', other)
      consider(other.min[axis] - box.max[axis], '貼合', other)
      consider(other.min[axis] - box.min[axis], '對齊', other)
      consider(other.max[axis] - box.max[axis], '對齊', other)
      consider((other.min[axis] + other.max[axis] - box.min[axis] - box.max[axis]) / 2, '置中', other)
    }
    if (axis === 'y') consider(-box.min.y, '貼地', box)
    if (best) {
      out[i] = clean(delta[i] + best.adjust)
      label = best.label
      guide = [arr(base.clone().translate(vec(out)).getCenter(new Vector3())), arr(best.target.getCenter(new Vector3()))]
    } else out[i] = toGrid(delta[i], grid)
  })

  // 移動軸上到鄰居的淨距
  const box = base.clone().translate(vec(out))
  let gap: number | undefined
  AXES.forEach((axis, i) => {
    if (!delta[i]) return
    for (const other of others) {
      const overlap = AXES.every((a) => a === axis || (other.min[a] < box.max[a] - 0.5 && other.max[a] > box.min[a] + 0.5))
      const g = Math.max(other.min[axis] - box.max[axis], box.min[axis] - other.max[axis])
      if (overlap && g >= -0.01 && (gap === undefined || g < gap)) gap = clean(g)
    }
  })
  return { delta: out, label, gap, guide }
}

export { inside }

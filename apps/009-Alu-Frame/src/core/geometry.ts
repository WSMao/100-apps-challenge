import { Box3, Matrix4, Quaternion, Vector3 } from 'three'
import { getSpec } from './catalog'
import type { Profile, V3 } from './model'

export const vec = (v: V3) => new Vector3(...v)
export const arr = (v: Vector3): V3 => [clean(v.x), clean(v.y), clean(v.z)]
export const clean = (v: number) => Math.round(v * 1000) / 1000 + 0
export const quat = (q: [number, number, number, number]) => new Quaternion(...q)

/** 方向 → 姿態：水平型材寬邊朝上（承重方向），直立型材寬邊沿世界 X。 */
export function orientation(direction: Vector3, roll = 0): [number, number, number, number] {
  const y = direction.clone().normalize()
  const ref = Math.abs(y.y) > 0.99 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0)
  const x = ref.addScaledVector(y, -ref.dot(y)).normalize()
  const z = new Vector3().crossVectors(x, y)
  const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z))
  if (roll) q.premultiply(new Quaternion().setFromAxisAngle(y, roll))
  return [q.x, q.y, q.z, q.w]
}

export function makeProfile(spec: string, from: V3, to: V3, roll = 0): Profile {
  const d = vec(to).sub(vec(from))
  return { id: '', spec, length: clean(d.length()), position: [...from], quaternion: orientation(d, roll) }
}

export const axisOf = (p: Profile) => new Vector3(0, 1, 0).applyQuaternion(quat(p.quaternion))

export function profileEnds(p: Profile): [Vector3, Vector3] {
  const start = vec(p.position)
  return [start, start.clone().addScaledVector(axisOf(p), p.length)]
}

export interface Obb {
  center: Vector3
  axes: [Vector3, Vector3, Vector3]
  half: [number, number, number]
  aabb: Box3
}

export function obb(p: Profile): Obb {
  const s = getSpec(p.spec)
  const q = quat(p.quaternion)
  const axes = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)].map((v) => v.applyQuaternion(q)) as Obb['axes']
  const half: Obb['half'] = [s.x / 2, p.length / 2, s.z / 2]
  const center = vec(p.position).addScaledVector(axes[1], p.length / 2)
  const ext = new Vector3()
  axes.forEach((a, i) => ext.add(new Vector3(Math.abs(a.x), Math.abs(a.y), Math.abs(a.z)).multiplyScalar(half[i])))
  return { center, axes, half, aabb: new Box3(center.clone().sub(ext), center.clone().add(ext)) }
}

export function inside(box: Obb, point: Vector3, tol = 0.5): boolean {
  const d = point.clone().sub(box.center)
  return box.axes.every((a, i) => Math.abs(d.dot(a)) <= box.half[i] + tol)
}

export function unionBox(profiles: Profile[]): Box3 {
  const box = new Box3()
  for (const p of profiles) box.union(obb(p).aabb)
  return box
}

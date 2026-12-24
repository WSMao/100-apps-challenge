import { SERIES, type Spec } from './catalog'

export type P2 = [number, number]
export interface Section {
  outline: P2[]
  /** 每個槽的中心（在外表面上） */
  slots: P2[]
  holes: { center: P2; radius: number }[]
}

/** 參數化 T-slot 截面，座標為型材局部 (X, Z)，原點在中心。 */
export function sectionShape(spec: Spec): Section {
  const s = SERIES[spec.series] ?? SERIES[40]
  const count = (size: number) => Math.max(1, Math.round(size / s.module))
  const nx = count(spec.x), nz = count(spec.z)
  const stepX = spec.x / nx, stepZ = spec.z / nz
  const centers = (n: number, step: number, size: number) => Array.from({ length: n }, (_, i) => -size / 2 + step / 2 + i * step)

  const k = Math.min(1, Math.min(stepX, stepZ) / s.module)
  const a = (s.slot / 2) * k, b = (s.cavity / 2) * k, t = s.lip * k, d = s.depth * k, core = s.module * 0.135 * k
  // (u, v)：u 沿邊前進、v 向內
  const profile: P2[] = [[-a, 0], [-a, t], [-b, t], [-b, t + k], [-core, d], [core, d], [b, t + k], [b, t], [a, t], [a, 0]]

  const hx = spec.x / 2, hz = spec.z / 2
  const edges: { from: P2; along: P2; inward: P2; length: number; at: number[] }[] = [
    { from: [-hx, -hz], along: [1, 0], inward: [0, 1], length: spec.x, at: centers(nx, stepX, spec.x) },
    { from: [hx, -hz], along: [0, 1], inward: [-1, 0], length: spec.z, at: centers(nz, stepZ, spec.z) },
    { from: [hx, hz], along: [-1, 0], inward: [0, -1], length: spec.x, at: centers(nx, stepX, spec.x) },
    { from: [-hx, hz], along: [0, -1], inward: [1, 0], length: spec.z, at: centers(nz, stepZ, spec.z) },
  ]
  const outline: P2[] = []
  const slots: P2[] = []
  for (const e of edges) {
    const point = (u: number, v: number): P2 => [e.from[0] + e.along[0] * u + e.inward[0] * v, e.from[1] + e.along[1] * u + e.inward[1] * v]
    outline.push(e.from)
    for (const c of e.at) {
      const u = c + e.length / 2
      slots.push(point(u, 0))
      for (const [du, v] of profile) outline.push(point(u + du, v))
    }
  }
  const holes = centers(nx, stepX, spec.x).flatMap((x) => centers(nz, stepZ, spec.z).map((z) => ({ center: [x, z] as P2, radius: (s.bore / 2) * k })))
  return { outline, slots, holes }
}

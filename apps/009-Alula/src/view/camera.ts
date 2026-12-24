/** 環繞相機的純運算。yaw 繞 Y 軸（0 = 從 +Z 看），pitch 俯角。 */
import { Vector3 } from 'three'

export interface View { target: Vector3; distance: number; yaw: number; pitch: number }

export const VIEWS = {
  iso: { yaw: Math.PI / 4, pitch: Math.atan(1 / Math.SQRT2) },
  front: { yaw: 0, pitch: 0 },
  side: { yaw: Math.PI / 2, pitch: 0 },
  top: { yaw: 0, pitch: Math.PI / 2 - 0.001 },
}
export type ViewName = keyof typeof VIEWS
export const FOV = 30
const LIMIT = Math.PI / 2 - 0.001

export const direction = (v: Pick<View, 'yaw' | 'pitch'>) =>
  new Vector3(Math.sin(v.yaw) * Math.cos(v.pitch), Math.sin(v.pitch), Math.cos(v.yaw) * Math.cos(v.pitch))

export const cameraPosition = (v: View) => v.target.clone().addScaledVector(direction(v), v.distance)

export const orbit = (v: View, dx: number, dy: number): View =>
  ({ ...v, yaw: v.yaw - dx * 0.006, pitch: Math.max(-LIMIT, Math.min(LIMIT, v.pitch + dy * 0.006)) })

export function pan(v: View, dx: number, dy: number, height: number): View {
  const scale = (2 * v.distance * Math.tan((FOV * Math.PI) / 360)) / Math.max(1, height)
  const forward = direction(v).negate()
  const right = new Vector3().crossVectors(forward, new Vector3(0, 1, 0)).normalize()
  const up = new Vector3().crossVectors(right, forward)
  return { ...v, target: v.target.clone().addScaledVector(right, -dx * scale).addScaledVector(up, dy * scale) }
}

export function zoomAt(v: View, factor: number, point?: Vector3): View {
  const distance = Math.max(50, Math.min(40000, v.distance * factor))
  const k = distance / v.distance
  return { ...v, distance, target: point ? point.clone().lerp(v.target, k) : v.target.clone() }
}

export function fitView(angles: Pick<View, 'yaw' | 'pitch'>, min: Vector3, max: Vector3, fov: number, aspect: number): View {
  const radius = Math.max(100, max.distanceTo(min) / 2)
  const half = (fov * Math.PI) / 360
  const narrow = Math.min(half, Math.atan(Math.tan(half) * aspect))
  return { yaw: angles.yaw, pitch: angles.pitch, target: min.clone().add(max).multiplyScalar(0.5), distance: (radius / Math.sin(narrow)) * 1.02 }
}

/** 滑鼠滾輪是整數大步進、只有 Y；觸控板是細小或帶 X 的連續值 */
export function classifyWheel(e: { deltaX: number; deltaY: number; deltaMode: number }): 'mouse' | 'trackpad' {
  if (e.deltaMode !== 0) return 'mouse'
  return e.deltaX === 0 && Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 50 ? 'mouse' : 'trackpad'
}

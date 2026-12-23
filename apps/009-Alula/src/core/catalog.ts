/** 通用歐規鋁型材尺寸（公開規格，非任何廠商 CAD 資料）。 */
export interface Series {
  module: number
  /** 槽口寬、唇厚、內腔寬、槽深、中心孔徑 (mm) */
  slot: number; lip: number; cavity: number; depth: number; bore: number
}

export const SERIES: Record<number, Series> = {
  20: { module: 20, slot: 6.2, lip: 1.8, cavity: 11.2, depth: 6.1, bore: 4.2 },
  30: { module: 30, slot: 8.2, lip: 2.2, cavity: 16.5, depth: 9, bore: 6.8 },
  40: { module: 40, slot: 8.2, lip: 4.3, cavity: 20, depth: 12.3, bore: 6.8 },
  45: { module: 45, slot: 10.2, lip: 4.5, cavity: 20, depth: 13, bore: 8 },
}

export interface Spec {
  id: string
  series: number
  /** 局部 X、局部 Z 尺寸 */
  x: number
  z: number
  /** 估算每米重量 (kg)，僅供參考 */
  kgPerM: number
  sceneName: string
  light?: boolean
}

const spec = (id: string, series: number, x: number, z: number, kgPerM: number, light = false): Spec => ({
  id, series, x, z, kgPerM, light,
  sceneName: `PROF${series}-${Math.min(x, z)}${Math.max(x, z)}${light ? 'L' : ''}`,
})

export const SPECS: Spec[] = [
  spec('2020', 20, 20, 20, 0.45), spec('2040', 20, 40, 20, 0.8),
  spec('3030', 30, 30, 30, 0.9), spec('3060', 30, 60, 30, 1.6),
  spec('4040', 40, 40, 40, 2.0), spec('4040L', 40, 40, 40, 1.5, true),
  spec('4080', 40, 80, 40, 3.6), spec('4080L', 40, 80, 40, 2.7, true),
  spec('4545', 45, 45, 45, 2.3), spec('4590', 45, 90, 45, 4.1),
]

const byId = new Map(SPECS.map((s) => [s.id, s]))

/** 型錄外的尺寸用 "寬x高" 表示（例如匯入的特殊截面）。 */
export function getSpec(id: string): Spec {
  const known = byId.get(id)
  if (known) return known
  const m = /^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/.exec(id)
  const x = m ? Number(m[1]) : 40
  const z = m ? Number(m[2]) : 40
  const series = [45, 40, 30, 20].find((s) => x % s === 0 && z % s === 0) ?? 40
  return { id, series, x, z, kgPerM: (x * z) / 800, sceneName: `PROF${series}-${Math.min(x, z)}${Math.max(x, z)}` }
}

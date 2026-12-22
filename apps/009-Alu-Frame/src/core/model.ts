/** 內部資料模型。單位 mm，右手系，Y 向上。型材沿局部 +Y 生長。 */
export type V3 = [number, number, number]
export type Quat = [number, number, number, number]

export interface Profile {
  id: string
  spec: string
  length: number
  position: V3
  quaternion: Quat
  name?: string
  black?: boolean
  hidden?: boolean
  /** 匯入時截面寬高與型錄相反，已在局部軸補 90°（回寫 .scene 時要還原） */
  swapped?: boolean
}

export type AccessoryType = 'endcap' | 'foot' | 'caster' | 'bracket' | 'plate' | 'tnut' | 'bolt' | 'cornerpiece' | 'other'

export interface Accessory {
  id: string
  type: AccessoryType
  code: string
  size: number
  /** 掛在型材端：姿態由型材推導 */
  hostId?: string
  end?: 'start' | 'end'
  /** 自由配件：絕對姿態 */
  position?: V3
  quaternion?: Quat
  hidden?: boolean
}

export interface Panel {
  id: string
  material: string
  thickness: number
  /** 局部 XY 平面輪廓，往局部 +Z 擠出 */
  points: [number, number][]
  position: V3
  quaternion: Quat
  color?: string
  hidden?: boolean
}

/** 接點的使用者覆寫；沒有紀錄時依 autoConnect 決定 */
export interface JointChoice {
  internal: boolean
  brackets: number[]
  code?: string
}

export interface SceneExtras {
  /** 原始 XML（objects 與 connection_data 清空前的整份文件） */
  source: string
}

export interface Doc {
  format: 'alu-frame'
  version: 1
  name: string
  autoConnect: boolean
  profiles: Profile[]
  accessories: Accessory[]
  panels: Panel[]
  joints: Record<string, JointChoice>
  hardware: { code: string; qty: number }[]
  scene?: SceneExtras
}

export const emptyDoc = (name = '未命名專案'): Doc => ({
  format: 'alu-frame', version: 1, name, autoConnect: true,
  profiles: [], accessories: [], panels: [], joints: {}, hardware: [],
})

export const jointKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`)

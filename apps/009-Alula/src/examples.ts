/** 內建範例：全部由程式依標準尺寸生成。 */
import { addHosted, addPanelBetween, addProfile, FOOT_HEIGHT, CASTER_HEIGHT } from './core/edit'
import { makeProfile } from './core/geometry'
import { emptyDoc, type Doc, type V3 } from './core/model'

interface Frame {
  name: string
  post: string
  beam: string
  w: number
  d: number
  h: number
  /** 橫框高度（框頂面） */
  levels: number[]
  base: number
}

/** 四柱 + 多層矩形框。柱中心距外緣半個柱寬，橫梁頂在柱側面。 */
function frame(f: Frame) {
  let doc: Doc = emptyDoc(f.name)
  const add = (spec: string, from: V3, to: V3) => {
    const r = addProfile(doc, makeProfile(spec, from, to))
    doc = r.doc
    return r.id
  }
  const s = Number(f.post.slice(0, 2)) // 柱截面邊長
  const tall = Number(f.beam.slice(2, 4)) // 橫梁高
  const x = f.w / 2 - s / 2, z = f.d / 2 - s / 2
  const posts = [[-x, -z], [x, -z], [x, z], [-x, z]].map(([px, pz]) => add(f.post, [px, f.base, pz], [px, f.base + f.h, pz]))
  const rings = f.levels.map((top) => {
    const y = f.base + top - tall / 2
    return [
      add(f.beam, [-x + s / 2, y, -z], [x - s / 2, y, -z]),
      add(f.beam, [-x + s / 2, y, z], [x - s / 2, y, z]),
      add(f.beam, [-x, y, -z + s / 2], [-x, y, z - s / 2]),
      add(f.beam, [x, y, -z + s / 2], [x, y, z - s / 2]),
    ]
  })
  return {
    get doc() { return doc },
    posts, rings,
    hosted(ids: string[], end: 'start' | 'end', type: 'endcap' | 'foot' | 'caster') {
      for (const id of ids) doc = addHosted(doc, id, end, type).doc
    },
    panel(ids: string[], material: string, color: string, thickness: number) {
      const r = addPanelBetween(doc, ids, thickness)
      if (r) doc = { ...r.doc, panels: r.doc.panels.map((p) => (p.id === r.id ? { ...p, material, color } : p)) }
    },
  }
}

export const EXAMPLES: { name: string; description: string; build: () => Doc }[] = [
  {
    name: '簡易工作台', description: '1200×600×750，4040 框架、木桌板、調整腳',
    build() {
      const f = frame({ name: '簡易工作台', post: '4040', beam: '4040', w: 1200, d: 600, h: 750, levels: [200, 750], base: FOOT_HEIGHT })
      f.hosted(f.posts, 'start', 'foot')
      f.hosted(f.posts, 'end', 'endcap')
      f.panel(f.rings[1], '木心板', '#c9a671', 25)
      return f.doc
    },
  },
  {
    name: '立方體機架', description: '400×400×400，2020',
    build() {
      const f = frame({ name: '立方體機架', post: '2020', beam: '2020', w: 400, d: 400, h: 400, levels: [20, 400], base: 0 })
      f.hosted(f.posts, 'end', 'endcap')
      return f.doc
    },
  },
  {
    name: '移動層架', description: '800×450×1200，三層、腳輪',
    build() {
      const f = frame({ name: '移動層架', post: '3030', beam: '3030', w: 800, d: 450, h: 1200, levels: [30, 615, 1200], base: CASTER_HEIGHT })
      f.hosted(f.posts, 'start', 'caster')
      f.hosted(f.posts, 'end', 'endcap')
      for (const ring of f.rings) f.panel(ring, '鋁複合板', '#aab4bd', 4)
      return f.doc
    },
  },
]

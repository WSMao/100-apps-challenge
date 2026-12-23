/** 文件 → Three.js 物件。幾何按規格快取，型材長度用 scale.y。 */
import * as THREE from 'three'
import { getSpec } from '../core/catalog'
import { CASTER_HEIGHT, FOOT_HEIGHT } from '../core/edit'
import { axisOf, orientation, profileEnds, quat, vec } from '../core/geometry'
import { activeConnectors, endCuts, findJoints, type Connector, type EndCut } from '../core/joints'
import type { Accessory, Doc, Panel, Profile } from '../core/model'
import { sectionShape } from '../core/section'

export const BLUE = 0x1f6feb
const ALU = 0xc3c9d0, BLACK = 0x34383e, DARK = 0x2b2f36, ZINC = 0x9aa1a9

const cache = new Map<string, { body: THREE.BufferGeometry; edges: THREE.BufferGeometry }>()

/** 單位長度、沿 +Y 的型材 */
function profileGeometry(specId: string) {
  let hit = cache.get(specId)
  if (hit) return hit
  const section = sectionShape(getSpec(specId))
  // Shape 在 XY 平面、沿 +Z 擠出；繞 X 轉 -90° 後 (x, y, z) → (x, z, -y)，故 y 取 -Z
  const shape = new THREE.Shape(section.outline.map(([x, z]) => new THREE.Vector2(x, -z)))
  for (const h of section.holes) shape.holes.push(new THREE.Path().absarc(h.center[0], -h.center[1], h.radius, 0, Math.PI * 2, true))
  const body = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, curveSegments: 8 })
  body.rotateX(-Math.PI / 2)
  hit = { body, edges: new THREE.EdgesGeometry(body, 30) }
  cache.set(specId, hit)
  return hit
}

const metal = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, metalness: 0.35, roughness: 0.5, ...extra })

export interface SceneOptions { selection: string[]; xray: boolean; connectMode: boolean; joint: string | null }

export function buildScene(doc: Doc, opt: SceneOptions): THREE.Group {
  const root = new THREE.Group()
  const picked = new Set(opt.selection)
  const highlight = (material: THREE.MeshStandardMaterial, id: string) => {
    if (picked.has(id)) { material.color.lerp(new THREE.Color(BLUE), 0.55); material.emissive.set(BLUE).multiplyScalar(0.18) }
    if (opt.xray) { material.transparent = true; material.opacity = 0.22; material.depthWrite = false }
    return material
  }

  const joints = findJoints(doc)
  const cuts = endCuts(doc, joints)
  for (const p of doc.profiles) if (!p.hidden) root.add(profileMesh(p, highlight(metal(p.black ? BLACK : ALU), p.id), picked.has(p.id), cuts.filter((c) => c.id === p.id)))
  for (const panel of doc.panels) if (!panel.hidden) root.add(panelMesh(panel, highlight(metal(new THREE.Color(panel.color ?? '#c9b99a').getHex(), { metalness: 0.05, roughness: 0.8 }), panel.id)))
  for (const a of doc.accessories) {
    if (a.hidden) continue
    const mesh = accessoryMesh(doc, a, highlight(metal(a.type === 'bracket' || a.type === 'plate' ? ZINC : DARK), a.id))
    if (mesh) { mesh.userData.id = a.id; root.add(mesh) }
  }

  const connectors = activeConnectors(doc, joints)
  const shown = new Set(doc.profiles.filter((p) => !p.hidden).map((p) => p.id))
  for (const c of connectors) {
    if (!shown.has(c.joint.butt) || !shown.has(c.joint.host)) continue
    root.add(c.kind === 'internal' ? bandMesh(doc, c) : bracketMesh(c, highlight(metal(ZINC), '')))
  }
  return root
}

/** 把端面頂點沿軸向移到切面上（單位長度幾何，故除以長度） */
function mitre(p: Profile, body: THREE.BufferGeometry, cuts: EndCut[]) {
  const copy = body.clone()
  const position = copy.getAttribute('position')
  const inverse = quat(p.quaternion).invert()
  for (const cut of cuts) {
    const n = vec(cut.normal).applyQuaternion(inverse)
    const at = cut.end === 'end' ? 1 : 0
    for (let i = 0; i < position.count; i++)
      if (Math.abs(position.getY(i) - at) < 1e-6) position.setY(i, at - (n.x * position.getX(i) + n.z * position.getZ(i)) / n.y / p.length)
  }
  copy.computeVertexNormals()
  return { body: copy, edges: new THREE.EdgesGeometry(copy, 30) }
}

export function profileMesh(p: Profile, material: THREE.Material, selected = false, cuts: EndCut[] = []): THREE.Object3D {
  const base = profileGeometry(p.spec)
  const { body, edges } = cuts.length ? mitre(p, base.body, cuts) : base
  const mesh = new THREE.Mesh(body, material)
  mesh.add(new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: selected ? 0x0b3d91 : 0x59616b })))
  mesh.position.set(...p.position)
  mesh.quaternion.copy(quat(p.quaternion))
  mesh.scale.y = Math.max(p.length, 0.01)
  mesh.userData = { id: p.id, profile: true }
  return mesh
}

/** 藍色帶：表示接點上有內置連接件 */
function bandMesh(doc: Doc, c: Connector): THREE.Object3D {
  const butt = doc.profiles.find((p) => p.id === c.joint.butt)!
  const spec = getSpec(butt.spec)
  const band = new THREE.Mesh(new THREE.BoxGeometry(spec.x + 0.8, 5, spec.z + 0.8), new THREE.MeshBasicMaterial({ color: BLUE }))
  const inward = axisOf(butt).multiplyScalar(c.joint.buttEnd === 'start' ? 1 : -1)
  band.position.copy(vec(c.joint.point)).addScaledVector(inward, 3)
  band.quaternion.copy(quat(butt.quaternion))
  const n = vec(c.joint.normal)
  if (Math.abs(n.dot(inward)) < 0.999) {
    // 斜接：色帶跟著切面走
    band.position.copy(vec(c.joint.point)).addScaledVector(n, 2.6)
    band.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n)
  }
  return band
}

/** 局部：兩腳沿 +X、+Y，原點在內角，寬度沿 Z 置中 */
function gusset(size: number): THREE.BufferGeometry {
  const leg = size * 0.95, t = Math.max(3, size * 0.11), width = size - 4
  const shape = new THREE.Shape([[0, 0], [leg, 0], [leg, t], [t, leg], [0, leg]].map(([x, y]) => new THREE.Vector2(x, y)))
  return new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false }).translate(0, 0, -width / 2)
}

function withEdges(mesh: THREE.Mesh) {
  mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 30), new THREE.LineBasicMaterial({ color: 0x3f454d })))
  return mesh
}

function bracketMesh(c: Connector, material: THREE.Material) {
  const site = c.site!
  const x = vec(site.outward), y = vec(site.normal)
  const mesh = withEdges(new THREE.Mesh(gusset(c.series), material))
  mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)))
  mesh.position.copy(vec(site.position))
  return mesh
}

function accessoryMesh(doc: Doc, a: Accessory, material: THREE.Material): THREE.Object3D | null {
  const host = doc.profiles.find((p) => p.id === a.hostId)
  if (a.hostId && (!host || host.hidden)) return null
  const group = new THREE.Group()
  const part = (geometry: THREE.BufferGeometry, x = 0, y = 0, z = 0) => {
    const mesh = withEdges(new THREE.Mesh(geometry, material))
    mesh.position.set(x, y, z)
    group.add(mesh)
    return mesh
  }
  const s = a.size
  // 掛載件：局部 +Y 指向型材外；腳件往 +Y 長
  switch (a.type) {
    case 'endcap': {
      const spec = host ? getSpec(host.spec) : null
      const w = spec?.x ?? (/REC4080/.test(a.code) ? 80 : s), d = spec?.z ?? s
      part(new THREE.BoxGeometry(w, 3, d), 0, 1.5, 0)
      break
    }
    case 'foot':
      part(new THREE.CylinderGeometry(6, 6, FOOT_HEIGHT - 12, 16), 0, (FOOT_HEIGHT - 12) / 2, 0)
      part(new THREE.CylinderGeometry(s * 0.55, s * 0.6, 12, 32), 0, FOOT_HEIGHT - 6, 0)
      break
    case 'caster':
      part(new THREE.BoxGeometry(s + 20, 5, s + 20), 0, 2.5, 0)
      for (const z of [-17, 17]) part(new THREE.BoxGeometry(22, 55, 4), 8, 32, z)
      part(new THREE.CylinderGeometry(37.5, 37.5, 28, 32).rotateX(Math.PI / 2), 14, CASTER_HEIGHT - 37.5, 0)
      break
    case 'bracket': part(gusset(s)); break
    case 'plate': part(new THREE.BoxGeometry(s, s * 2, 4)); break
    case 'tnut': part(new THREE.BoxGeometry(14, 5, 14)); break
    case 'bolt': part(new THREE.CylinderGeometry(4, 4, 18, 12)); break
    case 'cornerpiece': part(new THREE.BoxGeometry(s, s, s)); break
    default: part(new THREE.BoxGeometry(20, 20, 20))
  }
  if (host) {
    const [start, end] = profileEnds(host)
    group.position.copy(a.end === 'end' ? end : start)
    const out = axisOf(host).multiplyScalar(a.end === 'end' ? 1 : -1)
    group.quaternion.copy(quat(orientation(out)))
  } else {
    group.position.set(...a.position!)
    group.quaternion.copy(quat(a.quaternion!))
  }
  return group
}

function panelMesh(panel: Panel, material: THREE.Material) {
  const shape = new THREE.Shape(panel.points.map(([x, y]) => new THREE.Vector2(x, y)))
  const mesh = withEdges(new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: panel.thickness, bevelEnabled: false }), material))
  mesh.position.set(...panel.position)
  mesh.quaternion.copy(quat(panel.quaternion))
  mesh.userData.id = panel.id
  return mesh
}

export function disposeGroup(group: THREE.Object3D) {
  const shared = new Set([...cache.values()].flatMap((c) => [c.body, c.edges]))
  group.traverse((o) => {
    const m = o as THREE.Mesh
    if (m.geometry && !shared.has(m.geometry)) m.geometry.dispose()
    if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose())
  })
}

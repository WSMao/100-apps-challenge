/** 3D 視窗：渲染、相機、指標與滑鼠/觸控板互動。 */
import * as THREE from 'three'
import { getSpec } from '../core/catalog'
import * as edit from '../core/edit'
import { arr, axisOf, clean, makeProfile, obb, profileEnds, unionBox, vec } from '../core/geometry'
import { findJoints } from '../core/joints'
import type { Doc, V3 } from '../core/model'
import { snapEnd, snapMove, snapStart, type StartSnap } from '../core/snap'
import { useStore, type ViewRequest } from '../store'
import { cameraPosition, classifyWheel, fitView, FOV, orbit, pan, VIEWS, zoomAt, type View } from './camera'
import { BLUE, buildScene, disposeGroup, profileMesh } from './meshes'

const AXES = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) }
const AXIS_COLOR = { x: 0xd9363e, y: 0x2f9e44, z: 0x1f6feb }
type Axis = keyof typeof AXES

/** 正在拉的型材 */
export interface Draft {
  start: StartSnap
  end: V3 | null
  dir: V3
  length: number
  label: string
}
/** 需要輸入數字時交給 React 顯示輸入框 */
export interface Prompt { title: string; value: number; x: number; y: number; apply(value: number): void }
export interface Menu { x: number; y: number }

interface Handle { kind: 'move' | 'stretch'; axis: THREE.Vector3; key: Axis | 'start' | 'end'; origin: THREE.Vector3 }

export interface ViewportEvents {
  prompt(p: Prompt | null): void
  menu(m: Menu | null): void
  draft(d: Draft | null): void
}

export class Viewport {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(FOV, 1, 5, 100000)
  private view: View = { target: new THREE.Vector3(0, 200, 0), distance: 3000, ...VIEWS.iso }
  private content = new THREE.Group()
  private overlay = new THREE.Group()
  private labels: HTMLDivElement
  private ray = new THREE.Raycaster()
  private draft: Draft | null = null
  private handles: (Handle & { object: THREE.Object3D })[] = []
  private down: { x: number; y: number; button: number; moved: boolean; mode: 'orbit' | 'pan' | 'handle' | 'draw' | 'click'; handle?: Handle; param?: number } | null = null
  private last = { x: 0, y: 0 }
  private xray = false
  private dirty = true
  private guides: { from: V3; to: V3 }[] = []
  private tags: { at: V3; text: string; cls: string }[] = []
  private disposers: (() => void)[] = []
  private viewN = -1

  constructor(private host: HTMLElement, private events: ViewportEvents) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
    this.renderer.setClearColor(0xe8ecef)
    host.appendChild(this.renderer.domElement)
    this.labels = document.createElement('div')
    this.labels.className = 'labels'
    host.appendChild(this.labels)

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8d949c, 2.1))
    const sun = new THREE.DirectionalLight(0xffffff, 1.3)
    sun.position.set(600, 1400, 900)
    this.scene.add(sun)
    const fine = new THREE.GridHelper(6000, 60, 0xc3cad1, 0xd3d9de)
    fine.position.y = -0.5
    this.scene.add(fine, this.content, this.overlay)

    this.bind()
    this.disposers.push(useStore.subscribe((s, prev) => {
      if (s.tool !== prev.tool || s.doc !== prev.doc) this.cancelDraft()
      if (s.viewRequest.n !== this.viewN) this.applyView(s.viewRequest)
      this.refresh()
      if (this.draft && (s.axisLock !== prev.axisLock || s.spec !== prev.spec || s.grid !== prev.grid)) this.updateDraft(this.last.x, this.last.y)
    }))
    const resize = new ResizeObserver(() => this.resize())
    resize.observe(host)
    this.disposers.push(() => resize.disconnect())
    this.resize()
    this.applyView(useStore.getState().viewRequest)
    this.refresh()
    let frame = 0
    const loop = () => {
      frame = requestAnimationFrame(loop)
      if (!this.dirty) return
      this.dirty = false
      this.render()
    }
    loop()
    this.disposers.push(() => cancelAnimationFrame(frame))
  }

  dispose() {
    this.disposers.forEach((d) => d())
    disposeGroup(this.scene)
    this.renderer.dispose()
    this.renderer.domElement.remove()
    this.labels.remove()
  }

  // ------------------------------------------------------------ 相機

  private applyView(req: ViewRequest) {
    this.viewN = req.n
    const s = useStore.getState()
    const doc = s.doc
    const box = new THREE.Box3()
    const temp = buildScene(doc, { selection: [], xray: false, connectMode: false, joint: null })
    temp.updateMatrixWorld(true)
    if (req.kind === 'fit' && s.selection.length) {
      for (const o of temp.children) if (s.selection.includes(o.userData.id)) box.expandByObject(o)
    }
    if (box.isEmpty()) box.setFromObject(temp)
    disposeGroup(temp)
    if (box.isEmpty()) box.set(new THREE.Vector3(-600, 0, -600), new THREE.Vector3(600, 600, 600))
    const angles = req.kind === 'fit' || req.kind === 'all' ? this.view : VIEWS[req.kind]
    this.view = fitView(angles, box.min, box.max, FOV, this.camera.aspect)
    this.update()
  }

  private update() {
    this.camera.position.copy(cameraPosition(this.view))
    this.camera.lookAt(this.view.target)
    this.camera.updateMatrixWorld()
    this.dirty = true
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.host
    if (!w || !h) return
    this.renderer.setSize(w, h)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.dirty = true
  }

  /** 世界座標 → 視窗內像素 */
  project(point: V3): { x: number; y: number } {
    const p = vec(point).project(this.camera)
    return { x: ((p.x + 1) / 2) * this.host.clientWidth, y: ((1 - p.y) / 2) * this.host.clientHeight }
  }

  private pointerRay(x: number, y: number) {
    this.ray.setFromCamera(new THREE.Vector2((x / this.host.clientWidth) * 2 - 1, -(y / this.host.clientHeight) * 2 + 1), this.camera)
    return this.ray.ray
  }

  private local(e: { clientX: number; clientY: number }) {
    const r = this.host.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  // ------------------------------------------------------------ 拾取

  private pick(x: number, y: number) {
    this.pointerRay(x, y)
    this.content.updateMatrixWorld(true)
    for (const hit of this.ray.intersectObjects(this.content.children, true)) {
      let o: THREE.Object3D | null = hit.object
      if (!(o as THREE.Mesh).isMesh) continue
      while (o && !o.userData.id) o = o.parent
      if (!o) continue
      const normal = hit.face!.normal.clone().transformDirection(hit.object.matrixWorld)
      return { id: o.userData.id as string, profile: !!o.userData.profile, point: arr(hit.point), normal: arr(normal) }
    }
    return null
  }

  /** 型材面上取外框面法線（忽略槽內側面），沒打到型材就取地面 */
  private surface(x: number, y: number) {
    const s = useStore.getState()
    const ray = this.pointerRay(x, y)
    let best: { t: number; id: string; point: V3; normal: V3 } | null = null
    for (const p of s.doc.profiles) {
      if (p.hidden) continue
      const box = obb(p)
      const inv = box.axes
      const o = ray.origin.clone().sub(box.center)
      let near = -Infinity, far = Infinity, axis = 0, sign = 1
      for (let i = 0; i < 3; i++) {
        const e = inv[i].dot(o), d = inv[i].dot(ray.direction)
        if (Math.abs(d) < 1e-9) { if (Math.abs(e) > box.half[i]) far = -Infinity; continue }
        const t1 = (-box.half[i] - e) / d, t2 = (box.half[i] - e) / d
        const lo = Math.min(t1, t2)
        if (lo > near) { near = lo; axis = i; sign = d > 0 ? -1 : 1 }
        far = Math.min(far, Math.max(t1, t2))
      }
      if (near <= far && near > 0 && (!best || near < best.t))
        best = { t: near, id: p.id, point: arr(ray.at(near, new THREE.Vector3())), normal: arr(inv[axis].clone().multiplyScalar(sign)) }
    }
    if (best) return best
    const ground = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3())
    return ground && ground.length() < 30000 ? { point: arr(ground), id: undefined, normal: undefined } : null
  }

  /** 軸線上最接近指標射線的參數 */
  private along(origin: THREE.Vector3, dir: THREE.Vector3, x: number, y: number): number {
    const ray = this.pointerRay(x, y)
    const w = origin.clone().sub(ray.origin)
    const b = dir.dot(ray.direction), d = dir.dot(w), e = ray.direction.dot(w)
    const den = 1 - b * b
    return den < 1e-6 ? 0 : (b * e - d) / den
  }

  // ------------------------------------------------------------ 拉型材

  private updateDraft(x: number, y: number) {
    const s = useStore.getState()
    const spec = getSpec(s.spec)
    const hit = this.surface(x, y)
    if (!this.draft) {
      this.tags = []
      this.guides = []
      if (hit) {
        const snap = snapStart(s.doc, { point: hit.point, profileId: hit.id, normal: hit.normal }, spec, s.grid)
        this.tags.push({ at: snap.point, text: snap.label, cls: 'snap' })
        this.marker(snap.point)
      } else this.clearOverlay()
      return
    }
    const d = this.draft
    const origin = vec(d.start.point)

    if (s.tool === 'brace') {
      if (!hit) return
      const end = snapStart(s.doc, { point: hit.point, profileId: hit.id, normal: hit.normal }, spec, s.grid)
      const to = vec(end.point)
      if (end.ground) to.y = spec.x / 2
      const length = clean(origin.distanceTo(to))
      if (length < 1) return
      Object.assign(d, { dir: arr(to.clone().sub(origin).normalize()), length, end: arr(to), label: end.label })
    } else {
      // 軸向：鎖定 > 起點面的法線 > 螢幕上最貼近指標的軸
      let dir: THREE.Vector3
      if (s.axisLock) {
        dir = AXES[s.axisLock].clone()
        if (this.along(origin, dir, x, y) < 0) dir.negate()
      } else if (d.start.normal) dir = vec(d.start.normal)
      else {
        const options = [AXES.x, AXES.x.clone().negate(), AXES.y, AXES.z, AXES.z.clone().negate()]
        const score = (axis: THREE.Vector3) => {
          const t = Math.max(0, this.along(origin, axis, x, y))
          const p = this.project(arr(origin.clone().addScaledVector(axis, t)))
          return Math.hypot(p.x - x, p.y - y)
        }
        dir = options.reduce((a, b) => (score(b) < score(a) ? b : a)).clone()
      }
      // 從地面起：直立的起點在地面上，水平的讓型材躺在地面上
      if (d.start.ground) origin.y = Math.abs(dir.y) > 0.5 ? 0 : makeHalfHeight(spec.id, dir)
      const onProfile = hit?.id ? vec(hit.point).sub(origin).dot(dir) : 0
      const raw = onProfile > 1 ? onProfile : this.along(origin, dir, x, y)
      const snap = snapEnd(s.doc, arr(origin), arr(dir), Math.max(0, raw), spec, s.grid)
      const length = edit.clampLength(snap.length)
      Object.assign(d, { dir: arr(dir), length, end: arr(origin.clone().addScaledVector(dir, length)), label: snap.label })
      d.start = { ...d.start, point: arr(origin) }
      this.guides = snap.guide ? [{ from: snap.guide[0], to: snap.guide[1] }] : []
    }
    this.drawDraft()
  }

  private drawDraft() {
    const d = this.draft!
    this.clearOverlay()
    if (!d.end) return this.marker(d.start.point)
    const spec = useStore.getState().spec
    const ghost = makeProfile(spec, d.start.point, d.end)
    this.overlay.add(profileMesh(ghost, new THREE.MeshStandardMaterial({ color: BLUE, transparent: true, opacity: 0.45, depthWrite: false })))
    for (const g of this.guides) this.dashed(g.from, g.to)
    const mid = arr(vec(d.start.point).lerp(vec(d.end), 0.5))
    this.tags = [{ at: mid, text: `${d.length} mm${d.label ? `｜${d.label}` : ''}`, cls: 'dim' }]
    this.events.draft({ ...d })
    this.dirty = true
  }

  finishDraft(length?: number) {
    const d = this.draft
    const s = useStore.getState()
    if (!d?.end) return
    const end = length ? arr(vec(d.start.point).addScaledVector(vec(d.dir), edit.clampLength(length))) : d.end
    const profile = makeProfile(s.spec, d.start.point, end)
    if (profile.length < edit.MIN_LENGTH) return
    this.cancelDraft()
    s.commit(edit.addProfile(s.doc, profile).doc)
  }

  cancelDraft() {
    if (!this.draft && !this.tags.length) return
    this.draft = null
    this.guides = []
    this.tags = []
    this.clearOverlay()
    this.events.draft(null)
    this.dirty = true
  }

  get hasDraft() { return !!this.draft }

  // ------------------------------------------------------------ 覆疊物

  private clearOverlay() {
    disposeGroup(this.overlay)
    this.overlay.clear()
    this.handles = []
    this.dirty = true
  }

  private marker(at: V3) {
    this.clearOverlay()
    const dot = new THREE.Mesh(new THREE.SphereGeometry(this.view.distance * 0.004, 16, 12), new THREE.MeshBasicMaterial({ color: 0xe8a400, depthTest: false }))
    dot.position.set(...at)
    dot.renderOrder = 10
    this.overlay.add(dot)
  }

  private dashed(from: V3, to: V3) {
    const size = this.view.distance * 0.008
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([vec(from), vec(to)]), new THREE.LineDashedMaterial({ color: 0xc78500, dashSize: size, gapSize: size * 0.6, depthTest: false }))
    line.computeLineDistances()
    line.renderOrder = 9
    this.overlay.add(line)
  }

  private arrow(handle: Handle, color: number) {
    const size = this.view.distance * 0.07
    const group = new THREE.Group()
    const material = new THREE.MeshBasicMaterial({ color, depthTest: false })
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(size * 0.035, size * 0.035, size * 0.7, 8), material)
    shaft.position.y = size * 0.35
    const head = new THREE.Mesh(new THREE.ConeGeometry(size * 0.12, size * 0.32, 16), material)
    head.position.y = size * 0.84
    // 看不見的粗熱區，方便點中
    const zone = new THREE.Mesh(new THREE.CylinderGeometry(size * 0.14, size * 0.14, size, 8), new THREE.MeshBasicMaterial({ visible: false }))
    zone.position.y = size * 0.5
    for (const m of [shaft, head, zone]) m.renderOrder = 11
    group.add(shaft, head, zone)
    group.position.copy(handle.origin)
    group.quaternion.setFromUnitVectors(AXES.y, handle.axis)
    this.overlay.add(group)
    this.handles.push({ ...handle, object: group })
  }

  private selectionOverlay(doc: Doc) {
    const s = useStore.getState()
    this.clearOverlay()
    this.tags = []
    const profiles = doc.profiles.filter((p) => s.selection.includes(p.id))
    if (s.tool === 'connect') {
      for (const joint of findJoints(doc)) {
        const active = joint.key === s.joint
        const dot = new THREE.Mesh(new THREE.SphereGeometry(this.view.distance * (active ? 0.011 : 0.008), 20, 14), new THREE.MeshBasicMaterial({ color: active ? 0x7b2cbf : 0x2f9e44, depthTest: false }))
        dot.position.set(...joint.point)
        dot.renderOrder = 12
        dot.userData.joint = joint.key
        this.overlay.add(dot)
      }
      return
    }
    for (const p of profiles.slice(0, 40)) {
      const [a, b] = profileEnds(p)
      this.tags.push({ at: arr(a.lerp(b, 0.5)), text: `${p.length} mm`, cls: 'dim' })
    }
    if (s.tool === 'stretch' && profiles.length === 1) {
      const [a, b] = profileEnds(profiles[0])
      this.arrow({ kind: 'stretch', key: 'start', axis: axisOf(profiles[0]).negate(), origin: a }, BLUE)
      this.arrow({ kind: 'stretch', key: 'end', axis: axisOf(profiles[0]), origin: b }, BLUE)
    } else if (s.tool === 'select' && s.selection.length) {
      const panel = doc.panels.find((p) => p.id === s.selection[0])
      const free = doc.accessories.find((a) => a.id === s.selection[0])?.position
      const center = profiles.length ? unionBox(profiles).getCenter(new THREE.Vector3()) : panel ? vec(panel.position) : free ? vec(free) : null
      if (center) for (const key of ['x', 'y', 'z'] as Axis[]) this.arrow({ kind: 'move', key, axis: AXES[key].clone(), origin: center }, AXIS_COLOR[key])
    }
  }

  private refresh() {
    const s = useStore.getState()
    const doc = s.preview ?? s.doc
    this.scene.remove(this.content)
    disposeGroup(this.content)
    this.content = buildScene(doc, { selection: s.selection, xray: this.xray, connectMode: s.tool === 'connect', joint: s.joint })
    this.scene.add(this.content)
    if (this.draft) this.drawDraft()
    else if (s.tool !== 'extrude' && s.tool !== 'brace') this.selectionOverlay(doc)
    else { this.clearOverlay(); this.tags = [] }
    this.dirty = true
  }

  private render() {
    this.renderer.render(this.scene, this.camera)
    this.labels.replaceChildren(...this.tags.map((t) => {
      const el = document.createElement('div')
      el.className = `tag ${t.cls}`
      el.textContent = t.text
      const p = this.project(t.at)
      el.style.left = `${p.x}px`
      el.style.top = `${p.y}px`
      return el
    }))
  }

  // ------------------------------------------------------------ 輸入

  private bind() {
    const el = this.renderer.domElement
    const on = <K extends keyof HTMLElementEventMap>(target: EventTarget, type: K | string, fn: (e: any) => void, options?: AddEventListenerOptions) => {
      target.addEventListener(type, fn, options)
      this.disposers.push(() => target.removeEventListener(type, fn, options))
    }
    on(el, 'contextmenu', (e: Event) => e.preventDefault())
    on(el, 'pointerdown', (e: PointerEvent) => this.pointerDown(e))
    on(el, 'pointermove', (e: PointerEvent) => this.pointerMove(e))
    on(el, 'pointerup', (e: PointerEvent) => this.pointerUp(e))
    on(el, 'pointercancel', () => { this.down = null; useStore.getState().setPreview(null) })
    on(el, 'wheel', (e: WheelEvent) => this.wheel(e), { passive: false })
    // Safari 觸控板：雙指開合與旋轉
    let gesture = { scale: 1, rotation: 0 }
    on(el, 'gesturestart', (e: any) => { e.preventDefault(); gesture = { scale: 1, rotation: 0 } })
    on(el, 'gesturechange', (e: any) => {
      e.preventDefault()
      this.view = orbit(zoomAt(this.view, gesture.scale / e.scale, this.cursorPoint(this.last.x, this.last.y)), (gesture.rotation - e.rotation) * 3, 0)
      gesture = { scale: e.scale, rotation: e.rotation }
      this.update()
    })
    on(window, 'keydown', (e: KeyboardEvent) => { if (e.key === 'Alt' && !this.xray) { this.xray = true; this.refresh() } })
    on(window, 'keyup', (e: KeyboardEvent) => { if (e.key === 'Alt') { this.xray = false; this.refresh() } })
    on(window, 'blur', () => { if (this.xray) { this.xray = false; this.refresh() } })
  }

  private cursorPoint(x: number, y: number) {
    const ray = this.pointerRay(x, y)
    const normal = this.camera.getWorldDirection(new THREE.Vector3())
    return ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(normal, this.view.target), new THREE.Vector3()) ?? undefined
  }

  private wheel(e: WheelEvent) {
    e.preventDefault()
    const { x, y } = this.local(e)
    const mode = useStore.getState().wheel
    const device = mode === 'auto' ? classifyWheel(e) : mode
    if (e.ctrlKey || device === 'mouse') {
      const delta = e.deltaMode ? e.deltaY * 30 : e.deltaY
      this.view = zoomAt(this.view, Math.exp(delta * (e.ctrlKey ? 0.01 : 0.0012)), this.cursorPoint(x, y))
    } else if (e.shiftKey) this.view = pan(this.view, -e.deltaX, -e.deltaY, this.host.clientHeight)
    else this.view = orbit(this.view, -e.deltaX, -e.deltaY)
    this.update()
  }

  private pointerDown(e: PointerEvent) {
    const s = useStore.getState()
    const { x, y } = this.local(e)
    this.events.menu(null)
    this.events.prompt(null)
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    this.renderer.domElement.setPointerCapture(e.pointerId)
    this.last = { x, y }
    const base = { x, y, button: e.button, moved: false }
    if (e.button === 1 || (e.button === 0 && e.altKey)) { e.preventDefault(); this.down = { ...base, mode: 'orbit' }; return }
    if (e.button === 2) { this.down = { ...base, mode: 'pan' }; return }

    if (s.tool === 'extrude' || s.tool === 'brace') {
      if (!this.draft) {
        this.clickedAfterStart = false
        const hit = this.surface(x, y)
        if (!hit) return
        const start = snapStart(s.doc, { point: hit.point, profileId: hit.id, normal: hit.normal }, getSpec(s.spec), s.grid)
        if (start.ground && s.tool === 'brace') start.point = [start.point[0], getSpec(s.spec).x / 2, start.point[2]]
        this.draft = { start, end: null, dir: start.normal ?? [1, 0, 0], length: 0, label: start.label }
        this.drawDraft()
        this.tags = [{ at: start.point, text: start.label, cls: 'snap' }]
        this.events.draft({ ...this.draft })
      } else this.updateDraft(x, y)
      this.down = { ...base, mode: 'draw' }
      return
    }

    this.pointerRay(x, y)
    const handle = this.handles.find((h) => this.ray.intersectObject(h.object, true).length)
    if (handle) {
      this.down = { ...base, mode: 'handle', handle, param: this.along(handle.origin, handle.axis, x, y) }
      return
    }
    this.down = { ...base, mode: 'click' }
  }

  private pointerMove(e: PointerEvent) {
    const { x, y } = this.local(e)
    const dx = x - this.last.x, dy = y - this.last.y
    this.last = { x, y }
    const d = this.down
    if (d && Math.hypot(x - d.x, y - d.y) > 4) d.moved = true
    if (d?.mode === 'orbit' || (d?.mode === 'click' && d.moved)) { this.view = orbit(this.view, dx, dy); return this.update() }
    if (d?.mode === 'pan') { this.view = pan(this.view, dx, dy, this.host.clientHeight); return this.update() }
    if (d?.mode === 'handle' && d.moved) return this.dragHandle(d.handle!, this.along(d.handle!.origin, d.handle!.axis, x, y) - d.param!)
    const tool = useStore.getState().tool
    if (tool === 'extrude' || tool === 'brace') { this.updateDraft(x, y); this.dirty = true }
  }

  private dragResult: Doc | null = null

  private dragHandle(handle: Handle, amount: number) {
    const s = useStore.getState()
    let doc: Doc
    let tag: string
    if (handle.kind === 'stretch') {
      const p = s.doc.profiles.find((q) => q.id === s.selection[0])!
      const end = handle.key as 'start' | 'end'
      const dir = arr(handle.axis)
      const fixed = profileEnds(p)[end === 'end' ? 0 : 1]
      const others = { ...s.doc, profiles: s.doc.profiles.filter((q) => q.id !== p.id) }
      const snap = snapEnd(others, arr(fixed), dir, p.length + amount, getSpec(p.spec), s.grid)
      doc = edit.stretch(s.doc, p.id, end, snap.length - p.length)
      const length = doc.profiles.find((q) => q.id === p.id)!.length
      tag = `${length} mm（${length >= p.length ? '+' : ''}${clean(length - p.length)}）${snap.label ? `｜${snap.label}` : ''}`
      this.guides = snap.guide ? [{ from: snap.guide[0], to: snap.guide[1] }] : []
    } else {
      const delta: V3 = [0, 0, 0]
      const index = 'xyz'.indexOf(handle.key)
      delta[index] = amount
      const snap = snapMove(s.doc, s.selection, delta, s.grid)
      doc = edit.move(s.doc, s.selection, snap.delta)
      tag = `${handle.key.toUpperCase()} ${snap.delta[index] >= 0 ? '+' : ''}${snap.delta[index]} mm${snap.label ? `｜${snap.label}` : ''}${snap.gap !== undefined ? `｜淨距 ${snap.gap}` : ''}`
      this.guides = snap.guide ? [{ from: snap.guide[0], to: snap.guide[1] }] : []
    }
    this.dragResult = doc
    s.setPreview(doc)
    this.tags = [{ at: arr(handle.origin.clone().addScaledVector(handle.axis, amount)), text: tag, cls: 'dim' }]
    for (const g of this.guides) this.dashed(g.from, g.to)
    this.dirty = true
  }

  private pointerUp(e: PointerEvent) {
    const d = this.down
    this.down = null
    if (!d) return
    const s = useStore.getState()
    const { x, y } = this.local(e)

    if (d.mode === 'pan') { if (!d.moved) this.contextMenu(e, x, y); return }
    if (d.mode === 'orbit') return
    if (d.mode === 'draw') {
      // 第二次點擊，或按住拖曳放開
      if (this.draft?.end && (d.moved || this.clickedAfterStart)) this.finishDraft()
      this.clickedAfterStart = !!this.draft
      return
    }
    if (d.mode === 'handle') {
      if (d.moved && this.dragResult) { s.commit(this.dragResult); this.dragResult = null }
      else this.askHandle(d.handle!, e)
      return
    }
    if (d.moved) return
    if (s.tool === 'connect') {
      this.pointerRay(x, y)
      const hit = this.ray.intersectObjects(this.overlay.children).find((h) => h.object.userData.joint)
      if (hit) { s.set({ joint: hit.object.userData.joint }); return }
    }
    const hit = this.pick(x, y)
    const multi = e.ctrlKey || e.metaKey || e.shiftKey
    if (!hit) { if (!multi) s.select([]) }
    else if (multi) s.select(s.selection.includes(hit.id) ? s.selection.filter((i) => i !== hit.id) : [...s.selection, hit.id])
    else s.select([hit.id])
  }

  private clickedAfterStart = false

  private askHandle(handle: Handle, e: PointerEvent) {
    const stretching = handle.kind === 'stretch'
    this.events.prompt({
      title: stretching ? '加長量 mm（負數縮短）' : `沿 ${handle.key.toUpperCase()} 移動 mm`,
      value: 0, x: e.clientX, y: e.clientY,
      apply: (value) => {
        const s = useStore.getState()
        if (stretching) return s.commit(edit.stretch(s.doc, s.selection[0], handle.key as 'start' | 'end', value))
        const delta: V3 = [0, 0, 0]
        delta['xyz'.indexOf(handle.key)] = value
        s.commit(edit.move(s.doc, s.selection, delta))
      },
    })
  }

  private contextMenu(e: PointerEvent, x: number, y: number) {
    const s = useStore.getState()
    if (this.draft) return this.cancelDraft()
    const hit = this.pick(x, y)
    if (hit && !s.selection.includes(hit.id)) s.select([hit.id])
    this.events.menu({ x: e.clientX, y: e.clientY })
  }
}

function makeHalfHeight(spec: string, dir: THREE.Vector3): number {
  return obb(makeProfile(spec, [0, 0, 0], arr(dir.clone().multiplyScalar(100)))).aabb.getSize(new THREE.Vector3()).y / 2
}

import { beforeEach, describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { useStore, parseProject } from '../src/store'
import { EXAMPLES } from '../src/examples'
import { obb, makeProfile } from '../src/core/geometry'
import { findJoints } from '../src/core/joints'
import { emptyDoc } from '../src/core/model'
import { addProfile, addHosted, restOnGround, recenter } from '../src/core/edit'
import { orbit, zoomAt, fitView, cameraPosition, classifyWheel, VIEWS } from '../src/view/camera'

const add = () => {
  const { doc, id } = addProfile(useStore.getState().doc, makeProfile('4040', [0, 0, 0], [0, 500, 0]))
  useStore.getState().commit(doc)
  return id
}

describe('store history', () => {
  beforeEach(() => useStore.getState().load(emptyDoc()))

  it('undoes and redoes committed edits', () => {
    add(); add()
    useStore.getState().undo()
    expect(useStore.getState().doc.profiles).toHaveLength(1)
    useStore.getState().redo()
    expect(useStore.getState().doc.profiles).toHaveLength(2)
  })
  it('drops the redo branch after a new edit and prunes stale selection', () => {
    const id = add()
    useStore.getState().select([id])
    useStore.getState().undo()
    expect(useStore.getState().selection).toEqual([])
    add()
    useStore.getState().redo()
    expect(useStore.getState().doc.profiles).toHaveLength(1)
  })
  it('keeps a drag preview out of history until committed', () => {
    useStore.getState().setPreview({ ...emptyDoc(), name: 'x' })
    expect(useStore.getState().past).toHaveLength(0)
  })
  it('round-trips a project file and rejects foreign JSON', () => {
    add()
    expect(parseProject(JSON.stringify(useStore.getState().doc))).toEqual(useStore.getState().doc)
    expect(() => parseProject('{"a":1}')).toThrow(/alula/)
    expect(() => parseProject(JSON.stringify({ ...emptyDoc(), profiles: [{ id: '1' }] }))).toThrow(/型材/)
  })
})

describe('rename to alula', () => {
  it('saves projects under the new format name', () => {
    expect(emptyDoc().format).toBe('alula')
  })
  it('still opens project files saved as alu-frame', () => {
    const old = JSON.stringify({ ...emptyDoc(), format: 'alu-frame', name: '舊專案' })
    expect(parseProject(old)).toMatchObject({ format: 'alula', name: '舊專案' })
  })
})

describe('ground', () => {
  it('lifts the structure so a new foot rests on the floor', () => {
    let doc = addProfile(emptyDoc(), makeProfile('4040', [0, 0, 0], [0, 500, 0])).doc
    doc = restOnGround(addHosted(doc, '1', 'start', 'foot').doc)
    expect(doc.profiles[0].position[1]).toBe(50)
  })
})

describe.each(EXAMPLES.map((e) => [e.name, e]))('example %s', (_n, example) => {
  const doc = example.build()
  it('is fully connected, rests on the ground and has no interpenetrating profiles', () => {
    const joints = findJoints(doc)
    const linked = new Set(joints.flatMap((j) => [j.butt, j.host]))
    expect(linked.size).toBe(doc.profiles.length)
    const boxes = doc.profiles.map((p) => obb(p).aabb)
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const o = boxes[i].clone().intersect(boxes[j]).getSize(new Vector3())
        expect(Math.min(o.x, o.y, o.z), `${doc.profiles[i].id}/${doc.profiles[j].id}`).toBeLessThan(0.5)
      }
    const lowest = Math.min(...boxes.map((b) => b.min.y))
    const footed = doc.accessories.some((a) => a.type === 'foot' || a.type === 'caster')
    expect(lowest).toBeCloseTo(footed ? (doc.accessories.some((a) => a.type === 'caster') ? 102 : 50) : 0, 0)
  })
})

describe('camera', () => {
  const view = { target: new Vector3(), distance: 1000, yaw: 0, pitch: 0 }
  it('orbits with clamped pitch', () => {
    expect(orbit(view, 100, 0).yaw).not.toBe(0)
    expect(orbit(view, 0, 1e6).pitch).toBeLessThanOrEqual(Math.PI / 2)
  })
  it('zooms toward the cursor point', () => {
    const z = zoomAt(view, 0.5, new Vector3(100, 0, 0))
    expect(z.distance).toBe(500)
    expect(z.target.x).toBe(50)
  })
  it('fits a box fully in view and places front view on +Z', () => {
    const fit = fitView(VIEWS.front, new Vector3(-500, 0, -10), new Vector3(500, 200, 10), 30, 1.5)
    expect(fit.target.toArray()).toEqual([0, 100, 0])
    expect(fit.distance).toBeGreaterThan(1000)
    expect(cameraPosition(fit).z).toBeGreaterThan(0)
  })
  it('tells a mouse wheel from a trackpad swipe', () => {
    expect(classifyWheel({ deltaX: 0, deltaY: 120, deltaMode: 0 })).toBe('mouse')
    expect(classifyWheel({ deltaX: 3, deltaY: 12, deltaMode: 0 })).toBe('trackpad')
    expect(classifyWheel({ deltaX: 0, deltaY: 2.5, deltaMode: 0 })).toBe('trackpad')
  })
})

describe('recentering an imported design', () => {
  it('centres it over the origin with its lowest point on the floor', () => {
    let doc = addProfile(emptyDoc(), makeProfile('4040', [3000, -140, 4500], [3000, 360, 4500])).doc
    doc = addProfile(doc, makeProfile('4040', [3400, -140, 4500], [3400, 360, 4500])).doc
    const moved = recenter(doc)
    expect(moved.profiles.map((p) => p.position)).toEqual([[-200, 0, 0], [200, 0, 0]])
  })
})

it('recentering keeps free-standing casters above the floor', () => {
  let doc = addProfile(emptyDoc(), makeProfile('4040', [0, 50, 0], [0, 800, 0])).doc
  doc = { ...doc, accessories: [{ id: '9', type: 'caster', code: 'CAST', size: 40, position: [0, 102, 0], quaternion: [1, 0, 0, 0] }] }
  const moved = recenter(doc)
  expect(moved.accessories[0].position![1]).toBeCloseTo(102, 1)
  expect(moved.profiles[0].position[1]).toBeCloseTo(50, 1)
  const lifted = recenter({ ...doc, accessories: [{ ...doc.accessories[0], position: [0, 60, 0] }] })
  expect(lifted.accessories[0].position![1]).toBeCloseTo(102, 1)
})

it('tracks unsaved work, including work restored from autosave', () => {
  const s = () => useStore.getState()
  s().load(emptyDoc())
  expect(s().unsaved).toBe(false)
  add()
  expect(s().unsaved).toBe(true)
  s().set({ unsaved: false })
  expect(s().unsaved).toBe(false)
  s().load(s().doc, { restored: true })
  expect(s().unsaved).toBe(true)
})

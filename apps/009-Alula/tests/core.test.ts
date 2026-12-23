import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { sectionShape } from '../src/core/section'
import { getSpec } from '../src/core/catalog'
import { emptyDoc, type Doc, type Profile } from '../src/core/model'
import { makeProfile, profileEnds, obb } from '../src/core/geometry'
import { findJoints, activeConnectors, bracketSites, freeEnds, endCuts } from '../src/core/joints'
import { computeBom, bomToCsv } from '../src/core/bom'
import { snapStart, snapEnd, snapMove } from '../src/core/snap'
import * as edit from '../src/core/edit'

const P = (id: string, spec: string, from: [number, number, number], to: [number, number, number]): Profile =>
  ({ ...makeProfile(spec, from, to), id })
const docWith = (...profiles: Profile[]): Doc => ({ ...emptyDoc(), profiles })
/** 立柱 + 從立柱 +X 面水平伸出、頂面齊平的橫梁 */
const post = P('a', '4040', [0, 0, 0], [0, 500, 0])
const beam = P('b', '4040', [20, 480, 0], [420, 480, 0])

describe('section', () => {
  it('cuts one slot per module on every face', () => {
    expect(sectionShape(getSpec('4040')).slots).toHaveLength(4)
    expect(sectionShape(getSpec('4080')).slots).toHaveLength(6)
  })
  it('stays inside the nominal size and has a bore per module', () => {
    const s = sectionShape(getSpec('4080'))
    expect(Math.max(...s.outline.map((p) => Math.abs(p[0])))).toBe(40)
    expect(Math.max(...s.outline.map((p) => Math.abs(p[1])))).toBe(20)
    expect(s.holes).toHaveLength(2)
  })
})

describe('geometry', () => {
  it('builds a profile from two points', () => {
    expect(beam.length).toBe(400)
    const [s, e] = profileEnds(beam)
    expect(s.toArray().map(Math.round)).toEqual([20, 480, 0])
    expect(e.toArray().map(Math.round)).toEqual([420, 480, 0])
  })
  it('keeps the wide side of a horizontal 4080 vertical', () => {
    const b = obb(P('h', '2040', [0, 0, 0], [500, 0, 0]))
    const size = b.aabb.getSize(new Vector3()).toArray().map(Math.round)
    expect(size).toEqual([500, 40, 20])
  })
})

describe('joints', () => {
  it('finds a butt joint between beam end and post face', () => {
    const joints = findJoints(docWith(post, beam))
    expect(joints).toHaveLength(1)
    expect(joints[0]).toMatchObject({ butt: 'b', host: 'a' })
    expect(joints[0].point.map(Math.round)).toEqual([20, 480, 0])
  })
  it('ignores parallel profiles and gaps', () => {
    expect(findJoints(docWith(post, P('c', '4040', [40, 0, 0], [40, 500, 0])))).toHaveLength(0)
    expect(findJoints(docWith(post, P('c', '4040', [25, 200, 0], [300, 200, 0])))).toHaveLength(0)
  })
  it('adds an internal connector automatically and honours overrides', () => {
    const d = docWith(post, beam)
    expect(activeConnectors(d)).toMatchObject([{ kind: 'internal', series: 40 }])
    expect(activeConnectors({ ...d, joints: { 'a|b': { internal: false, brackets: [] } } })).toHaveLength(0)
    expect(activeConnectors({ ...d, autoConnect: false })).toHaveLength(0)
  })
  it('offers bracket sites only where the host continues', () => {
    // 橫梁頂面與立柱齊平：上方沒有立柱可靠，下方與左右側中只有下方成立內角
    const sites = bracketSites(docWith(post, beam), findJoints(docWith(post, beam))[0])
    expect(sites).toHaveLength(1)
    expect(sites[0].normal.map(Math.round)).toEqual([0, -1, 0])
  })
  it('lists profile ends that touch nothing', () => {
    expect(freeEnds(docWith(post, beam)).map((f) => `${f.id}:${f.end}`).sort()).toEqual(['a:end', 'a:start', 'b:end'])
  })
})

describe('bom', () => {
  it('groups profiles by spec and length and counts hardware', () => {
    const d = docWith(post, beam, P('c', '4040', [500, 0, 0], [500, 500, 0]))
    const bom = computeBom(d)
    expect(bom.profiles).toEqual([
      expect.objectContaining({ spec: '4040', length: 500, qty: 2 }),
      expect.objectContaining({ spec: '4040', length: 400, qty: 1 }),
    ])
    expect(bom.totalLength).toBe(1400)
    expect(bom.items).toEqual([expect.objectContaining({ category: '連接件', qty: 1 })])
    expect(bom.stock).toEqual([{ spec: '4040', bars: 1 }])
  })
  it('exports CSV that Excel opens as UTF-8', () => {
    const csv = bomToCsv(computeBom(docWith(post)))
    expect(csv.startsWith('﻿')).toBe(true)
    expect(csv).toContain('型材,4040,500,1')
  })
})

describe('snap', () => {
  const d = docWith(post)
  it('snaps a start point on a side face to the slot centre line and flush with the top', () => {
    const s = snapStart(d, { point: [20, 493, 7], profileId: 'a', normal: [1, 0, 0] }, getSpec('4040'), 10)
    expect(s.point).toEqual([20, 480, 0])
    expect(s.normal).toEqual([1, 0, 0])
    expect(s.label).toContain('齊平')
  })
  it('snaps a ground start to the grid', () => {
    expect(snapStart(d, { point: [203, 0, 118] }, getSpec('4040'), 50).point).toEqual([200, 20, 100])
  })
  it('snaps the end against the next face, else aligns with other ends, else grid', () => {
    const two = docWith(post, P('c', '4040', [500, 0, 0], [500, 500, 0]))
    expect(snapEnd(two, [20, 480, 0], [1, 0, 0], 455, getSpec('4040'), 10)).toMatchObject({ length: 460, label: '頂到型材' })
    const lone = docWith(post)
    expect(snapEnd(lone, [300, 20, 0], [0, 1, 0], 495, getSpec('4040'), 1)).toMatchObject({ length: 480, label: '端面對齊' })
    expect(snapEnd(lone, [20, 250, 0], [1, 0, 0], 333, getSpec('4040'), 10)).toMatchObject({ length: 330, label: '' })
  })
  it('snaps a moved profile flush to a neighbour', () => {
    const two = docWith(post, P('c', '4040', [300, 0, 0], [300, 500, 0]))
    const r = snapMove(two, ['c'], [-255, 0, 0], 10)
    expect(r.delta).toEqual([-260, 0, 0])
    expect(r.gap).toBe(0)
  })
})

describe('edit', () => {
  const d = docWith(post, beam)
  it('adds with a fresh id without mutating the input', () => {
    const { doc, id } = edit.addProfile(d, makeProfile('2020', [0, 0, 0], [100, 0, 0]))
    expect(doc.profiles).toHaveLength(3)
    expect(d.profiles).toHaveLength(2)
    expect(['a', 'b']).not.toContain(id)
  })
  it('stretches from either end keeping the other end fixed', () => {
    const [s0, e0] = profileEnds(edit.stretch(d, 'b', 'end', 50).profiles[1])
    expect([s0.x, e0.x].map(Math.round)).toEqual([20, 470])
    const [s1, e1] = profileEnds(edit.stretch(d, 'b', 'start', -100).profiles[1])
    expect([s1.x, e1.x].map(Math.round)).toEqual([120, 420])
  })
  it('clamps length to 10..6000', () => {
    expect(edit.stretch(d, 'b', 'end', -9999).profiles[1].length).toBe(10)
    expect(edit.stretch(d, 'b', 'end', 99999).profiles[1].length).toBe(6000)
  })
  it('removes hosted accessories and joint overrides with their profile', () => {
    let x = edit.addHosted(d, 'b', 'end', 'endcap').doc
    x = edit.setJoint(x, 'a|b', { internal: false, brackets: [0] })
    const r = edit.remove(x, ['b'])
    expect(r.accessories).toHaveLength(0)
    expect(r.joints).toEqual({})
  })
  it('duplicates a selection with offset and its accessories', () => {
    const x = edit.addHosted(d, 'b', 'end', 'endcap').doc
    const { doc, ids } = edit.duplicate(x, ['b'], [0, 0, 100])
    expect(ids).toHaveLength(1)
    expect(doc.accessories).toHaveLength(2)
    expect(doc.profiles[2].position[2]).toBe(100)
  })
  it('rotates a selection about its centre', () => {
    const r = edit.rotate(docWith(beam), ['b'], [0, 1, 0], Math.PI / 2)
    const [s, e] = profileEnds(r.profiles[0])
    expect([s, e].map((v) => v.toArray().map(Math.round))).toEqual([[220, 480, 200], [220, 480, -200]])
  })
  it('covers two parallel rails with a panel on their top face', () => {
    const rails = docWith(P('r1', '4040', [0, 100, 0], [600, 100, 0]), P('r2', '4040', [0, 100, 400], [600, 100, 400]))
    const { doc } = edit.addPanelBetween(rails, ['r1', 'r2'])!
    expect(doc.panels).toHaveLength(1)
    const xs = doc.panels[0].points.map((p) => p[0]), ys = doc.panels[0].points.map((p) => p[1])
    expect([Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)].map(Math.round).sort((a, b) => a - b)).toEqual([440, 600])
    expect(doc.panels[0].position[1]).toBe(120)
  })
})

describe('mitred braces', () => {
  const d = docWith(
    P('l', '4040', [-200, 0, 0], [-200, 400, 0]), P('r', '4040', [200, 0, 0], [200, 400, 0]),
    P('x', '4040', [-180, 100, 0], [180, 300, 0]),
  )
  it('cuts both ends to the post faces', () => {
    const cuts = endCuts(d)
    expect(cuts.map((c) => `${c.id}:${c.end}`).sort()).toEqual(['x:end', 'x:start'])
    expect(cuts[0].angle).toBeCloseTo(29.1, 1) // atan(200/360)
    expect(endCuts(docWith(post, beam))).toEqual([])
  })
  it('notes the cut angle in the cut list', () => {
    const line = computeBom(d).profiles.find((l) => l.length > 400)!
    expect(line.cut).toBe('兩端斜切 29.1°')
    expect(bomToCsv(computeBom(d))).toContain('兩端斜切 29.1°')
  })
})

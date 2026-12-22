import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseScene, writeScene, SceneFormatError } from '../src/scene'
import { jointKey } from '../src/core/model'

const root = join(__dirname, '../fixtures/samples')
const walk = (d: string): string[] =>
  readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : n.endsWith('.scene') ? [join(d, n)] : []))
const samples = walk(root)
const load = (p: string) => parseScene(readFileSync(join(root, p)))
const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 1))

describe('parseScene', () => {
  it('reads a single profile with length in mm and base position', () => {
    const { doc } = load('wubianluori/02_single_profile.scene')
    expect(doc.profiles).toHaveLength(1)
    expect(doc.profiles[0]).toMatchObject({ spec: '4040L', length: 1000 })
    close(doc.profiles[0].position, [20, 0, 20])
  })

  it('turns top and bottom covers into end caps hosted by the profile', () => {
    const { doc } = load('wubianluori/09_with_endcaps.scene')
    expect(doc.accessories.map((a) => [a.type, a.hostId, a.end]).sort()).toEqual([['endcap', '1', 'end'], ['endcap', '1', 'start']])
  })

  it('reads panel outline, thickness, feet and connector sets', () => {
    const { doc } = load('wubianluori/13_panel_caster_foot_frame.scene')
    expect(doc.panels[0].thickness).toBe(19)
    expect(doc.panels[0].points).toEqual([[0, 0], [600, 0], [600, 400], [0, 400]])
    expect(doc.accessories.map((a) => a.type).sort()).toEqual(['caster', 'foot'])
    expect(doc.joints[jointKey('3', '1')]).toMatchObject({ internal: true, code: 'CONN40-40_CENTRAL_UNIVERSAL' })
    expect(doc.autoConnect).toBe(false)
  })

  it('keeps 40x80 sections 80 wide in local X', () => {
    const { doc } = load('pr1me-simrig/pr1me_simrig_rotated_pedals.scene')
    const p = doc.profiles.find((q) => q.id === '104')!
    expect(p).toMatchObject({ spec: '4080L', length: 1200 })
  })

  it('reports the version and every object it saw', () => {
    const { report } = load('wubianluori/eight_corners_frame.scene')
    expect(report.version).toBe('14')
    expect(report.objects.CornerPiece).toBe(4)
  })

  it('rejects non-XML (possibly encrypted) input with a hex summary', () => {
    const bytes = new Uint8Array([0x8a, 0x01, 0xff, 0x10, 0, 1, 2, 3])
    expect(() => parseScene(bytes)).toThrow(SceneFormatError)
    expect(() => parseScene(bytes)).toThrow(/8a 01 ff 10/)
  })

  it('accepts a pluggable codec for wrapped files', () => {
    const xml = readFileSync(join(root, 'wubianluori/02_single_profile.scene'))
    const wrapped = new Uint8Array([0x42, ...xml])
    const codec = { id: 'test', canDecode: (b: Uint8Array) => b[0] === 0x42, decode: (b: Uint8Array) => new TextDecoder().decode(b.slice(1)) }
    expect(parseScene(wrapped, [codec]).doc.profiles).toHaveLength(1)
  })
})

describe.each(samples.map((s) => [relative(root, s), s]))('sample %s', (_n, path) => {
  const { doc, report } = parseScene(readFileSync(path))

  it('parses every object with finite, sane geometry', () => {
    const total = Object.values(report.objects).reduce((a, b) => a + b, 0)
    expect(doc.profiles.length + doc.accessories.length + doc.panels.length).toBe(total)
    for (const p of doc.profiles) {
      expect(p.length).toBeGreaterThan(0)
      expect(p.length).toBeLessThanOrEqual(6000)
      expect(p.position.every((v) => Math.abs(v) < 20000)).toBe(true)
      expect(Math.hypot(...p.quaternion)).toBeCloseTo(1, 4)
    }
  })

  it('round-trips through writeScene', () => {
    const again = parseScene(new TextEncoder().encode(writeScene(doc))).doc
    expect(again.profiles.map((p) => [p.spec, p.length])).toEqual(doc.profiles.map((p) => [p.spec, p.length]))
    again.profiles.forEach((p, i) => { close(p.position, doc.profiles[i].position); close(p.quaternion, doc.profiles[i].quaternion) })
    expect(again.accessories.length).toBe(doc.accessories.length)
    expect(again.panels).toEqual(doc.panels)
    expect(Object.keys(again.joints).sort()).toEqual(Object.keys(doc.joints).sort())
  })
})

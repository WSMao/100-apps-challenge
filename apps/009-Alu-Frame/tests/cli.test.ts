import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const run = (...args: string[]) => execFileSync('pnpm', ['-s', 'scene', ...args], { cwd: join(__dirname, '..'), encoding: 'utf8' })

describe('scene CLI', () => {
  it('converts scene to json and back', () => {
    const dir = mkdtempSync(join(tmpdir(), 'alu-'))
    const sample = 'fixtures/samples/wubianluori/11_rectangular_frame.scene'
    run('to-json', sample, join(dir, 'a.json'))
    run('from-json', join(dir, 'a.json'), join(dir, 'b.scene'))
    expect(JSON.parse(readFileSync(join(dir, 'a.json'), 'utf8')).profiles).toHaveLength(4)
    expect(JSON.parse(run('info', join(dir, 'b.scene'))).profiles).toBe(4)
  }, 30000)
})

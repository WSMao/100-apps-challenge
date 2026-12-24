import { readFileSync, writeFileSync } from 'node:fs'
import { parseScene, writeScene } from '../src/scene'

const [cmd, input, output] = process.argv.slice(2).filter((a) => a !== '--')
const usage = '用法: pnpm scene info <in.scene> | to-json <in.scene> <out.json> | from-json <in.json> <out.scene>'
try {
  if (cmd === 'info' && input) {
    const { doc, report } = parseScene(readFileSync(input))
    console.log(JSON.stringify({ ...report, profiles: doc.profiles.length, accessories: doc.accessories.length, panels: doc.panels.length, joints: Object.keys(doc.joints).length }, null, 2))
  } else if (cmd === 'to-json' && input && output) {
    writeFileSync(output, JSON.stringify(parseScene(readFileSync(input)).doc, null, 2))
  } else if (cmd === 'from-json' && input && output) {
    writeFileSync(output, writeScene(JSON.parse(readFileSync(input, 'utf8'))))
  } else {
    console.error(usage)
    process.exitCode = 2
  }
} catch (e) {
  console.error((e as Error).message)
  process.exitCode = 1
}

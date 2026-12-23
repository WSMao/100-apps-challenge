import { describe, expect, it } from 'vitest'
import { viewFor } from '../engine'
import { dealLesson } from './deal'
import { LESSONS, type TableStep } from './lessons'

const tables = LESSONS.flatMap((lesson) =>
  lesson.steps.flatMap((step, i) => (step.kind === 'table' ? [[lesson.title, i + 1, step] as const] : [])),
)

const offered = (step: TableStep) => viewFor(dealLesson(step.deal), 0).legalActions

describe('固定牌局', () => {
  it.each(tables)('%s 第 %i 步：要求的動作做得到，其他合法動作都有原因', (_, __, step) => {
    const actions = offered(step)
    expect(actions.some((action) => step.check(action) === null)).toBe(true)
    for (const action of actions) {
      const why = step.check(action)
      if (why !== null) expect(why).not.toContain('undefined')
    }
  })

  it('聽牌關開局還沒胡，打錯張宣告時說明只聽哪幾張', () => {
    const step = tables.find(([title]) => title === '聽牌')![2]
    const actions = offered(step)
    expect(actions.map((action) => action.type)).not.toContain('hu')
    const other = actions.find((action) => action.type === 'declare-ready' && step.check(action) !== null)!
    expect(step.check(other)).toContain('只聽六萬')
  })
})

import { describe, expect, it } from 'vitest'
import { duel } from './arena'
import { chooseAction } from './index'

/** 種子固定，結果可重現。高手與一般差距小（約 52:48），局數不能太少。 */
describe('三級電腦的強弱', () => {
  it('一般的勝局多於新手', () => {
    const [normal, easy] = duel('normal', 'easy', 1, 100)

    expect(normal).toBeGreaterThan(easy * 1.5)
  }, 120_000)

  it('高手的勝局多於一般，且每次決定都遠低於人能察覺的延遲', () => {
    const times: number[] = []
    const [hard, normal] = duel('hard', 'normal', 500_000, 300, (view, level) => {
      const start = performance.now()
      const action = chooseAction(view, level)
      if (action && level === 'hard') times.push(performance.now() - start)
      return action
    })

    expect(hard).toBeGreaterThan(normal)
    // 手機約慢桌機 5 倍；99% 的決定在桌機 20 毫秒內，手機就在 100 毫秒內。
    times.sort((a, b) => a - b)
    expect(times[Math.floor(times.length * 0.99)]).toBeLessThan(20)
  }, 300_000)
})

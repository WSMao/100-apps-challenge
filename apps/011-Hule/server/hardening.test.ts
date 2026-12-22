/** 裁判伺服器的資安防護：洗牌、限流、猜房號。 */
import { afterEach, describe, expect, it } from 'vitest'
import { stackWall } from '../src/engine'
import { fixedGame, hand, JUNK, WAITS_N } from '../src/engine/fixtures'
import { startReferee, type Referee, type RefereeOptions } from './referee'
import { connect, type TestClient } from './testClient'

let referee: Referee
const clients: TestClient[] = []

async function start(options: Partial<RefereeOptions> = {}) {
  referee = await startReferee({ port: 0, delayMs: 0, ...options })
}
async function client() {
  const next = await connect(referee.port)
  clients.push(next)
  return next
}
async function createRoom() {
  const host = await client()
  host.send({ type: 'create', name: '阿明' })
  return { host, room: await host.next('room') }
}

afterEach(async () => {
  clients.splice(0).forEach((c) => c.close())
  await referee.close()
})

describe('洗牌', () => {
  it('下一局的牌牆也由裁判用密碼學亂數洗，不由引擎的 32 位元種子決定', async () => {
    const second = JUNK[0]
    await start({
      // 座位 0 做莊、摸進 N 就自摸。
      newGame: () => fixedGame({ hands: [WAITS_N, ...JUNK], draws: hand('N') }),
      shuffleWall: () => stackWall({ dealer: 0, hands: [second, WAITS_N, JUNK[1], JUNK[2]], draws: hand('N') }),
    })
    const { host } = await createRoom()
    host.send({ type: 'start' })
    await host.next('view')
    host.send({ type: 'action', action: { type: 'hu', seat: 0, tile: 'N' } })
    await host.next('view', (m) => m.view.result !== null)

    host.send({ type: 'action', action: { type: 'next-hand' } })

    const next = await host.next('view', (m) => m.view.result === null)
    // 手牌含莊家摸進的第 17 張。
    expect([...next.view.hand].sort()).toEqual([...second, 'N'].sort())
  })
})

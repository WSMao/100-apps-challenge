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

const closeCode = (c: TestClient) => new Promise<number>((resolve) => c.socket.once('close', resolve))

describe('連線限流', () => {
  it('短時間內訊息太多的連線被切掉，其他人不受影響', async () => {
    await start({ messageRate: { burst: 5, perSecond: 1 } })
    const flooder = await client()
    const closed = closeCode(flooder)

    for (let i = 0; i < 20; i++) flooder.sendRaw('x')

    expect(await closed).toBe(1008)
    await createRoom()
  })

  it('一直送 ping 也算在內', async () => {
    await start({ messageRate: { burst: 5, perSecond: 1 } })
    const flooder = await client()
    const closed = closeCode(flooder)

    for (let i = 0; i < 20; i++) flooder.socket.ping()

    expect(await closed).toBe(1008)
  })

  it('不收訊息、讓伺服器緩衝越堆越多的連線被切掉', async () => {
    await start({ maxBufferedBytes: 1000, messageRate: { burst: 1e9, perSecond: 1e9 } })
    const { host, room } = await createRoom()
    const stuck = await client()
    stuck.send({ type: 'join', code: room.code, name: '小美' })
    await stuck.next('room')
    await host.next('room')

    // 停止讀取，再讓伺服器一直回錯誤訊息。
    ;(stuck.socket as unknown as { _socket: { pause: () => void } })._socket.pause()
    for (let i = 0; i < 200_000; i++) stuck.sendRaw('x')

    expect((await host.next('room')).seats[1]).toBe('小美（暫時離線）')
    stuck.socket.terminate()
  }, 30_000)
})

describe('猜房號', () => {
  async function guess(code: string, token?: string) {
    const guesser = await client()
    guesser.send({ type: 'join', code, name: '猜', ...(token && { token }) })
    return (await guesser.next('error')).code
  }

  it('同一個位址累計猜錯太多次，換連線也擋下來，過一陣子才能再試', async () => {
    await start({ failedJoins: { max: 3, windowMs: 500 } })
    const { room } = await createRoom()
    for (let i = 0; i < 3; i++) expect(await guess('ZZZZZZ')).toBe('room-not-found')

    // 被擋住時，猜對的房號也進不來。
    expect(await guess(room.code)).toBe('too-many-attempts')

    await new Promise((resolve) => setTimeout(resolve, 600))
    const friend = await client()
    friend.send({ type: 'join', code: room.code, name: '小美' })
    expect((await friend.next('room')).seat).toBe(1)
  })
})

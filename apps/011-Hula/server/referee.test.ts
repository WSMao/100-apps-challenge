import { afterEach, describe, expect, it } from 'vitest'
import { chooseAction } from '../src/ai'
import { createGame, stackWall, viewFor, type Action } from '../src/engine'
import { fixedGame, hand, JUNK, WAITS_N } from '../src/engine/fixtures'
import { DEFAULT_SETTINGS } from '../src/session/settings'
import { startReferee, type Referee, type RefereeOptions } from './referee'
import { connect, type TestClient } from './testClient'

let referee: Referee
const clients: TestClient[] = []

async function start(options: Partial<RefereeOptions> = {}) {
  referee = await startReferee({ port: 0, delayMs: 0, ...options })
}
async function client(options?: Parameters<typeof connect>[1]) {
  const next = await connect(referee.port, options)
  clients.push(next)
  return next
}
async function createRoom(name = '阿明') {
  const host = await client()
  host.send({ type: 'create', name })
  return { host, room: await host.next('room') }
}

afterEach(async () => {
  clients.splice(0).forEach((c) => c.close())
  await referee.close()
})

describe('開桌與入座', () => {
  it('開桌拿到房號；朋友用房號入座，雙方看得到誰已入座', async () => {
    await start()
    const { host, room } = await createRoom()
    expect(room.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/)
    expect(room).toMatchObject({ seat: 0, host: 0, seats: ['阿明', null, null, null] })

    const guest = await client()
    guest.send({ type: 'join', code: room.code.toLowerCase(), name: ' 小美 ' })

    expect(await guest.next('room')).toMatchObject({ seat: 1, host: 0, seats: ['阿明', '小美', null, null] })
    expect((await host.next('room')).seats).toEqual(['阿明', '小美', null, null])
  })
})

describe('不受信任的輸入', () => {
  it('房號不存在、已坐滿時回錯誤', async () => {
    await start()
    const { room } = await createRoom()
    const lost = await client()
    lost.send({ type: 'join', code: 'ZZZZZZ', name: '阿呆' })
    expect((await lost.next('error')).code).toBe('room-not-found')

    for (const name of ['二', '三', '四']) {
      const guest = await client()
      guest.send({ type: 'join', code: room.code, name })
      await guest.next('room')
    }
    lost.send({ type: 'join', code: room.code, name: '阿呆' })
    expect((await lost.next('error')).code).toBe('room-full')
  })

  it.each([
    '不是 JSON',
    'null',
    '[]',
    '{"type":"destroy"}',
    '{"type":"create"}',
    '{"type":"create","name":42}',
    '{"type":"create","name":"   "}',
    '{"type":"create","name":"十三個字十三個字十三個字啊"}',
    '{"type":"join","code":{"toUpperCase":1},"name":"甲"}',
    '{"type":"action","action":null}',
    '{"type":"action","action":{"type":"chow","seat":0,"tile":"m1","using":5}}',
  ])('亂七八糟的訊息 %s 只換來錯誤，伺服器照常運作', async (raw) => {
    await start()
    const bad = await client()
    bad.sendRaw(raw)
    expect((await bad.next('error')).code).toBe('bad-message')
    await createRoom()
  })

  it('過大的訊息直接斷線，其他人不受影響', async () => {
    await start()
    const bad = await client()
    const closed = new Promise((resolve) => bad.socket.once('close', resolve))
    bad.sendRaw('x'.repeat(100_000))
    expect(await closed).toBe(1009)
    await createRoom()
  })

  it('房間數有上限', async () => {
    await start({ maxRooms: 1 })
    await createRoom()
    const late = await client()
    late.send({ type: 'create', name: '晚到' })
    expect((await late.next('error')).code).toBe('server-full')
  })

  it('一直猜房號的連線會被切掉', async () => {
    await start()
    const guesser = await client()
    const closed = new Promise((resolve) => guesser.socket.once('close', resolve))
    for (let i = 0; i < 10; i++) guesser.send({ type: 'join', code: 'ZZZZZZ', name: '猜' })
    expect(await closed).toBe(1008)
  })

  it('入座後不能再開另一桌', async () => {
    await start()
    const { host } = await createRoom()
    host.send({ type: 'create', name: '阿明' })
    expect((await host.next('error')).code).toBe('already-seated')
  })
})

/** 座位 0 做莊、摸進 N 就自摸的固定牌局。 */
const rigged = () => fixedGame({ hands: [WAITS_N, ...JUNK], draws: hand('N') })

const rigSetup = { dealer: 0 as const, wall: stackWall({ dealer: 0, hands: [WAITS_N, ...JUNK], draws: hand('m5') }) }

async function table(options: Partial<RefereeOptions> = {}) {
  await start(options)
  const { host, room } = await createRoom()
  const guest = await client()
  guest.send({ type: 'join', code: room.code, name: '小美' })
  await guest.next('room')
  return { host, guest, code: room.code }
}

async function started(options: Partial<RefereeOptions> = {}) {
  const seats = await table(options)
  seats.host.send({ type: 'start' })
  return { ...seats, first: [await seats.host.next('view'), await seats.guest.next('view')] as const }
}

describe('牌局', () => {
  it('只有房主能開打；開打後不能再入座', async () => {
    const { host, guest, code } = await table()
    guest.send({ type: 'start' })
    expect((await guest.next('error')).code).toBe('not-host')

    host.send({ type: 'start' })
    await host.next('view')
    host.send({ type: 'start' })
    expect((await host.next('error')).code).toBe('already-started')
    const late = await client()
    late.send({ type: 'join', code, name: '晚到' })
    expect((await late.next('error')).code).toBe('already-started')
  })

  it('每人只收到自己座位看得到的狀態：沒有他人手牌與牌牆', async () => {
    const { first } = await started({ newGame: rigged })
    const game = rigged()

    first.forEach((message, seat) => {
      expect(message.view).toEqual(JSON.parse(JSON.stringify(viewFor(game, seat as 0 | 1))))
      expect(message.names).toEqual(['阿明', '小美', '電腦', '電腦'])
      // 訊息裡沒有任何裁判專用的欄位。
      expect(JSON.stringify(message)).not.toMatch(/"(wall|rng)"/)
      for (const player of message.view.players) expect(player).not.toHaveProperty('hand')
    })
    expect(first[1].view.hand).toEqual(viewFor(game, 1).hand)
    expect(first[1].view.drawn).toBeNull()
  })

  it.each<[string, Action]>([
    ['還沒輪到就出牌', { type: 'discard', seat: 1, tile: 'm2' }],
    ['冒充別的座位', { type: 'discard', seat: 0, tile: 'm1' }],
    ['局還沒結束就要下一局', { type: 'next-hand' }],
  ])('拒絕不合法的動作：%s', async (_, action) => {
    const { guest, first } = await started({ newGame: rigged })
    guest.send({ type: 'action', action })

    expect((await guest.next('error')).code).toBe('illegal-action')
    expect(await guest.next('view')).toEqual(first[1])
  })

  it('沒開打就送動作會被拒絕', async () => {
    const { guest } = await table()
    guest.send({ type: 'action', action: { type: 'next-hand' } })
    expect((await guest.next('error')).code).toBe('illegal-action')

    const stranger = await client()
    stranger.send({ type: 'start' })
    expect((await stranger.next('error')).code).toBe('not-seated')
  })

  it('胡牌後在座真人都按下一局，才一起開下一局', async () => {
    const { host, guest, first } = await started({ newGame: rigged })
    const hu = first[0].view.legalActions.find((a) => a.type === 'hu')!
    host.send({ type: 'action', action: hu })
    for (const player of [host, guest]) {
      expect((await player.next('view', (m) => m.view.result !== null)).view.result).toMatchObject({ type: 'win' })
    }

    host.send({ type: 'action', action: { type: 'next-hand' } })
    expect(await host.next('view')).toMatchObject({ waiting: true })
    expect(await guest.next('view')).toMatchObject({ waiting: false, view: { result: { type: 'win' } } })

    guest.send({ type: 'action', action: { type: 'next-hand' } })
    for (const player of [host, guest]) {
      expect(await player.next('view', (m) => m.view.result === null)).toMatchObject({ waiting: false })
    }
  })

  it('兩個真人加兩個電腦把一局打到結束', async () => {
    const { host, guest, first } = await started()
    const play = async (player: TestClient, message: (typeof first)[number]) => {
      while (!message.view.result) {
        const action = chooseAction(message.view)
        if (action) player.send({ type: 'action', action })
        message = await player.next('view')
      }
      return message.view.result
    }
    const [a, b] = await Promise.all([play(host, first[0]), play(guest, first[1])])

    expect(a).toEqual(b)
  })

  it('每桌各自洗牌，不會發出同一副', async () => {
    const hands = new Set<string>()
    for (let i = 0; i < 3; i++) {
      const { first } = await started()
      hands.add(first[0].view.hand.join())
      clients.splice(0).forEach((c) => c.close())
      await referee.close()
    }
    await start()
    expect(hands.size).toBe(3)
  })
})

describe('房主設定規則', () => {
  const custom = { ...DEFAULT_SETTINGS, base: 300, perTai: 50, rounds: 1, thinkSeconds: 30, multiWin: false }

  it('房主改的規則全桌看得到，開打後照這套規則', async () => {
    const { host, guest } = await table()
    host.send({ type: 'settings', settings: custom })
    expect((await guest.next('room', (m) => m.settings.base === 300)).settings).toEqual(custom)

    host.send({ type: 'start' })
    const { view } = await guest.next('view')
    expect(view.rules).toMatchObject({ base: 300, perTai: 50, rounds: 1, multiWin: false })
  })

  it('不是房主不能改；超出範圍的值退回預設', async () => {
    const { host, guest } = await table()
    guest.send({ type: 'settings', settings: custom })
    expect((await guest.next('error')).code).toBe('not-host')

    host.sendRaw(JSON.stringify({ type: 'settings', settings: { base: -5, rounds: 99, thinkSeconds: 30 } }))
    expect((await host.next('room', (m) => m.settings.thinkSeconds === 30)).settings).toEqual({
      ...DEFAULT_SETTINGS,
      thinkSeconds: 30,
    })
  })
})

/** 開打前由房主把思考時間設成 thinkSeconds。 */
async function timed(thinkSeconds: number, newGame: RefereeOptions['newGame']) {
  const seats = await table({ newGame })
  seats.host.send({ type: 'settings', settings: { ...DEFAULT_SETTINGS, thinkSeconds } })
  seats.host.send({ type: 'start' })
  return { ...seats, first: [await seats.host.next('view'), await seats.guest.next('view')] as const }
}

/** 座位 0 做莊、摸到一張沒用的 m5。 */
const slowDealer = () => createGame({ seed: 1, setup: rigSetup })

describe('思考時間', () => {
  it('輪到的人看得到剩幾秒，時間到自動打出摸到的牌', async () => {
    const { guest, first } = await timed(1, slowDealer)
    expect(first.map((m) => m.secondsLeft)).toEqual([1, null])

    const after = await guest.next('view', (m) => m.view.players[0]!.river.length > 0)
    expect(after.view.players[0]!.river).toEqual(['m5'])
  })

  it('時間到時能胡就胡', async () => {
    const { guest } = await timed(1, rigged)
    const after = await guest.next('view', (m) => m.view.result !== null)
    expect(after.view.result).toMatchObject({ type: 'win', winners: [{ seat: 0 }] })
  })

  it('不限時就一直等', async () => {
    const { guest, first } = await timed(0, slowDealer)
    expect(first.map((m) => m.secondsLeft)).toEqual([null, null])
    await new Promise((resolve) => setTimeout(resolve, 1200))
    guest.send({ type: 'action', action: { type: 'next-hand' } })
    expect((await guest.next('view')).view.players[0]!.river).toEqual([])
  })

  it('胡牌後有人按了下一局，沒回應的人超過思考時間就一起開', async () => {
    const { host, guest, first } = await timed(1, rigged)
    host.send({ type: 'action', action: first[0].view.legalActions.find((a) => a.type === 'hu')! })
    await guest.next('view', (m) => m.view.result !== null)
    guest.send({ type: 'action', action: { type: 'next-hand' } })

    expect((await host.next('view', (m) => m.view.result === null)).view.result).toBeNull()
  })
})

/** 開一桌兩人，回傳各自用來接回座位的憑證。 */
async function seated(options: Partial<RefereeOptions> = {}) {
  await start(options)
  const host = await client()
  host.send({ type: 'create', name: '阿明' })
  const { code, token: hostToken } = await host.next('seated')
  const guest = await client()
  guest.send({ type: 'join', code, name: '小美' })
  const { token: guestToken } = await guest.next('seated')
  await guest.next('room')
  return { host, guest, code, hostToken, guestToken }
}

async function playing(options: Partial<RefereeOptions> = {}, thinkSeconds = 0) {
  const seats = await seated({ newGame: slowDealer, ...options })
  seats.host.send({ type: 'settings', settings: { ...DEFAULT_SETTINGS, thinkSeconds } })
  seats.host.send({ type: 'start' })
  await seats.host.next('view')
  await seats.guest.next('view')
  return seats
}

const closeCode = (player: TestClient) => new Promise<number>((resolve) => player.socket.once('close', resolve))

describe('斷線重連', () => {
  it('每個座位拿到自己的憑證', async () => {
    const { hostToken, guestToken } = await seated()
    expect(hostToken.length).toBeGreaterThanOrEqual(20)
    expect(guestToken).not.toBe(hostToken)
  })

  it('打到一半斷線由電腦代打，用憑證接回原座位繼續打', async () => {
    // 電腦慢一點動手，回來時還沒被代打。
    const { host, guest, code, hostToken } = await playing({ delayMs: 500 })
    host.close()
    expect((await guest.next('view')).names[0]).toBe('阿明（代打）')

    const back = await client()
    back.send({ type: 'resume', code, token: hostToken })
    const resumed = await back.next('view')
    expect(resumed).toMatchObject({ host: 0, names: ['阿明', '小美', '電腦', '電腦'], view: { seat: 0, drawn: 'm5' } })

    back.send({ type: 'action', action: { type: 'discard', seat: 0, tile: 'm5' } })
    await guest.next('view', (m) => m.view.players[0]!.river.length === 1)
  })

  it('同一個座位從別處接回時，舊連線被切掉', async () => {
    const { host, code, hostToken } = await playing()
    const closed = closeCode(host)
    const back = await client()
    back.send({ type: 'resume', code, token: hostToken })
    expect((await back.next('view')).view.seat).toBe(0)
    expect(await closed).toBe(4000)
  })

  it('憑證不對接不回來，一直亂猜會被切掉', async () => {
    const { code } = await playing()
    const thief = await client()
    const closed = closeCode(thief)
    thief.send({ type: 'resume', code, token: 'x'.repeat(22) })
    expect((await thief.next('error')).code).toBe('seat-lost')
    for (let i = 0; i < 9; i++) thief.send({ type: 'resume', code, token: 'y'.repeat(22) })
    expect(await closed).toBe(1008)
  })

  it('沒存到分頁憑證、改用房號入座時，帶著憑證也能回原座位', async () => {
    const { guest, code, guestToken, host } = await playing()
    guest.close()
    await host.next('view', (m) => m.names[1] === '小美（代打）')

    const back = await client()
    back.send({ type: 'join', code, name: '小美', token: guestToken })
    expect((await back.next('view')).view.seat).toBe(1)
  })

  it('重新連線不會讓倒數重來', async () => {
    const { host, code, hostToken } = await playing({ delayMs: 5000 }, 3)
    await new Promise((resolve) => setTimeout(resolve, 1100))
    host.close()
    const back = await client()
    back.send({ type: 'resume', code, token: hostToken })
    expect((await back.next('view')).secondsLeft).toBeLessThan(3)
  })

  it('開打前重新整理：座位與房主身分保留', async () => {
    const { host, guest, code, hostToken } = await seated()
    host.close()
    expect(await guest.next('room')).toMatchObject({ host: 0, seats: ['阿明（暫時離線）', '小美', null, null] })

    const back = await client()
    back.send({ type: 'resume', code, token: hostToken })
    expect(await back.next('room')).toMatchObject({ seat: 0, host: 0, seats: ['阿明', '小美', null, null] })
  })

  it('開打前離線太久就讓出座位，房主換人', async () => {
    const { host, guest, code, hostToken } = await seated({ holdMs: 30 })
    host.close()
    expect(await guest.next('room', (m) => m.seats[0] === null)).toMatchObject({ host: 1 })

    const back = await client()
    back.send({ type: 'resume', code, token: hostToken })
    expect((await back.next('error')).code).toBe('seat-lost')
  })

  it('主動離開就不再保留座位', async () => {
    const { host, guest, code, hostToken } = await playing()
    host.send({ type: 'leave' })
    await guest.next('view', (m) => m.names[0] === '阿明（代打）' && m.host === 1)

    host.send({ type: 'resume', code, token: hostToken })
    expect((await host.next('error')).code).toBe('seat-lost')
  })

  it('結算畫面全員斷線後，已按下一局的人回來不會卡住', async () => {
    const seats = await playing({ newGame: rigged })
    seats.host.send({ type: 'action', action: { type: 'hu', seat: 0, tile: 'N' } })
    seats.host.send({ type: 'action', action: { type: 'next-hand' } })
    await seats.host.next('view', (m) => m.waiting)
    seats.host.close()
    await seats.guest.next('view', (m) => m.names[0] === '阿明（代打）')
    seats.guest.close()
    // 等伺服器也看到兩人都斷線，才是「全員斷線後回來」。
    await new Promise((resolve) => setTimeout(resolve, 100))

    const back = await client()
    back.send({ type: 'resume', code: seats.code, token: seats.hostToken })
    expect((await back.next('view')).view.result).toBeNull()
  })

  it('回來後其他人仍沒按下一局，思考時間重新起算', async () => {
    const seats = await playing({ newGame: rigged }, 1)
    seats.host.send({ type: 'action', action: { type: 'hu', seat: 0, tile: 'N' } })
    seats.host.send({ type: 'action', action: { type: 'next-hand' } })
    await seats.host.next('view', (m) => m.waiting)
    seats.host.close()
    await seats.guest.next('view', (m) => m.names[0] === '阿明（代打）')
    seats.guest.close()

    // 先回來的是沒按的人，再回來的是按過的人：兩人都在線，一人未按。
    const guest = await client()
    guest.send({ type: 'resume', code: seats.code, token: seats.guestToken })
    await guest.next('view')
    const host = await client()
    host.send({ type: 'resume', code: seats.code, token: seats.hostToken })

    expect((await host.next('view', (m) => m.view.result === null)).view.result).toBeNull()
  })

  it('真人全斷線時房間保留一陣子，牌局暫停；逾期才收掉', async () => {
    const { host, guest, code, hostToken } = await playing({ graceMs: 300, delayMs: 20 }, 1)
    host.close()
    guest.close()
    await new Promise((resolve) => setTimeout(resolve, 150))

    const back = await client()
    back.send({ type: 'resume', code, token: hostToken })
    const resumed = await back.next('view')
    expect(resumed.view.players.map((p) => p.river.length)).toEqual([0, 0, 0, 0])

    back.close()
    await new Promise((resolve) => setTimeout(resolve, 450))
    const late = await client()
    late.send({ type: 'resume', code, token: hostToken })
    expect((await late.next('error')).code).toBe('seat-lost')
  })
})

describe('表情與短語', () => {
  it('送出的短語全桌收得到，帶著是誰送的', async () => {
    const { host, guest } = await playing()
    guest.send({ type: 'emote', emote: 'thanks' })
    for (const player of [host, guest]) expect(await player.next('emote')).toEqual({ type: 'emote', seat: 1, emote: 'thanks' })
  })

  it('只收清單裡的內容', async () => {
    const { guest } = await playing()
    guest.sendRaw('{"type":"emote","emote":"<script>"}')
    expect((await guest.next('error')).code).toBe('bad-message')
  })

  it('連發會被丟掉', async () => {
    const { host, guest } = await playing()
    guest.send({ type: 'emote', emote: 'thanks' })
    guest.send({ type: 'emote', emote: 'oops' })
    host.send({ type: 'emote', emote: 'hurry' })
    expect((await host.next('emote')).emote).toBe('thanks')
    expect((await host.next('emote')).emote).toBe('hurry')
  })
})

describe('連線健康', () => {
  it('不回應心跳的死連線被切掉，座位改由電腦代打', async () => {
    const { host, code } = await seated({ heartbeatMs: 40 })
    const dead = await client({ autoPong: false })
    const closed = closeCode(dead)
    dead.send({ type: 'join', code, name: '斷線' })
    await dead.next('seated')

    expect(await closed).toBe(1006)
    await host.next('room', (m) => m.seats[2] === '斷線（暫時離線）')
  }, 3000)

  it('有回應心跳的連線不受影響', async () => {
    const { host } = await seated({ heartbeatMs: 30 })
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(host.socket.readyState).toBe(host.socket.OPEN)
  })
})

describe('資源上限', () => {
  it('同一個位址的連線數有上限', async () => {
    await start({ maxConnectionsPerIp: 2 })
    const first = await client()
    await client()
    const third = await client()
    expect(await closeCode(third)).toBe(1013)

    first.close()
    await expect
      .poll(async () => {
        const again = await client()
        again.send({ type: 'create', name: '再來' })
        return (await Promise.race([again.next('room'), closeCode(again)])) !== 1013
      })
      .toBe(true)
  })

  it('同一個位址開的桌數有上限，別人不受影響', async () => {
    await start({ maxRoomsPerIp: 1, trustProxy: true })
    const from = (ip: string) => client({ headers: { 'x-forwarded-for': ip } })
    const first = await from('10.0.0.1')
    first.send({ type: 'create', name: '甲' })
    await first.next('room')

    const second = await from('10.0.0.1')
    second.send({ type: 'create', name: '甲' })
    expect((await second.next('error')).code).toBe('too-many-rooms')
    const other = await from('10.0.0.2')
    other.send({ type: 'create', name: '乙' })
    await other.next('room')

    first.send({ type: 'leave' })
    first.send({ type: 'start' })
    await first.next('error')
    second.send({ type: 'create', name: '甲' })
    await second.next('room')
  })
})

describe('來源檢查', () => {
  const opens = (origin: string) =>
    client({ origin }).then(
      () => true,
      () => false,
    )

  it('瀏覽器只能從本機、同一網址或設定允許的來源連線', async () => {
    await start({ allowedOrigins: ['https://hula.example'] })
    expect(await opens('http://localhost:5173')).toBe(true)
    expect(await opens('http://127.0.0.1:5173')).toBe(true)
    expect(await opens(`http://127.0.0.1:${referee.port}`)).toBe(true)
    expect(await opens('https://hula.example')).toBe(true)
    expect(await opens('https://evil.example')).toBe(false)
    expect(await opens('https://hula.example.evil.example')).toBe(false)
    expect(await opens('null')).toBe(false)
  })

  it('同一個主機名稱轉進來的頁面可以連（反向代理、區網）', async () => {
    await start()
    const viaProxy = (origin: string) =>
      client({ origin, headers: { host: 'mahjong.lan:5111' } }).then(
        () => true,
        () => false,
      )
    expect(await viaProxy('http://mahjong.lan:5111')).toBe(true)
    expect(await viaProxy('http://other.lan:5111')).toBe(false)
  })
})

describe('離線', () => {
  it('開打前離開就讓出座位；房主離開換人當房主', async () => {
    const { host, guest, code } = await table()
    host.send({ type: 'leave' })
    expect(await guest.next('room')).toMatchObject({ host: 1, seats: [null, '小美', null, null] })

    const other = await client()
    other.send({ type: 'join', code, name: '阿華' })
    expect(await other.next('room')).toMatchObject({ seat: 0, host: 1 })
  })

  it('打到一半離線，由電腦接手，牌局不卡住', async () => {
    const { host, guest, first } = await started({ newGame: () => createGame({ seed: 1, setup: rigSetup }) })
    host.close()

    const view = await guest.next('view', (m) => m.view.turn === 1 || m.view.players[0]!.river.length > 0)
    expect(view.view.players[0]!.river.length).toBeGreaterThan(0)
    expect(first[1].view.players[0]!.river).toEqual([])
  })

  it('真人全走光就收掉房間', async () => {
    const { host, guest, code } = await table({ maxRooms: 1 })
    host.send({ type: 'leave' })
    guest.send({ type: 'leave' })
    const late = await client()
    await expect
      .poll(async () => {
        late.send({ type: 'join', code, name: '晚到' })
        return (await late.next('error')).code
      }, { timeout: 30_000 }) // 全套並行跑時機器忙，預設 1 秒不夠
      .toBe('room-not-found')
    late.send({ type: 'create', name: '晚到' })
    await late.next('room')
  })
})

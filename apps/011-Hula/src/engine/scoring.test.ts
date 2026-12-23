/** 台數表逐項驗證；期望值直接照規格的表。 */
import { describe, expect, it } from 'vitest'
import { hand } from './fixtures'
import { scoreHand, type Flower, type ScoringHand, type Tile } from './index'

/** 五順子一對、兩面聽、沒有任何額外條件的底。 */
const PLAIN = 'm1 m2 m3 m4 m5 m6 p2 p3 p4 s6 s7 s8 p6 p7 p8 s2 s2'

/** 台數結果整理成「名稱 → 台」。 */
function tai(overrides: Partial<ScoringHand> & { tiles?: string } = {}) {
  const { tiles = PLAIN, ...rest } = overrides
  const concealed = hand(tiles)
  const score = scoreHand({
    hand: concealed,
    winningTile: concealed[0]!,
    selfDraw: false,
    seatWind: 'S',
    roundWind: 'E',
    ...rest,
  })
  return score && Object.fromEntries(score.items.map((item) => [item.name, item.tai]))
}

/** 不是門清時用的副露。 */
const chow = { type: 'chow', tiles: hand('m1 m2 m3') } as const
/** 搭配 chow：手上剩 14 張。 */
const OPEN = 'm4 m5 m6 p2 p3 p4 s6 s7 s8 p6 p7 p8 s2 s2'

describe('自摸與門清', () => {
  it('不能胡的牌沒有台數', () => {
    expect(tai({ tiles: 'm1 m4 m7 p1 p4' })).toBeNull()
  })

  it('門清 1 台', () => {
    expect(tai({ winningTile: 'p4' })).toMatchObject({ 門清: 1 })
  })

  it('有副露的自摸只算自摸 1 台', () => {
    expect(tai({ tiles: OPEN, melds: [chow], winningTile: 'p4', selfDraw: true })).toEqual({ 自摸: 1 })
  })

  it('門清自摸 3 台，不再加計門清與自摸', () => {
    expect(tai({ winningTile: 'p4', selfDraw: true })).toEqual({ 門清自摸: 3 })
  })

  it('暗槓不破門清，明槓破門清', () => {
    const kong = (kind: 'concealed' | 'exposed') =>
      tai({ tiles: OPEN, melds: [{ type: 'kong', kind, tiles: hand('m9 m9 m9 m9') }], winningTile: 'p4' })

    expect(kong('concealed')).toMatchObject({ 門清: 1 })
    expect(kong('exposed')).not.toHaveProperty('門清')
  })
})

/** 碰了一組字牌後，手上剩四順加將。 */
const pung = (tile: string) => ({ type: 'pung', tiles: hand(`${tile} ${tile} ${tile}`) }) as const
const FOUR = 'm1 m2 m3 m4 m5 m6 p2 p3 p4 s6 s7 s8 s2 s2'
const THREE = 'm1 m2 m3 p2 p3 p4 s6 s7 s8 s2 s2'
const TWO = 'p2 p3 p4 s6 s7 s8 s2 s2'
const ONE = 'p2 p3 p4 s2 s2'

const calls = (tiles: string, winds: string[], extra: Partial<ScoringHand> = {}) =>
  tai({ tiles, melds: winds.map(pung), winningTile: 'p4', ...extra })

describe('風牌與三元牌', () => {
  it('三元牌刻子每組 1 台', () => {
    expect(calls(FOUR, ['Z'])).toEqual({ '三元牌（中）': 1 })
    expect(calls(THREE, ['Z', 'F'])).toMatchObject({ '三元牌（中）': 1, '三元牌（發）': 1 })
  })

  it('見花見字：任何風牌刻子都 1 台', () => {
    expect(calls(FOUR, ['W'])).toEqual({ '風牌（西）': 1 })
  })

  it('只算圈風門風：其他風不算，圈風與門風各 1 台', () => {
    const own = { flowerRule: 'own', seatWind: 'S', roundWind: 'E' } as const

    expect(calls(FOUR, ['W'], own)).toEqual({})
    expect(calls(FOUR, ['S'], own)).toEqual({ '門風（南）': 1 })
    expect(calls(FOUR, ['E'], own)).toEqual({ '圈風（東）': 1 })
    expect(calls(FOUR, ['E'], { ...own, seatWind: 'E' })).toEqual({ '圈風（東）': 1, '門風（東）': 1 })
  })

  it('小三元 4 台，不再加計三元牌刻子', () => {
    expect(calls('m1 m2 m3 p2 p3 p4 s6 s7 s8 P P', ['Z', 'F'])).toEqual({ 小三元: 4 })
  })

  it('大三元 8 台，不再加計三元牌刻子', () => {
    expect(calls(TWO, ['Z', 'F', 'P'])).toEqual({ 大三元: 8 })
  })

  it('小四喜 8 台，不再加計風牌', () => {
    expect(calls('p2 p3 p4 s6 s7 s8 N N', ['E', 'S', 'W'])).toEqual({ 小四喜: 8 })
  })

  it('大四喜 16 台，不再加計風牌', () => {
    expect(calls(ONE, ['E', 'S', 'W', 'N'])).toEqual({ 大四喜: 16 })
    expect(calls(ONE, ['E', 'S', 'W', 'N'], { flowerRule: 'own' })).toEqual({ 大四喜: 16 })
  })
})

const flowers = (codes: string) => hand(codes) as Flower[]
/** 有副露、放槍胡：台數只剩花牌。 */
const bloom = (codes: string, extra: Partial<ScoringHand> = {}) =>
  tai({ tiles: OPEN, melds: [chow], winningTile: 'p4', flowers: flowers(codes), ...extra })

describe('花牌', () => {
  it('見花見字：每張花 1 台', () => {
    expect(bloom('h2 h3 h5')).toEqual({ 花牌: 3 })
  })

  it('只算正花：南家只算夏與蘭', () => {
    expect(bloom('h1 h2 h3 h6', { flowerRule: 'own' })).toEqual({ 正花: 2 })
    expect(bloom('h1 h3', { flowerRule: 'own' })).toEqual({})
    expect(bloom('h4 h8', { flowerRule: 'own', seatWind: 'N' })).toEqual({ 正花: 2 })
  })

  it('春夏秋冬、梅蘭竹菊成套各另加 2 台', () => {
    expect(bloom('h1 h2 h3 h4')).toEqual({ 花牌: 4, 春夏秋冬: 2 })
    expect(bloom('h5 h6 h7 h8 h1')).toEqual({ 花牌: 5, 梅蘭竹菊: 2 })
    expect(bloom('h1 h2 h3 h4', { flowerRule: 'own' })).toEqual({ 正花: 1, 春夏秋冬: 2 })
  })

  it('八仙過海 8 台取代花牌與成套，可胡的牌型照算', () => {
    expect(bloom('h1 h2 h3 h4 h5 h6 h7 h8')).toEqual({ 八仙過海: 8 })
    expect(tai({ winningTile: 'p4', flowers: flowers('h1 h2 h3 h4 h5 h6 h7 h8') })).toEqual({ 門清: 1, 八仙過海: 8 })
  })

  it('集滿八張花牌時手牌不成牌型也能胡，只算八仙過海', () => {
    const all = flowers('h1 h2 h3 h4 h5 h6 h7 h8')

    expect(tai({ tiles: 'm1 m4 m7 p1 p4', winningTile: 'p4', flowers: all })).toEqual({ 八仙過海: 8 })
  })
})

/** 手上全部叫牌後只剩一對。 */
const meldsOf = (...codes: string[]) =>
  codes.map((code) => {
    const tiles = hand(code)
    return { type: tiles[0] === tiles[1] ? 'pung' : 'chow', tiles } as const
  })

describe('一色', () => {
  it('混一色 4 台：一種數牌加字牌', () => {
    expect(tai({ tiles: 'm4 m5 m6 m7 m7', melds: meldsOf('m1 m2 m3', 'm3 m3 m3', 'm7 m8 m9', 'W W W'), winningTile: 'm7' }))
      .toMatchObject({ 混一色: 4 })
  })

  it('清一色 8 台，不與混一色並計', () => {
    const score = tai({ tiles: 'm4 m5 m6 m7 m7', melds: meldsOf('m1 m2 m3', 'm3 m3 m3', 'm7 m8 m9', 'm2 m3 m4'), winningTile: 'm7' })

    expect(score).toMatchObject({ 清一色: 8 })
    expect(score).not.toHaveProperty('混一色')
  })

  it('全字牌算清一色', () => {
    expect(tai({ tiles: 'P P', melds: meldsOf('E E E', 'S S S', 'W W W', 'Z Z Z', 'F F F'), winningTile: 'P' }))
      .toMatchObject({ 清一色: 8 })
  })
})

describe('牌型', () => {
  it('碰碰胡 4 台', () => {
    expect(tai({ tiles: 's2 s2', melds: meldsOf('m1 m1 m1', 'm5 m5 m5', 'p2 p2 p2', 's7 s7 s7', 'p9 p9 p9'), winningTile: 's2' }))
      .toMatchObject({ 碰碰胡: 4 })
  })

  it('平胡 2 台：五組順子、無字無花、兩面聽、放槍胡', () => {
    expect(tai({ winningTile: 'p6' })).toEqual({ 門清: 1, 平胡: 2 })
  })

  it.each([
    ['自摸', { winningTile: 'p6', selfDraw: true }],
    ['有花', { winningTile: 'p6', flowers: flowers('h1') }],
    ['字牌將', { winningTile: 'p6', tiles: PLAIN.replace('s2 s2', 'S S') }],
    ['有刻子', { winningTile: 'p6', tiles: PLAIN.replace('m4 m5 m6', 'm9 m9 m9') }],
    ['獨聽（嵌張）', { winningTile: 'p7' }],
  ] as const)('%s 不是平胡', (_, input) => {
    expect(tai({ ...input })).not.toHaveProperty('平胡')
  })

  it('獨聽 1 台：聽牌時只聽一張', () => {
    expect(tai({ winningTile: 'p7' })).toMatchObject({ 獨聽: 1 })
    expect(tai({ winningTile: 'p6' })).not.toHaveProperty('獨聽')
  })

  it('全求 2 台：全部叫牌只單吊一張，不再加計獨聽', () => {
    const melds = meldsOf('m1 m2 m3', 'm5 m5 m5', 'p2 p3 p4', 's7 s7 s7', 'p7 p8 p9')

    expect(tai({ tiles: 's2 s2', melds, winningTile: 's2' })).toEqual({ 全求: 2 })
  })

  it('自摸不算全求（全求是吃放槍的牌），改計獨聽', () => {
    const melds = meldsOf('m1 m2 m3', 'm5 m5 m5', 'p2 p3 p4', 's7 s7 s7', 'p7 p8 p9')

    expect(tai({ tiles: 's2 s2', melds, winningTile: 's2', selfDraw: true })).toEqual({ 自摸: 1, 獨聽: 1 })
  })

  it('有暗槓就不是全求', () => {
    const melds = [
      ...meldsOf('m1 m2 m3', 'm5 m5 m5', 'p2 p3 p4', 's7 s7 s7'),
      { type: 'kong', kind: 'concealed', tiles: hand('p9 p9 p9 p9') } as const,
    ]

    expect(tai({ tiles: 's2 s2', melds, winningTile: 's2' })).toEqual({ 獨聽: 1 })
  })
})

describe('暗刻', () => {
  /** 三個數牌刻子、一順、一將；副露用來讓牌型不是門清。 */
  const triplets = 'm1 m1 m1 p5 p5 p5 s9 s9 s9 s2 s3 s4 m7 m7'
  const win = (tiles: string, winningTile: Tile, selfDraw = false, melds: ScoringHand['melds'] = []) =>
    tai({ tiles, winningTile, selfDraw, melds })

  it('三暗刻 2 台', () => {
    expect(win(triplets, 's4')).toMatchObject({ 三暗刻: 2 })
  })

  it('別人打出的牌湊成的刻子不算暗刻', () => {
    expect(win(triplets, 's9')).not.toHaveProperty('三暗刻')
    expect(win(triplets, 's9', true)).toMatchObject({ 三暗刻: 2 })
  })

  it('胡的牌能歸到順子時，刻子仍算暗刻', () => {
    // s2 s2 s2 之外的 s2 s3 s4 可以吃下這張 s2。
    expect(win('m1 m1 m1 p5 p5 p5 s2 s2 s2 s2 s3 s4 m7 m7', 's2')).toMatchObject({ 三暗刻: 2 })
  })

  it('暗槓算暗刻，碰與明槓不算', () => {
    const tiles = 'p5 p5 p5 s9 s9 s9 s2 s3 s4 m7 m7'
    const kong = (kind: 'concealed' | 'exposed') =>
      win(tiles, 's4', false, [{ type: 'kong', kind, tiles: hand('m1 m1 m1 m1') }])

    expect(kong('concealed')).toMatchObject({ 三暗刻: 2 })
    expect(kong('exposed')).not.toHaveProperty('三暗刻')
    expect(win(tiles, 's4', false, meldsOf('m1 m1 m1'))).not.toHaveProperty('三暗刻')
  })

  it('四暗刻 5 台、五暗刻 8 台，只取最高', () => {
    const four = win('m1 m1 m1 p5 p5 p5 s9 s9 s9 W W W s2 s3 s4 m7 m7', 's4')
    const five = win('m1 m1 m1 p5 p5 p5 s9 s9 s9 W W W s2 s2 s2 m7 m7', 'm7')

    expect(four).toMatchObject({ 四暗刻: 5 })
    expect(four).not.toHaveProperty('三暗刻')
    expect(five).toMatchObject({ 五暗刻: 8 })
    expect(five).not.toHaveProperty('四暗刻')
  })

  it('同一手牌有多種拆法時取台數最高的', () => {
    // 三個連號刻子也能拆成三組同樣的順子；刻子拆法是碰碰胡加五暗刻。
    const tiles = 'm1 m1 m1 m2 m2 m2 m3 m3 m3 p5 p5 p5 s9 s9 s9 E E'

    expect(win(tiles, 'E', true)).toMatchObject({ 五暗刻: 8, 碰碰胡: 4 })
  })
})

describe('聽牌宣告與胡牌時機', () => {
  const first = { discards: 0, tableDiscards: 0, called: false }
  const at = (extra: Partial<ScoringHand>) => tai({ winningTile: 'p4', ...extra })

  it('宣告聽牌 1 台', () => {
    expect(at({ readyAt: { discards: 3, tableDiscards: 12, called: false } })).toMatchObject({ 宣告聽牌: 1 })
    expect(at({ readyAt: { discards: 0, tableDiscards: 0, called: true } })).toMatchObject({ 宣告聽牌: 1 })
  })

  it('天聽 8 台（莊家）、地聽 4 台（閒家），不再加計宣告聽牌', () => {
    expect(at({ readyAt: first, seatWind: 'E' })).toEqual({ 門清: 1, 平胡: 2, 天聽: 8 })
    expect(at({ readyAt: first, seatWind: 'S' })).toEqual({ 門清: 1, 平胡: 2, 地聽: 4 })
  })

  it('天胡 24 台、地胡 16 台：沒打過牌、沒人叫牌就自摸', () => {
    const untouched = { selfDraw: true, untouched: true } as const

    expect(at({ ...untouched, seatWind: 'E' })).toEqual({ 門清自摸: 3, 天胡: 24 })
    expect(at({ ...untouched, seatWind: 'W' })).toEqual({ 門清自摸: 3, 地胡: 16 })
  })

  it('天胡是起手就成牌，不計獨聽；地胡照計', () => {
    const single = { winningTile: 'p7', selfDraw: true, untouched: true } as const

    expect(tai({ ...single, seatWind: 'E' })).not.toHaveProperty('獨聽')
    expect(tai({ ...single, seatWind: 'S' })).toMatchObject({ 獨聽: 1 })
  })

  it('放槍胡不算天胡地胡', () => {
    expect(at({ untouched: true })).not.toHaveProperty('地胡')
  })

  it('海底撈月 1 台：只限摸最後一張', () => {
    expect(at({ selfDraw: true, lastTile: true })).toMatchObject({ 海底撈月: 1 })
    expect(at({ lastTile: true })).not.toHaveProperty('海底撈月')
  })

  it('槓上開花 1 台：只限自摸補的牌', () => {
    expect(at({ selfDraw: true, replacement: true })).toMatchObject({ 槓上開花: 1 })
    expect(at({ replacement: true })).not.toHaveProperty('槓上開花')
  })

  it('搶槓胡 1 台', () => {
    expect(at({ robbingKong: true })).toMatchObject({ 搶槓胡: 1 })
  })
})

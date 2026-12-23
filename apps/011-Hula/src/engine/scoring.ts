/**
 * 台數計算（台數表見規格 #358）。只看傳入的這一副牌，不需要牌局，
 * 結算、提示、教學都能拿假想的手牌來問。莊家台與連莊台另由結算依付款對象計算。
 */
import { decomposeHand, waitingTiles, type Meld } from './hand'
import type { RuleSettings } from './rules'
import type { ReadyAt } from './state'
import { DRAGONS, FLOWERS, removeTiles, WINDS, type Dragon, type Flower, type Tile, type Wind } from './tiles'

/** 亮出來的一組。kind 只有槓需要。 */
export interface ScoringMeld {
  type: 'chow' | 'pung' | 'kong'
  kind?: 'concealed' | 'exposed' | 'added'
  tiles: readonly Tile[]
}

export interface ScoringHand {
  /** 未亮出的牌，含胡的那張。 */
  hand: readonly Tile[]
  winningTile: Tile
  selfDraw: boolean
  melds?: readonly ScoringMeld[]
  /** 門風；東就是莊家。 */
  seatWind: Wind
  roundWind: Wind
  flowers?: readonly Flower[]
  /** 宣告聽牌當下的情況；沒宣告是省略或 null。 */
  readyAt?: ReadyAt | null
  /** 胡牌者還沒打過牌、也沒有人吃碰槓（天胡、地胡）。 */
  untouched?: boolean
  /** 胡的是槓或花之後補的牌。 */
  replacement?: boolean
  /** 可摸的牌已經摸完。 */
  lastTile?: boolean
  robbingKong?: boolean
  /** 省略時為見花見字。 */
  flowerRule?: RuleSettings['flowerRule']
}

export interface ScoreItem {
  name: string
  tai: number
}

export interface HandScore {
  items: ScoreItem[]
  tai: number
}

/** 這副牌值幾台；不能胡時回傳 null。取各種拆法中台數最高的。 */
export function scoreHand(input: ScoringHand): HandScore | null {
  const eight = input.flowers?.length === FLOWERS.length
  const decompositions = decomposeHand(input.hand)
  const singleWait = decompositions.length > 0 && isSingleWait(input)
  const scores = decompositions.map(({ pair, melds }) => {
    const sets = [...melds, ...(input.melds ?? [])]
    return total([
      ...concealmentItems(input),
      ...dragonItems(pair, sets),
      ...windItems(input, pair, sets),
      ...suitItems(input),
      ...shapeItems(input, pair, sets, singleWait),
      ...readyItems(input),
      ...timingItems(input),
      ...concealedTripletItems(input, pair, melds),
      ...flowerItems(input),
    ])
  })
  // 八仙過海不必成牌型。
  if (scores.length === 0 && eight) return total(flowerItems(input))
  return scores.reduce<HandScore | null>((best, score) => (!best || score.tai > best.tai ? score : best), null)
}

const total = (items: ScoreItem[]): HandScore => ({ items, tai: items.reduce((sum, item) => sum + item.tai, 0) })

const item = (name: string, tai: number): ScoreItem => ({ name, tai })

/** 門清與自摸。 */
function concealmentItems({ melds = [], selfDraw }: ScoringHand): ScoreItem[] {
  const closed = melds.every((meld) => meld.kind === 'concealed')
  if (closed && selfDraw) return [item('門清自摸', 3)]
  if (closed) return [item('門清', 1)]
  return selfDraw ? [item('自摸', 1)] : []
}

/** 面子的字牌刻子或槓是哪一種；順子第一張必不是字牌。 */
const tripletsOf = <T extends Tile>(kinds: readonly T[], sets: readonly ScoringMeld[]) =>
  kinds.filter((kind) => sets.some((set) => set.tiles[0] === kind))

const DRAGON_NAMES: Record<Dragon, string> = { Z: '中', F: '發', P: '白' }
const WIND_NAMES: Record<Wind, string> = { E: '東', S: '南', W: '西', N: '北' }

/** 大三元、小三元取代三元牌刻子。 */
function dragonItems(pair: Tile, sets: readonly ScoringMeld[]): ScoreItem[] {
  const triplets = tripletsOf(DRAGONS, sets)
  if (triplets.length === 3) return [item('大三元', 8)]
  if (triplets.length === 2 && (DRAGONS as readonly Tile[]).includes(pair)) return [item('小三元', 4)]
  return triplets.map((dragon) => item(`三元牌（${DRAGON_NAMES[dragon]}）`, 1))
}

/** 大四喜、小四喜取代風牌。 */
function windItems(
  { seatWind, roundWind, flowerRule = 'all' }: ScoringHand,
  pair: Tile,
  sets: readonly ScoringMeld[],
): ScoreItem[] {
  const triplets = tripletsOf(WINDS, sets)
  if (triplets.length === 4) return [item('大四喜', 16)]
  if (triplets.length === 3 && (WINDS as readonly Tile[]).includes(pair)) return [item('小四喜', 8)]
  if (flowerRule === 'all') return triplets.map((wind) => item(`風牌（${WIND_NAMES[wind]}）`, 1))
  return [
    ...triplets.filter((wind) => wind === roundWind).map((wind) => item(`圈風（${WIND_NAMES[wind]}）`, 1)),
    ...triplets.filter((wind) => wind === seatWind).map((wind) => item(`門風（${WIND_NAMES[wind]}）`, 1)),
  ]
}

/** 春夏秋冬、梅蘭竹菊；每組依序對應東南西北。 */
const FLOWER_SETS = [
  { name: '春夏秋冬', tiles: FLOWERS.slice(0, 4) },
  { name: '梅蘭竹菊', tiles: FLOWERS.slice(4) },
]

/** 八仙過海取代花牌與成套；成套則是在單張花的台數上另加。 */
function flowerItems({ flowers = [], seatWind, flowerRule = 'all' }: ScoringHand): ScoreItem[] {
  if (flowers.length === FLOWERS.length) return [item('八仙過海', 8)]
  const counted =
    flowerRule === 'all'
      ? flowers
      : flowers.filter((flower) => FLOWER_SETS.some((set) => set.tiles[WINDS.indexOf(seatWind)] === flower))
  const singles = counted.length > 0 ? [item(flowerRule === 'all' ? '花牌' : '正花', counted.length)] : []
  const sets = FLOWER_SETS.filter((set) => set.tiles.every((tile) => flowers.includes(tile)))
  return [...singles, ...sets.map((set) => item(set.name, 2))]
}

/** 胡牌前只聽一張。 */
function isSingleWait({ hand, winningTile, melds = [] }: ScoringHand): boolean {
  return waitingTiles(removeTiles(hand, [winningTile]), melds.flatMap((meld) => meld.tiles)).length === 1
}

/** 清一色含全字牌。 */
function suitItems({ hand, melds = [] }: ScoringHand): ScoreItem[] {
  const tiles = [...hand, ...melds.flatMap((meld) => meld.tiles)]
  const suits = new Set(tiles.filter((tile) => tile.length === 2).map((tile) => tile[0]))
  const honors = tiles.some((tile) => tile.length === 1)
  if (suits.size === 0) return [item('清一色', 8)]
  if (suits.size > 1) return []
  return honors ? [item('混一色', 4)] : [item('清一色', 8)]
}

/** 碰碰胡、平胡、全求、獨聽。 */
function shapeItems(
  { hand, melds = [], flowers = [], selfDraw, untouched, seatWind }: ScoringHand,
  pair: Tile,
  sets: readonly ScoringMeld[],
  singleWait: boolean,
): ScoreItem[] {
  const items: ScoreItem[] = []
  if (sets.every((set) => set.type !== 'chow')) items.push(item('碰碰胡', 4))
  // 字牌只能組刻子，順子加數牌將就保證沒有字。
  const plain = sets.every((set) => set.type === 'chow') && pair.length === 2
  if (plain && flowers.length === 0 && !singleWait && !selfDraw) items.push(item('平胡', 2))
  // 全求是吃別人打出的牌；自摸不算。
  const allCalled = !selfDraw && hand.length === 2 && melds.every((meld) => meld.kind !== 'concealed')
  if (allCalled) items.push(item('全求', 2))
  // 天胡起手就成牌，沒有「聽哪張」可言。
  else if (singleWait && !(untouched && selfDraw && seatWind === 'E')) items.push(item('獨聽', 1))
  return items
}

const CONCEALED_TRIPLETS: Record<number, ScoreItem> = {
  3: item('三暗刻', 2),
  4: item('四暗刻', 5),
  5: item('五暗刻', 8),
}

/** 自己摸成的刻子與暗槓。concealed 是手牌的一種拆法。 */
function concealedTripletItems(
  { winningTile, selfDraw, melds = [] }: ScoringHand,
  pair: Tile,
  concealed: readonly Meld[],
): ScoreItem[] {
  // 放槍胡且胡的牌只能歸到刻子時，那一組等於是叫來的。
  const elsewhere = pair === winningTile || concealed.some((m) => m.type === 'chow' && m.tiles.includes(winningTile))
  const pungs = concealed.filter((m) => m.type === 'pung')
  const discardPung = !selfDraw && !elsewhere && pungs.some((m) => m.tiles[0] === winningTile) ? 1 : 0
  const count = pungs.length - discardPung + melds.filter((m) => m.kind === 'concealed').length
  const found = CONCEALED_TRIPLETS[count]
  return found ? [found] : []
}

/** 地聽的期限：宣告那張要是全桌打出的前八張之一。 */
const OPENING_DISCARDS = 8

/** 全桌前八張內宣告聽牌且之前沒人叫牌：天聽（莊家第一張）或地聽。這種聽牌不得過水。 */
export function isOpeningReady(readyAt: ReadyAt | null | undefined): boolean {
  return !!readyAt && readyAt.tableDiscards < OPENING_DISCARDS && !readyAt.called
}

function readyItems({ readyAt, seatWind }: ScoringHand): ScoreItem[] {
  if (!readyAt) return []
  if (!isOpeningReady(readyAt)) return [item('宣告聽牌', 1)]
  return [seatWind === 'E' && readyAt.discards === 0 ? item('天聽', 8) : item('地聽', 4)]
}

/** 天胡、地胡、海底撈月、槓上開花、搶槓胡。 */
function timingItems({ selfDraw, seatWind, untouched, replacement, lastTile, robbingKong }: ScoringHand): ScoreItem[] {
  const items: ScoreItem[] = []
  if (selfDraw && untouched) items.push(seatWind === 'E' ? item('天胡', 24) : item('地胡', 16))
  if (selfDraw && lastTile) items.push(item('海底撈月', 1))
  if (selfDraw && replacement) items.push(item('槓上開花', 1))
  if (robbingKong) items.push(item('搶槓胡', 1))
  return items
}

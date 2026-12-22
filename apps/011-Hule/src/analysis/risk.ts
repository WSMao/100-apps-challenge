/**
 * 打出某張牌放槍給各家的風險，只用公開資訊與自己的手牌推估。
 * 「安全」只用在本桌規則下確定胡不了的情況；其餘一律是推估值。
 */
import { nextSeat, type SeatView, type Tile } from '../engine'

export type RiskLevel = 'safe' | 'low' | 'mid' | 'high'

export interface OpponentRisk {
  seat: SeatView['seat']
  level: RiskLevel
  /** 0 到 1 的相對風險，只用來排序；安全是 0。 */
  score: number
  reasons: string[]
}

/** remaining 是各牌在別家手牌與牌牆裡最多還有幾張。 */
export function discardRisks(view: SeatView, remaining: (tile: Tile) => number) {
  const down = nextSeat(view.seat)
  const opponents = [down, nextSeat(down), nextSeat(nextSeat(down))]
  return (tile: Tile): OpponentRisk[] => {
    const waits = possibleWaits(tile, remaining)
    return opponents.map((seat) => {
      const proof = waits.length === 0 ? '剩下看不到的牌湊不出任何能胡這張的型' : safeReason(view, seat, tile)
      if (proof) return { seat, level: 'safe', score: 0, reasons: [proof] }
      return { seat, ...estimate(view, seat, tile, waits, remaining) }
    })
  }
}

/** 各種聽法的相對份量；單吊與碰胡依還沒看到的張數放大。 */
const WEIGHT = { 'two-sided': 0.14, closed: 0.06, edge: 0.06, pair: 0.05, pung: 0.03 }
const WAIT_NAMES = { 'two-sided': '兩面', closed: '嵌張', edge: '邊張', pair: '單吊', pung: '碰胡' }
const SUIT_GROUPS = { m: '萬子', p: '筒子', s: '條子' } as const

/** 被叫走的牌不在牌河裡，以打牌紀錄為準。 */
function discardsOf({ players, discardLog }: SeatView, seat: number): number {
  return Math.max(players[seat]!.river.length, discardLog.filter((record) => record.seat === seat).length)
}

/** seat 已經聽牌的可能性（推估），0 到 1：宣告了就是 1，否則看副露與打過幾張。 */
export function threatOf(view: SeatView, seat: number): number {
  const { ready, melds } = view.players[seat]!
  return ready ? 1 : Math.min(0.85, 0.12 + 0.15 * melds.length + 0.025 * discardsOf(view, seat))
}

/** 聽牌可能性 × 這張能被胡的型。 */
function estimate(view: SeatView, seat: number, tile: Tile, waits: Wait[], remaining: (tile: Tile) => number) {
  const { ready, melds, river } = view.players[seat]!
  const reasons: string[] = []

  const discards = discardsOf(view, seat)
  const threat = threatOf(view, seat)
  reasons.push(
    ready
      ? '他已宣告聽牌'
      : `他沒有宣告聽牌（副露 ${melds.length} 組、打過 ${discards} 張），聽牌可能性${threat < 0.35 ? '低' : threat < 0.6 ? '中' : '高'}`,
  )

  let chance = 0
  let suji = false
  for (const wait of waits) {
    let weight = WEIGHT[wait.kind]
    if (wait.kind === 'pair') weight *= remaining(tile)
    if (wait.kind === 'pung') weight *= remaining(tile) - 1
    // 兩面聽的是相隔三張的兩張牌：另一張他打過，這個型的可能性就低一些。
    if (wait.kind === 'two-sided' && river.includes(otherEnd(tile, wait.uses))) {
      weight /= 2
      suji = true
    }
    // 搭子要用的牌只剩一張沒看到，湊成的機會減半。
    if (wait.uses[0] !== tile && wait.uses.some((used) => remaining(used) < 2)) weight /= 2
    chance += weight
  }
  reasons.push(`可能的聽法：${[...new Set(waits.map((wait) => WAIT_NAMES[wait.kind]))].join('、')}（沒看到的同張 ${remaining(tile)} 張）`)
  if (suji) reasons.push('筋：他打過相隔三張的牌，兩面聽的可能性較低')

  if (river.includes(tile)) {
    chance /= 2
    reasons.push('他打過這張，但本桌沒有振聽，打過的牌之後仍可胡')
  }

  const declared = view.discardLog.findIndex((record) => record.seat === seat && record.declared)
  if (ready && declared >= 0 && view.discardLog.slice(declared + 1).some((record) => record.tile === tile)) {
    chance *= 0.15
    reasons.push('他宣告聽牌後這張出現過卻沒胡，多半不是他聽的牌（仍可能是故意放過）')
  }

  const lean = suitLean(melds)
  if (lean && tile.length === 2) {
    chance *= tile[0] === lean ? 1.4 : 0.6
    reasons.push(`他的副露偏${SUIT_GROUPS[lean]}`)
  }

  const score = threat * Math.min(1, chance)
  const level: RiskLevel = score < 0.12 ? 'low' : score < 0.25 ? 'mid' : 'high'
  return { level, score, reasons }
}

/** 兩面搭子 uses 聽 tile 時，另一頭聽的牌。 */
function otherEnd(tile: Tile, uses: Tile[]): Tile {
  const [low, high] = uses.map((used) => Number(used[1])) as [number, number]
  return `${tile[0]}${Number(tile[1]) > high ? low - 1 : high + 1}` as Tile
}

/** 兩組以上的副露只用到同一門數牌時，回傳那一門。 */
function suitLean(melds: SeatView['players'][number]['melds']) {
  const suits = melds.flatMap((meld) => (meld.tiles?.[0]!.length === 2 ? [meld.tiles[0][0] as 'm' | 'p' | 's'] : []))
  return suits.length >= 2 && suits.every((suit) => suit === suits[0]) ? suits[0]! : null
}

/** 胡 tile 時它可能待的位置：和手上哪兩張（或一張）湊在一起。 */
interface Wait {
  kind: 'pair' | 'pung' | 'two-sided' | 'closed' | 'edge'
  uses: Tile[]
}

/** 看不到的牌還湊得出的聽法；是必要條件，一種都沒有就一定胡不了。 */
function possibleWaits(tile: Tile, remaining: (tile: Tile) => number): Wait[] {
  const waits: Wait[] = [
    { kind: 'pair', uses: [tile] },
    { kind: 'pung', uses: [tile, tile] },
  ]
  if (tile.length === 2) {
    const rank = Number(tile[1])
    const at = (n: number) => `${tile[0]}${n}` as Tile
    for (const low of [rank - 2, rank - 1, rank]) {
      if (low < 1 || low > 7) continue
      const uses = [low, low + 1, low + 2].filter((n) => n !== rank).map(at)
      // 中間缺的是嵌張；12 等 3、89 等 7 是邊張；其餘是兩面。
      const edge = (low === 1 && rank === 3) || (low === 7 && rank === 7)
      waits.push({ kind: low === rank - 1 ? 'closed' : edge ? 'edge' : 'two-sided', uses })
    }
  }
  return waits.filter(({ uses }) => uses.every((used) => remaining(used) >= uses.filter((u) => u === used).length))
}

/** 本桌規則下 seat 一定胡不了 tile 的理由；沒有把握時回傳 null。 */
function safeReason({ discardLog }: SeatView, seat: number, tile: Tile): string | null {
  // 他上次打牌之後沒再摸牌：這段時間出現過的牌，他不是不胡那張，就是放棄了而過水。
  const last = discardLog.findLastIndex((record) => record.seat === seat)
  if (discardLog.slice(last + 1).some((record) => record.tile === tile)) {
    return '他打牌之後這張出現過沒胡：不是他要的牌，就是他已過水，摸牌前胡不了'
  }
  // 他自己剛打的那張：打之前摸過牌的話，能胡卻打掉就是過水。吃、碰後直接打的不算。
  const own = discardLog[last]
  if (own?.tile === tile && own.drew) {
    return '這是他最新打出的現物：打之前摸過牌，就算湊得成胡牌也已過水'
  }
  return null
}

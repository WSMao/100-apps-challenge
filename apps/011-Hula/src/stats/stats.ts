/** 本機戰績：只看座位可見狀態，單機與連線牌桌都適用。 */
import type { SeatView } from '../engine'

export interface Stats {
  /** 打完的局數（含流局）。 */
  hands: number
  wins: number
  /** 放槍次數；一炮多響算一次。 */
  dealIns: number
  /** 胡過最大的牌型台數（不含莊家台與連莊台）。 */
  maxTai: number
}

const KEY = 'hula.stats'

/** last 是最後記過那一局的指紋，避免重新掛載或重連時重複計算。 */
type Saved = Stats & { last?: string }

function read(): Saved {
  let input: Record<string, unknown> = {}
  try {
    input = JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? {}
  } catch {
    // 壞資料就從零開始。
  }
  const count = (key: keyof Stats) => {
    const found = input[key]
    return Number.isInteger(found) && (found as number) >= 0 ? (found as number) : 0
  }
  return {
    hands: count('hands'),
    wins: count('wins'),
    dealIns: count('dealIns'),
    maxTai: count('maxTai'),
    last: typeof input.last === 'string' ? input.last : undefined,
  }
}

export function loadStats(): Stats {
  const { last: _, ...stats } = read()
  return stats
}

/** 一局結束時記一筆；還沒結束或已經記過就不動。 */
export function recordHand(view: SeatView): void {
  const { result } = view
  if (!result) return
  const stats = read()
  const last = JSON.stringify([
    result,
    view.dealer,
    view.dealerStreak,
    view.roundWind,
    view.players.map((player) => [player.score, player.river, player.flowers]),
  ])
  if (stats.last === last) return
  const won = result.type === 'win' ? result.winners.find((winner) => winner.seat === view.seat) : undefined
  const next: Saved = {
    hands: stats.hands + 1,
    wins: stats.wins + (won ? 1 : 0),
    dealIns: stats.dealIns + (result.type === 'win' && result.from === view.seat ? 1 : 0),
    maxTai: Math.max(stats.maxTai, won?.score.tai ?? 0),
    last,
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // 存不了（無痕模式等）就不記。
  }
}

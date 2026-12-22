/**
 * 綜合建議：在「快點聽牌」和「不要放槍」之間取捨。
 * 依自己離聽牌多遠、別家有多像聽牌決定攻守，再挑一張並說明放棄了什麼。
 */
import type { SeatView, Tile } from '../engine'
import { POSITIONS } from '../labels/seatLabels'
import { tileName } from '../labels/tileName'
import type { DiscardOption } from './analyze'
import { threatOf, type RiskLevel } from './risk'

export type Stance = 'attack' | 'balance' | 'defend'

export interface Advice {
  discard: Tile
  stance: Stance
  reasons: string[]
}

export const LEVEL_NAMES: Record<RiskLevel, string> = { safe: '安全', low: '低', mid: '中', high: '高' }

/** 聽牌可能性到這裡才當一回事。 */
const ALARM = 0.6
/** 兼顧時，最安全的打法放槍風險仍超過這裡就改守。 */
const TOO_RISKY = 0.35

/** 只看牌效率：離聽牌近的在前，一樣近比進張多寡，再比台數。 */
export function byEfficiency(a: DiscardOption, b: DiscardOption): number {
  const tai = (option: DiscardOption) => Math.max(0, ...option.prospects.map((prospect) => prospect.tai))
  return a.shanten - b.shanten || b.remaining - a.remaining || tai(b) - tai(a)
}

/** 打這張至少放槍給一家的風險。 */
function danger({ risks }: DiscardOption): number {
  return 1 - risks.reduce((pass, risk) => pass * (1 - risk.score), 1)
}

export function advise(view: SeatView, options: readonly DiscardOption[]): Advice | null {
  const ranked = [...options].sort(byEfficiency)
  const fastest = ranked[0]
  if (!fastest || fastest.discard === null) return null
  const safest = (from: DiscardOption[]) => [...from].sort((a, b) => danger(a) - danger(b) || byEfficiency(a, b))[0]!

  const seats = fastest.risks.map((risk) => risk.seat)
  const alarms = seats.filter((seat) => threatOf(view, seat) >= ALARM)
  const sameSpeed = ranked.filter((option) => option.shanten === fastest.shanten)

  let stance: Stance
  let pick: DiscardOption
  let why: string
  if (alarms.length === 0) {
    stance = 'attack'
    // 進張差不多的打法裡挑風險低的。
    pick = safest(sameSpeed.filter((option) => option.remaining >= fastest.remaining * 0.9))
    why = '以進攻為主：優先聽得快、進張多'
  } else if (fastest.shanten === 0) {
    stance = 'attack'
    // 聽的牌全被看光的打法等於沒聽，除非每一種都是。
    const live = sameSpeed.filter((option) => option.remaining > 0)
    pick = safest(live.length > 0 ? live : sameSpeed)
    why = '你已能聽牌，值得拚：保持聽牌，在還胡得到的打法裡挑較安全的'
  } else if (fastest.shanten === 1 && danger(safest(sameSpeed)) < TOO_RISKY) {
    stance = 'balance'
    pick = safest(sameSpeed)
    why = '攻守兼顧：你只差 1 張聽牌，保持速度，挑較安全的打'
  } else {
    stance = 'defend'
    pick = safest(ranked)
    why = `建議防守：你還差 ${fastest.shanten} 張聽牌，搶先胡牌的機會不大，先求不放槍`
  }

  const label = (seat: number) => POSITIONS[(seat - view.seat + 4) % 4]!.label
  const threats = alarms.map((seat) => (view.players[seat]!.ready ? `${label(seat)}已宣告聽牌` : `${label(seat)}很可能已聽牌`))
  const describe = (option: DiscardOption) =>
    `打${tileName(option.discard!)}（${option.shanten === 0 ? '聽牌' : `還差 ${option.shanten} 張`}、進張 ${option.remaining} 張；` +
    `${option.risks.map((risk) => `${label(risk.seat)}${risk.level === 'safe' ? '安全' : `風險${LEVEL_NAMES[risk.level]}`}`).join('、')}）`

  const reasons = [threats.join('、') || '目前沒有人宣告聽牌，聽牌跡象不明顯', why, `建議${describe(pick)}`]
  if (pick.shanten > fastest.shanten || pick.remaining < fastest.remaining) {
    reasons.push(`沒選進張最好的${describe(fastest)}：它快一些，但放槍風險較高`)
  } else {
    const safer = safest(ranked)
    if (danger(safer) < danger(pick)) {
      reasons.push(`更安全的是${describe(safer)}，但會拖慢聽牌，目前不值得`)
    }
  }
  return { discard: pick.discard!, stance, reasons }
}

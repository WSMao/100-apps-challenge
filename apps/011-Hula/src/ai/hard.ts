import { removeTiles, type Action, type SeatView, type Suit, type Tile } from '../engine'
import { discardRisk, tableThreat } from './defense'
import { acceptance, seenCounts, shape, waitsLeft } from './efficiency'
import { chooseNormal } from './normal'
import { shanten } from './shanten'
import { flushTarget, offSuit } from './target'
import { usefulness } from './usefulness'

/** 一份風險抵幾張進張。 */
const RISK_WEIGHT = 8
/** 牌型延展性（手牌周邊還沒看到的張數）相對於進張的比重。 */
const SHAPE_WEIGHT = 0.1
/** 向聽數不變的吃碰，進張要多到這個倍數才叫。 */
const WIDER = 1.3
/** 非起手時，聽的牌至少還有這麼多張沒看到才宣告（宣告後手牌鎖住、不能防守）。 */
const DECLARE_WAITS = 8

type Call = Extract<Action, { type: 'chow' | 'pung' }>

/** 高手：算進張、看牌河防守、有機會就做大台。 */
export function chooseHard(view: SeatView): Action | null {
  const hu = view.legalActions.find((action) => action.type === 'hu')
  if (hu) return hu
  // 別家快胡、自己還很遠時棄胡：不叫牌，只打安全牌。
  const folding = isFolding(view)
  const pass = view.legalActions.find((action) => action.type === 'pass') ?? null
  if (folding) return chooseDiscard(view, true) ?? pass
  const suit = flushTarget(view)
  return chooseCall(view, suit) ?? declareReady(view) ?? chooseDiscard(view, false, suit) ?? pass
}

/** 別家很可能聽牌、自己還差兩張以上時棄胡。 */
function isFolding(view: SeatView): boolean {
  return tableThreat(view) >= 0.7 && shanten(view.hand, view.players[view.seat]!.melds.length) >= 2
}

/** 吃碰槓：先照一般的判斷，沒有的話再找能讓進張明顯變多的吃碰。 */
function chooseCall(view: SeatView, suit: Suit | null): Action | null {
  const allowed = {
    ...view,
    legalActions: view.legalActions.filter((action) => !(suit && breaksFlush(action, suit))),
  }
  const call = chooseNormal(allowed)
  if (call && (call.type === 'chow' || call.type === 'pung' || call.type === 'kong')) return call
  return widerCall(allowed)
}

const breaksFlush = (action: Action, suit: Suit) =>
  (action.type === 'chow' || action.type === 'pung') && offSuit(action.tile, suit)

/** 向聽數不變但進張大幅變多的吃碰。 */
function widerCall(view: SeatView): Call | null {
  if (view.hand.length % 3 !== 1) return null
  const melds = view.players[view.seat]!.melds.length
  const seen = seenCounts(view)
  const current = shanten(view.hand, melds)
  let best: Call | null = null
  let bestScore = acceptance(view.hand, melds, seen) * WIDER
  for (const action of view.legalActions) {
    if (action.type !== 'pung' && action.type !== 'chow') continue
    const after = removeTiles(view.hand, action.type === 'pung' ? [action.tile, action.tile] : action.using)
    for (const tile of new Set(after)) {
      const rest = removeTiles(after, [tile])
      if (shanten(rest, melds + 1) !== current) continue
      const score = acceptance(rest, melds + 1, seen)
      if (score > bestScore) [best, bestScore] = [action, score]
    }
  }
  return best
}

/** 起手聽牌一定宣告（天聽、地聽）；之後只在聽的牌夠多、沒人威脅時宣告。 */
function declareReady(view: SeatView): Action | null {
  const melds = view.players[view.seat]!.melds
  const first = view.players[view.seat]!.river.length === 0 && view.players.every((p) => p.melds.length === 0)
  const seen = seenCounts(view)
  let best: Action | null = null
  let bestWaits = first ? 0 : DECLARE_WAITS
  if (!first && tableThreat(view) >= 0.7) return null
  for (const action of view.legalActions) {
    if (action.type !== 'declare-ready') continue
    const waits = waitsLeft(removeTiles(view.hand, [action.tile]), melds.flatMap((m) => m.tiles ?? []), seen)
    if (waits >= bestWaits) [best, bestWaits] = [action, waits]
  }
  return best
}

/**
 * 平常先求最接近聽牌，再比進張、延展性與風險；棄胡時只看風險。
 * 做混一色、清一色時只從另一門挑，寧可慢一步。
 */
function chooseDiscard(view: SeatView, folding: boolean, suit: Suit | null = null): Action | null {
  const melds = view.players[view.seat]!.melds.length
  const seen = seenCounts(view)
  let options = view.legalActions.flatMap((action) => (action.type === 'discard' ? [action] : []))
  const off = suit ? options.filter((action) => offSuit(action.tile, suit)) : []
  if (off.length > 0) options = off
  if (options.length === 0) return null
  const rated = options.map((action) => {
    const rest: Tile[] = removeTiles(view.hand, [action.tile])
    return { action, rest, shanten: shanten(rest, melds), risk: discardRisk(view, action.tile, seen) }
  })
  const closest = Math.min(...rated.map((option) => option.shanten))
  return rated
    .filter((option) => folding || option.shanten === closest)
    .map(({ action, rest, risk }) => ({
      action,
      score: folding ? -risk : acceptance(rest, melds, seen) + SHAPE_WEIGHT * shape(rest, seen) - RISK_WEIGHT * risk,
      tie: usefulness(action.tile, view.hand),
    }))
    .reduce((best, next) => (next.score > best.score || (next.score === best.score && next.tie < best.tie) ? next : best))
    .action
}

/**
 * 提示的分析器。輸入只有座位可見狀態（SeatView），型別上拿不到他人手牌與牌牆。
 */
import { removeTiles, TILE_KINDS, waitingTiles, type SeatView, type Tile } from '../engine'
import { shanten } from '../ai/shanten'
import { advise, type Advice } from './advice'
import { discardRisks, type OpponentRisk } from './risk'
import { reachableProspects, scorer, waitProspect, type Prospect } from './prospects'

export type { Advice, OpponentRisk, Prospect }

export interface Draw {
  tile: Tile
  /** 還沒看到的張數。 */
  remaining: number
}

export interface DiscardOption {
  /** 打掉哪一張；null 表示現在不用打牌，分析目前手牌。 */
  discard: Tile | null
  /** 打完離聽牌還差幾張；0 是聽牌。 */
  shanten: number
  /** 進張：聽牌時是聽的牌，否則是能讓向聽數減少的牌。 */
  draws: Draw[]
  /** 進張總剩餘張數。 */
  remaining: number
  /** 下一張摸到進張的機率：remaining / 所有沒看到的非花牌。 */
  probability: number
  /** 可能做到的台型，以放槍胡計：不含自摸、莊家台與連莊台。 */
  prospects: Prospect[]
  /** 打這張放槍給各家的風險（推估值），依下家、對家、上家；不用打牌時是空的。 */
  risks: OpponentRisk[]
}

export interface HandAnalysis {
  options: DiscardOption[]
  /** 綜合建議（推估值）；不用打牌時是 null。 */
  advice: Advice | null
}

/** 這個座位看得到的所有牌：自己的手牌、四家的牌河與副露、正要加槓的牌。 */
function visibleTiles({ hand, players, robbing }: SeatView): Tile[] {
  return [
    ...hand,
    ...players.flatMap((player) => [...player.river, ...player.melds.flatMap((meld) => meld.tiles ?? [])]),
    ...(robbing ? [robbing.tile] : []),
  ]
}

export function analyzeHand(view: SeatView): HandAnalysis {
  const me = view.players[view.seat]!
  const melded = me.melds.flatMap((meld) => meld.tiles ?? [])
  const seen = visibleTiles(view)
  const remaining = (kind: Tile) => 4 - seen.filter((tile) => tile === kind).length

  const unseen = TILE_KINDS.reduce((sum, kind) => sum + remaining(kind), 0)

  const score = scorer(view)

  const risksOf = discardRisks(view, remaining)

  const discards = view.legalActions.flatMap((action) => (action.type === 'discard' ? [action.tile] : []))
  // 手上是 3n+1 張（還沒摸牌）時沒有牌可打，直接分析目前手牌。
  const waiting = view.hand.length % 3 === 1 && !view.result
  const options = (waiting ? [null] : discards).map((discard) => {
    const rest = discard === null ? view.hand : removeTiles(view.hand, [discard])
    const current = shanten(rest, me.melds.length)
    const useful =
      current === 0
        ? waitingTiles(rest, melded)
        : TILE_KINDS.filter((kind) => shanten([...rest, kind], me.melds.length) < current)
    const draws = useful.map((tile) => ({ tile, remaining: remaining(tile) }))
    const total = draws.reduce((sum, draw) => sum + draw.remaining, 0)
    const prospects =
      current === 0
        ? useful.flatMap((tile) => waitProspect(score, rest, tile))
        : reachableProspects(view, score, rest, TILE_KINDS.map(remaining))
    return { discard, shanten: current, draws, remaining: total, probability: total / unseen, prospects, risks: discard === null ? [] : risksOf(discard) }
  })
  return { options, advice: advise(view, options) }
}

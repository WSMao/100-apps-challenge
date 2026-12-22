/**
 * 別家打出牌後的回應窗口：能動作的座位各自回應，全部回應完依優先順序決定。
 * 胡 > 碰、槓 > 吃；新增種類時加進 ClaimType、CLAIM_PRIORITY 與 claimOptions。
 */
import { isWinningHand } from './hand'
import { nextSeat, type Seat } from './seats'
import type { Claim, ClaimType, GameState } from './state'
import type { Tile } from './tiles'

const CLAIM_PRIORITY: Record<ClaimType, number> = { hu: 3 }

/** seat 對 from 打出的 tile 可以喊什麼。 */
function claimOptions(state: GameState, seat: Seat, tile: Tile): ClaimType[] {
  const player = state.players[seat]!
  const options: ClaimType[] = []
  if (!player.passedWin && isWinningHand([...player.hand, tile])) options.push('hu')
  return options
}

/** 沒有人能動作時回傳 null。 */
export function openClaim(state: GameState, from: Seat, tile: Tile): Claim | null {
  const options: Claim['options'] = {}
  for (let seat = nextSeat(from); seat !== from; seat = nextSeat(seat)) {
    const found = claimOptions(state, seat, tile)
    if (found.length > 0) options[seat] = found
  }
  return Object.keys(options).length > 0 ? { from, tile, options, responses: {} } : null
}

export function pendingOptions(claim: Claim, seat: Seat): readonly ClaimType[] {
  return claim.responses[seat] ? [] : (claim.options[seat] ?? [])
}

/** 全部回應完才有結果：優先順序最高的喊牌者，依放槍者下手起算的順序；還在等則回傳 null。 */
export function settleClaim(claim: Claim): { type: ClaimType; seats: Seat[] } | 'all-passed' | null {
  const calls: { seat: Seat; type: ClaimType }[] = []
  for (let seat = nextSeat(claim.from); seat !== claim.from; seat = nextSeat(seat)) {
    if (!claim.options[seat]) continue
    const response = claim.responses[seat]
    if (!response) return null
    if (response !== 'pass') calls.push({ seat, type: response })
  }
  if (calls.length === 0) return 'all-passed'
  const best = calls.reduce((a, b) => (CLAIM_PRIORITY[b.type] > CLAIM_PRIORITY[a.type] ? b : a))
  return { type: best.type, seats: calls.filter((call) => call.type === best.type).map((call) => call.seat) }
}

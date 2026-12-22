/**
 * 別家打出牌後的回應窗口：能動作的座位各自回應，全部回應完依優先順序決定。
 * 胡 > 碰、槓 > 吃；新增種類時加進 ClaimType、CLAIM_PRIORITY 與 claimOptions。
 */
import { isWinningHand, kongKeepsWaits } from './hand'
import { isFirstTurnReady } from './scoring'
import { canDrawReplacement } from './wall'
import { nextSeat, SEATS, type Seat } from './seats'
import type { Claim, ClaimType, GameState } from './state'
import type { Tile } from './tiles'

const CLAIM_PRIORITY: Record<ClaimType, number> = { hu: 3, kong: 2, pung: 2, chow: 1 }

/** seat 對 from 打出的 tile 可以喊什麼。 */
function claimOptions(state: GameState, from: Seat, seat: Seat, tile: Tile): ClaimType[] {
  const player = state.players[seat]!
  const options: ClaimType[] = []
  if (!player.passedWin && isWinningHand([...player.hand, tile])) options.push('hu')
  // 天聽、地聽不得過水，能胡時只給胡。
  if (options.length > 0 && isFirstTurnReady(player.readyAt)) return options
  const copies = player.hand.filter((other) => other === tile).length
  // 宣告聽牌後手牌鎖定：不能吃碰，只能槓不改變聽牌的牌。
  if (!player.ready && copies >= 2) options.push('pung')
  const keeps = () => kongKeepsWaits(player.hand, player.melds.flatMap((m) => m.tiles), tile)
  if (copies === 3 && canDrawReplacement(state) && (!player.ready || keeps())) options.push('kong')
  if (!player.ready && seat === nextSeat(from) && chowChoices(player.hand, tile).length > 0) {
    options.push('chow')
  }
  return options
}

/** 手上能和 tile 湊成順子的各種兩張組合，依順子由小到大。 */
export function chowChoices(hand: readonly Tile[], tile: Tile): [Tile, Tile][] {
  if (tile.length !== 2) return []
  const rank = Number(tile[1])
  return [[-2, -1], [-1, 1], [1, 2]]
    .map((gaps) => gaps.map((gap) => `${tile[0]}${rank + gap}` as Tile) as [Tile, Tile])
    .filter((pair) => pair.every((other) => hand.includes(other)))
}

/** 沒有人能動作時回傳 null。 */
export function openClaim(state: GameState, from: Seat, tile: Tile): Claim | null {
  const options: Claim['options'] = {}
  for (let seat = nextSeat(from); seat !== from; seat = nextSeat(seat)) {
    const found = claimOptions(state, from, seat, tile)
    if (found.length > 0) options[seat] = found
  }
  return Object.keys(options).length > 0 ? { from, tile, options, responses: {}, robbing: false } : null
}

/** from 要用 tile 加槓時的搶胡窗口；沒有人能搶時回傳 null。 */
export function openRobClaim(state: GameState, from: Seat, tile: Tile): Claim | null {
  const claim = openClaim(state, from, tile)
  if (!claim) return null
  const options: Claim['options'] = {}
  for (const seat of SEATS) if (claim.options[seat]?.includes('hu')) options[seat] = ['hu']
  return Object.keys(options).length > 0 ? { ...claim, options, robbing: true } : null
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

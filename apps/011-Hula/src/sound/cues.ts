/** 由座位可見狀態的前後差異判斷該出什麼聲；單機與連線牌桌都適用。 */
import type { SeatView } from '../engine'

export type Cue = 'discard' | 'chow' | 'pung' | 'kong' | 'hu'

const discards = (view: SeatView) => view.players.reduce((sum, player) => sum + player.river.length, 0)

/** 新亮出（或由碰加槓）的那組副露。 */
function newMeld(before: SeatView, after: SeatView): Cue | null {
  for (const player of after.players) {
    const known = before.players[player.seat]!.melds
    const found = player.melds.find((meld, i) => meld.type !== known[i]?.type)
    if (found) return found.type
  }
  return null
}

export function soundCue(before: SeatView, after: SeatView): Cue | null {
  if (after.result?.type === 'win' && !before.result) return 'hu'
  return newMeld(before, after) ?? (discards(after) > discards(before) ? 'discard' : null)
}

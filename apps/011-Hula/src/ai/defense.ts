/** 只用牌河、副露、聽牌宣告與看得到的張數推估放槍風險。 */
import type { PublicPlayer, SeatView, Tile } from '../engine'

/** 這家有多像已經聽牌，0 到 1。宣告聽牌是公開的；沒宣告只能看副露組數。 */
function threatOf(player: PublicPlayer): number {
  if (player.ready) return 1
  const melds = player.melds.length
  return melds >= 4 ? 0.7 : melds === 3 ? 0.35 : 0
}

/** 打出 tile 給這家胡的相對風險，0 到 1。seen 是自己看得到的該牌張數（含手上這張）。 */
function dangerTo(player: PublicPlayer, tile: Tile, seen: (tile: Tile) => number): number {
  // 他自己打過而沒胡：宣告聽牌後手牌鎖住，幾乎不可能聽這張。
  if (player.river.includes(tile)) return player.ready ? 0 : 0.15
  if (tile.length === 1) return [0.5, 0.45, 0.2, 0.05, 0][seen(tile)] ?? 0
  const rank = Number(tile[1])
  // 中張能被兩面聽到，么九只有一邊。
  let danger = rank === 1 || rank === 9 ? 0.6 : rank === 2 || rank === 8 ? 0.75 : 1
  // 筋：牌河裡有隔三的牌，兩面聽這張的機會小很多。
  const sides = [rank - 3, rank + 3].filter((other) => other >= 1 && other <= 9)
  const covered = sides.filter((other) => player.river.includes(`${tile[0]}${other}` as Tile)).length
  danger *= 1 - 0.5 * (covered / sides.length)
  return danger * (1 - 0.15 * (seen(tile) - 1))
}

/** 對所有對手合計的風險。 */
export function discardRisk(view: SeatView, tile: Tile, seen: (tile: Tile) => number): number {
  return opponents(view).reduce((sum, player) => sum + threatOf(player) * dangerTo(player, tile, seen), 0)
}

/** 對手裡最接近胡牌的威脅程度。 */
export function tableThreat(view: SeatView): number {
  return Math.max(...opponents(view).map(threatOf))
}

const opponents = (view: SeatView) => view.players.filter((player) => player.seat !== view.seat)

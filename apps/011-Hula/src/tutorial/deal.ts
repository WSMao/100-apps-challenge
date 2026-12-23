/** 把教學用的固定牌局推到「輪到玩家（座位 0）決定」的那一刻。 */
import {
  applyAction,
  createGame,
  FULL_WALL,
  HAND_SIZE,
  isFlower,
  stackWall,
  type GameState,
  type Seat,
  viewFor,
  type Tile,
} from '../engine'

export interface TutorialDeal {
  /** 0 由玩家做莊；3 由上家做莊，2 由對家做莊。 */
  dealer?: Seat
  /** 玩家的起手 16 張。 */
  hand: readonly Tile[]
  /** 莊家開門摸的那張起依序摸到的牌；莊家不是玩家時，第一張會直接打出來給玩家叫。 */
  draws: readonly Tile[]
  replacements?: readonly Tile[]
  /** 先讓大家摸什麼打什麼這麼多次，再交給玩家（避免變成天胡、地胡）。 */
  skip?: number
}

export function dealLesson({ dealer = 0, hand, draws, replacements = [], skip = 0 }: TutorialDeal): GameState {
  const pool: Tile[] = FULL_WALL.filter((tile) => !isFlower(tile))
  for (const tile of [...hand, ...draws, ...replacements]) {
    if (!isFlower(tile)) pool.splice(pool.indexOf(tile), 1)
  }
  // 對手的手牌只是陪打：跳著抽，湊不出什麼牌型。
  const others = [1, 2, 3].map((k) => pool.filter((_, i) => i % 5 === k).slice(0, HAND_SIZE))
  const wall = stackWall({ dealer, hands: [hand, ...others], draws, replacements })
  let game = createGame({ seed: 1, setup: { dealer, wall } })
  if (dealer !== 0) game = passOthers(applyAction(game, { type: 'discard', seat: dealer, tile: draws[0]! }))
  for (let i = 0; i < skip; i++) game = discardDrawn(game)
  return game
}

function discardDrawn(game: GameState): GameState {
  const seat = game.turn
  const next = passOthers(applyAction(game, { type: 'discard', seat, tile: game.drawn! }))
  // 開場的過水過程中玩家能叫牌的話，一律放過。
  const pass = viewFor(next, 0).legalActions.find((action) => action.type === 'pass' && next.claim)
  return pass ? passOthers(applyAction(next, pass)) : next
}

/** 教學裡對手一律不叫牌。 */
export function passOthers(game: GameState): GameState {
  for (const seat of [1, 2, 3] as const) {
    const pass = viewFor(game, seat).legalActions.find((action) => action.type === 'pass')
    if (game.claim && pass) return passOthers(applyAction(game, pass))
  }
  return game
}

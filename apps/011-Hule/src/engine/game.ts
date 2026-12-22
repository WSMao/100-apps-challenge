import { IllegalActionError, type Action } from './actions'
import { legalActions } from './legal'
import { nextRandom, shuffle } from './rng'
import { nextSeat, SEATS, type Seat } from './seats'
import type { GameState, PlayerState } from './state'
import { sortTiles, type Tile } from './tiles'
import { DEAD_WALL_SIZE, FULL_WALL, HAND_SIZE } from './wall'

export interface NewGameOptions {
  seed: number
  /** 固定牌局：指定莊家與牌牆順序。省略時依種子決定。 */
  setup?: { dealer: Seat; wall: readonly Tile[] }
}

/** 決定莊家的方式以外，每一局開始時沿用的資訊。 */
type HandSetup = Pick<GameState, 'dealer' | 'dealerStreak' | 'roundWind'>

export function createGame({ seed, setup }: NewGameOptions): GameState {
  const first = { dealerStreak: 0, roundWind: 'E' } as const
  if (setup) return deal({ ...first, dealer: setup.dealer }, setup.wall, seed)
  const [dealerRoll, rng] = nextRandom(seed)
  return shuffleAndDeal({ ...first, dealer: SEATS[Math.floor(dealerRoll * 4)]! }, rng)
}

/** 套用動作並回傳新的牌局；原牌局不變。不合法時丟出 IllegalActionError。 */
export function applyAction(state: GameState, action: Action): GameState {
  if (!isLegal(state, action)) throw new IllegalActionError(action)
  switch (action.type) {
    case 'discard':
      return discard(state, action.seat, action.tile)
    case 'next-hand':
      // 流局由莊家連莊。
      return shuffleAndDeal(
        { dealer: state.dealer, dealerStreak: state.dealerStreak + 1, roundWind: state.roundWind },
        state.rng,
      )
  }
}

function isLegal(state: GameState, action: Action): boolean {
  if (action.type === 'next-hand') return state.result !== null
  return legalActions(state, action.seat).some(
    (legal) => legal.type === action.type && legal.tile === action.tile,
  )
}

function shuffleAndDeal(setup: HandSetup, rng: number): GameState {
  const [wall, next] = shuffle(FULL_WALL, rng)
  return deal(setup, wall, next)
}

function deal(setup: HandSetup, tiles: readonly Tile[], rng: number): GameState {
  const wall = [...tiles]
  const hands: Tile[][] = [[], [], [], []]
  for (let i = 0; i < 4; i++) hands[(setup.dealer + i) % 4] = wall.splice(0, HAND_SIZE)
  return drawTile(
    {
      ...setup,
      rng,
      wall,
      players: hands.map((hand) => ({ hand, river: [] })),
      turn: setup.dealer,
      drawn: null,
      lastDiscard: null,
      result: null,
    },
    setup.dealer,
  )
}

/** 由牌牆頭摸一張給 seat 並輪到他。 */
function drawTile(state: GameState, seat: Seat): GameState {
  const [tile, ...wall] = state.wall
  return {
    ...updatePlayer(state, seat, (player) => ({ ...player, hand: [...player.hand, tile!] })),
    wall,
    turn: seat,
    drawn: tile!,
  }
}

function discard(state: GameState, seat: Seat, tile: Tile): GameState {
  const index = state.players[seat]!.hand.indexOf(tile)
  const discarded: GameState = {
    ...updatePlayer(state, seat, (player) => ({
      hand: sortTiles(player.hand.filter((_, i) => i !== index)),
      river: [...player.river, tile],
    })),
    drawn: null,
    lastDiscard: { seat, tile },
  }
  if (discarded.wall.length <= DEAD_WALL_SIZE) {
    return { ...discarded, result: { type: 'draw', reason: 'wall-exhausted' } }
  }
  return drawTile(discarded, nextSeat(seat))
}

function updatePlayer(
  state: GameState,
  seat: Seat,
  update: (player: PlayerState) => PlayerState,
): GameState {
  return { ...state, players: state.players.map((p, i) => (i === seat ? update(p) : p)) }
}

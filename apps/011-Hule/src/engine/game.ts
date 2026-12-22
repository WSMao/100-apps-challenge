import { IllegalActionError, type Action } from './actions'
import { openClaim, settleClaim } from './claims'
import { canSelfDraw, legalActions } from './legal'
import { nextRandom, shuffle } from './rng'
import { DEFAULT_RULES, type RuleSettings } from './rules'
import { nextSeat, SEATS, type Seat } from './seats'
import type { ClaimType, GameState, HandResult, PlayerState, Winner } from './state'
import { isFlower, sortTiles, type Flower, type Tile } from './tiles'
import { DEAD_WALL_SIZE, FULL_WALL, HAND_SIZE } from './wall'

export interface NewGameOptions {
  seed: number
  /** 省略的項目用預設值。 */
  rules?: Partial<RuleSettings>
  /** 固定牌局：指定莊家與牌牆順序。省略時依種子決定。 */
  setup?: { dealer: Seat; wall: readonly Tile[] }
}

/** 每一局開始時沿用的資訊。 */
type HandSetup = Pick<GameState, 'rules' | 'dealer' | 'dealerStreak' | 'roundWind'>

export function createGame({ seed, rules, setup }: NewGameOptions): GameState {
  const first = { rules: { ...DEFAULT_RULES, ...rules }, dealerStreak: 0, roundWind: 'E' } as const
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
    case 'declare-ready':
      return discard(
        updatePlayer(state, action.seat, (p) => ({ ...p, ready: true })),
        action.seat,
        action.tile,
      )
    case 'hu':
      return state.claim
        ? respond(state, action.seat, 'hu')
        : win(state, null, action.tile, [{ seat: action.seat, hand: sortTiles(state.players[action.seat]!.hand) }])
    case 'pass': {
      const passed = updatePlayer(state, action.seat, (p) => ({ ...p, passedWin: true }))
      return passed.claim ? respond(passed, action.seat, 'pass') : passed
    }
    case 'next-hand':
      return nextHand(state)
  }
}

function isLegal(state: GameState, action: Action): boolean {
  if (action.type === 'next-hand') return state.result !== null
  return legalActions(state, action.seat).some(
    (legal) => legal.type === action.type && 'tile' in legal && legal.tile === action.tile,
  )
}

/** 流局或莊家胡牌由莊家連莊，否則換下家做莊。 */
export function dealerStays(result: HandResult, dealer: Seat): boolean {
  return result.type === 'draw' || result.winners.some((winner) => winner.seat === dealer)
}

function nextHand(state: GameState): GameState {
  const { rules, dealer, dealerStreak, roundWind, result } = state
  const stays = dealerStays(result!, dealer)
  return shuffleAndDeal(
    {
      rules,
      roundWind,
      dealer: stays ? dealer : nextSeat(dealer),
      dealerStreak: stays ? dealerStreak + 1 : 0,
    },
    state.rng,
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
  const dealtState: GameState = {
      ...setup,
      rng,
      wall,
      players: hands.map((hand) => ({ hand, river: [], flowers: [], ready: false, passedWin: false })),
      turn: setup.dealer,
      drawn: null,
      lastDiscard: null,
      claim: null,
      result: null,
  }
  // 起手補花由莊家開始。
  const flowered = SEATS.reduce<GameState>(
    (state, _, i) => replaceFlowers(state, SEATS[(setup.dealer + i) % 4]!),
    dealtState,
  )
  return drawTile(flowered, setup.dealer)
}

/** 亮出 seat 手上的花牌，逐張由牌尾補牌；補到花再補。 */
function replaceFlowers(state: GameState, seat: Seat): GameState {
  const hand = state.players[seat]!.hand
  const index = hand.findIndex(isFlower)
  if (index < 0) return updatePlayer(state, seat, (p) => ({ ...p, hand: sortTiles(p.hand) }))
  const flower = hand[index] as Flower
  const wall = state.wall.slice(0, -1)
  const replacement = state.wall.at(-1)!
  const next = updatePlayer(state, seat, (p) => ({
    ...p,
    hand: [...p.hand.filter((_, i) => i !== index), replacement],
    flowers: [...p.flowers, flower],
  }))
  return replaceFlowers({ ...next, wall }, seat)
}

/** 由牌牆頭摸一張給 seat 並輪到他。 */
function drawTile(state: GameState, seat: Seat): GameState {
  let [tile, ...wall] = state.wall as [Tile, ...Tile[]]
  const flowers: Flower[] = []
  while (isFlower(tile)) {
    flowers.push(tile)
    tile = wall.pop()!
  }
  return {
    ...updatePlayer(state, seat, (player) => ({
      ...player,
      hand: [...player.hand, tile],
      flowers: [...player.flowers, ...flowers],
      passedWin: false,
    })),
    wall,
    turn: seat,
    drawn: tile,
  }
}

function discard(state: GameState, seat: Seat, tile: Tile): GameState {
  // 能自摸卻打牌，等於放棄。
  const gaveUp = canSelfDraw(state)
  const index = state.players[seat]!.hand.indexOf(tile)
  const discarded: GameState = {
    ...updatePlayer(state, seat, (player) => ({
      ...player,
      passedWin: player.passedWin || gaveUp,
      hand: sortTiles(player.hand.filter((_, i) => i !== index)),
      river: [...player.river, tile],
    })),
    drawn: null,
    lastDiscard: { seat, tile },
  }
  const claim = openClaim(discarded, seat, tile)
  return claim ? { ...discarded, claim } : passDiscard(discarded)
}

/** 打出的牌沒人要：下家摸牌，或牌牆摸完而流局。 */
function passDiscard(state: GameState): GameState {
  if (state.wall.length <= DEAD_WALL_SIZE) {
    return { ...state, result: { type: 'draw', reason: 'wall-exhausted' } }
  }
  return drawTile(state, nextSeat(state.lastDiscard!.seat))
}

function respond(state: GameState, seat: Seat, response: ClaimType | 'pass'): GameState {
  const claim = { ...state.claim!, responses: { ...state.claim!.responses, [seat]: response } }
  const settled = settleClaim(claim)
  if (settled === null) return { ...state, claim }
  const closed = { ...state, claim: null }
  if (settled === 'all-passed') return passDiscard(closed)
  switch (settled.type) {
    case 'hu': {
      const seats = state.rules.multiWin ? settled.seats : settled.seats.slice(0, 1)
      const winners = seats.map((winner) => ({
        seat: winner,
        hand: sortTiles([...state.players[winner]!.hand, claim.tile]),
      }))
      return win(closed, claim.from, claim.tile, winners)
    }
  }
}

function win(state: GameState, from: Seat | null, tile: Tile, winners: Winner[]): GameState {
  return { ...state, drawn: null, result: { type: 'win', from, tile, winners } }
}

function updatePlayer(
  state: GameState,
  seat: Seat,
  update: (player: PlayerState) => PlayerState,
): GameState {
  return { ...state, players: state.players.map((p, i) => (i === seat ? update(p) : p)) }
}

import { IllegalActionError, type Action } from './actions'
import { openClaim, openRobClaim, settleClaim } from './claims'
import { canSelfDraw, legalActions } from './legal'
import { isMatchOver, nextDealership } from './match'
import { nextRandom, shuffle } from './rng'
import { DEFAULT_RULES, type RuleSettings } from './rules'
import { nextSeat, SEATS, type Seat } from './seats'
import { settle } from './settlement'
import type { CalledMeld, ClaimType, GameState, PlayerState, WinningSeat } from './state'
import { FLOWERS, isFlower, removeTiles, sortTiles, type Flower, type Tile, type Wind } from './tiles'
import { DEAD_WALL_SIZE, FULL_WALL, HAND_SIZE } from './wall'

export interface NewGameOptions {
  seed: number
  /** 省略的項目用預設值。 */
  rules?: Partial<RuleSettings>
  /** 固定牌局：指定莊家與牌牆順序。省略時依種子決定。 */
  setup?: { dealer: Seat; wall: readonly Tile[]; firstDealer?: Seat; roundWind?: Wind }
}

/** 每一局開始時沿用的資訊。 */
type HandSetup = Pick<GameState, 'rules' | 'dealer' | 'firstDealer' | 'dealerStreak' | 'roundWind' | 'scores'>

export function createGame({ seed, rules, setup }: NewGameOptions): GameState {
  const first = { rules: { ...DEFAULT_RULES, ...rules }, dealerStreak: 0, roundWind: 'E', scores: [0, 0, 0, 0] } as const
  if (setup) {
    const { dealer, firstDealer = dealer, roundWind = first.roundWind } = setup
    return deal({ ...first, dealer, firstDealer, roundWind }, setup.wall, seed)
  }
  const [dealerRoll, rng] = nextRandom(seed)
  const dealer = SEATS[Math.floor(dealerRoll * 4)]!
  return shuffleAndDeal({ ...first, dealer, firstDealer: dealer }, rng)
}

/** 套用動作並回傳新的牌局；原牌局不變。不合法時丟出 IllegalActionError。 */
export function applyAction(state: GameState, action: Action): GameState {
  if (!isLegal(state, action)) throw new IllegalActionError(action)
  switch (action.type) {
    case 'discard':
      return discard(state, action.seat, action.tile)
    case 'declare-ready':
      return discard(
        updatePlayer(state, action.seat, (p) => ({
          ...p,
          ready: true,
          readyAt: { discards: p.discards, tableDiscards: totalDiscards(state), called: anyCalled(state) },
        })),
        action.seat,
        action.tile,
      )
    case 'hu':
      return state.claim
        ? respond(state, action.seat, 'hu')
        : win(state, null, action.tile, [winnerOf(state, action.seat, state.players[action.seat]!.hand)])
    case 'pass': {
      if (!state.claim) {
        const passed = canSelfDraw(state) ? markPassedWin(state, action.seat) : state
        return { ...passed, kongDeclined: true }
      }
      return respond(state, action.seat, 'pass')
    }
    case 'kong':
      return state.claim ? respond(state, action.seat, 'kong') : ownKong(state, action.seat, action.tile)
    case 'pung':
      return respond(state, action.seat, 'pung')
    case 'chow':
      return respond({ ...state, claim: { ...state.claim!, chowUsing: action.using } }, action.seat, 'chow')
    case 'next-hand':
      return nextHand(state)
  }
}

function isLegal(state: GameState, action: Action): boolean {
  if (action.type === 'next-hand') return state.result !== null && !isMatchOver(state)
  return legalActions(state, action.seat).some(
    (legal) =>
      legal.type === action.type &&
      'tile' in legal &&
      legal.tile === action.tile &&
      (legal.type !== 'chow' || legal.using.join() === (action as typeof legal).using.join()),
  )
}

/**
 * 用指定的牌牆開下一局。裁判用這個：牌序由它自己洗，不從牌局的種子推出。
 */
export function dealNextHand(state: GameState, wall: readonly Tile[]): GameState {
  if (!isLegal(state, { type: 'next-hand' })) throw new IllegalActionError({ type: 'next-hand' })
  return deal(carryOver(state), wall, state.rng)
}

function nextHand(state: GameState): GameState {
  return shuffleAndDeal(carryOver(state), state.rng)
}

function carryOver(state: GameState): HandSetup {
  const { rules, firstDealer, scores } = state
  return { rules, firstDealer, scores, ...nextDealership(state) }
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
      players: hands.map((hand) => ({ hand, river: [], melds: [], flowers: [], ready: false, readyAt: null, discards: 0, passedWin: false })),
      turn: setup.dealer,
      drawn: null,
      afterKong: false,
      afterFlower: false,
      kongDeclined: false,
      lastDiscard: null,
      discardLog: [],
      claim: null,
      result: null,
  }
  // 起手補花由莊家開始。
  const flowered = SEATS.reduce<GameState>(
    (state, _, i) => replaceFlowers(state, SEATS[(setup.dealer + i) % 4]!),
    dealtState,
  )
  return drawTile(flowered, setup.dealer, false, true)
}

/** 八仙過海：有人集滿八張花就直接胡，算自摸。 */
function claimEightFlowers(state: GameState): GameState {
  const seat = SEATS.find((s) => state.players[s]!.flowers.length === FLOWERS.length)
  if (seat === undefined) return state
  return win(state, null, state.drawn!, [winnerOf(state, seat, state.players[seat]!.hand)])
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

/** 摸一張給 seat 並輪到他：平常由牌牆頭摸，槓後由牌尾補；花牌一律由牌尾補。 */
function drawTile(state: GameState, seat: Seat, afterKong = false, dealing = false): GameState {
  const wall = [...state.wall]
  let tile = afterKong ? wall.pop()! : wall.shift()!
  const flowers: Flower[] = []
  while (isFlower(tile)) {
    flowers.push(tile)
    tile = wall.pop()!
  }
  return claimEightFlowers({
    ...updatePlayer(state, seat, (player) => ({
      ...player,
      hand: [...player.hand, tile],
      flowers: [...player.flowers, ...flowers],
      passedWin: false,
    })),
    wall,
    turn: seat,
    drawn: tile,
    afterKong,
    // 配牌時的補花是發牌的一部分，不算槓上開花。
    afterFlower: !dealing && flowers.length > 0,
    kongDeclined: false,
  })
}

function discard(state: GameState, seat: Seat, tile: Tile): GameState {
  // 能自摸卻打牌，等於放棄。
  const gaveUp = canSelfDraw(state)
  const { hand, ready, readyAt, discards } = state.players[seat]!
  const index = hand.indexOf(tile)
  const declared = ready && readyAt?.discards === discards
  const record = { seat, tile, drew: state.drawn !== null, declared }
  const discarded: GameState = {
    ...updatePlayer(state, seat, (player) => ({
      ...player,
      passedWin: player.passedWin || gaveUp,
      hand: sortTiles(player.hand.filter((_, i) => i !== index)),
      river: [...player.river, tile],
      discards: player.discards + 1,
    })),
    drawn: null,
    afterKong: false,
    afterFlower: false,
    lastDiscard: { seat, tile },
    discardLog: [...state.discardLog, record],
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
  // 能胡卻不喊胡，就進入過水。
  if (response !== 'hu' && claim.options[seat]!.includes('hu')) state = markPassedWin(state, seat)
  const settled = settleClaim(claim)
  if (settled === null) return { ...state, claim }
  const closed = { ...state, claim: null }
  if (settled === 'all-passed') {
    return claim.robbing ? addKong(closed, claim.from, claim.tile) : passDiscard(closed)
  }
  switch (settled.type) {
    case 'hu': {
      const seats = state.rules.multiWin ? settled.seats : settled.seats.slice(0, 1)
      const winners = seats.map((winner) =>
        winnerOf(state, winner, [...state.players[winner]!.hand, claim.tile]),
      )
      // 搶槓時那張牌還在加槓者手上，胡走後不在他手裡。
      const robbed = claim.robbing
        ? updatePlayer(closed, claim.from, (p) => ({ ...p, hand: removeTiles(p.hand, [claim.tile]) }))
        : closed
      return win(robbed, claim.from, claim.tile, winners, claim.robbing)
    }
    case 'pung': {
      const taker = settled.seats[0]!
      return meld(closed, taker, [claim.tile, claim.tile], {
        type: 'pung',
        tiles: [claim.tile, claim.tile, claim.tile],
        claimed: claim.tile,
        from: claim.from,
      })
    }
    case 'kong': {
      const taker = settled.seats[0]!
      const called = meld(closed, taker, [claim.tile, claim.tile, claim.tile], {
        type: 'kong',
        kind: 'exposed',
        tiles: [claim.tile, claim.tile, claim.tile, claim.tile],
        claimed: claim.tile,
        from: claim.from,
      })
      return drawTile(called, taker, true)
    }
    case 'chow': {
      const used = claim.chowUsing!
      return meld(closed, settled.seats[0]!, used, {
        type: 'chow',
        tiles: sortTiles([...used, claim.tile]),
        claimed: claim.tile,
        from: claim.from,
      })
    }
  }
}

/** 暗槓直接完成；加槓先讓別家有機會搶胡。 */
function ownKong(state: GameState, seat: Seat, tile: Tile): GameState {
  const { melds } = state.players[seat]!
  if (melds.some((m) => m.type === 'pung' && m.claimed === tile)) {
    const claim = openRobClaim(state, seat, tile)
    const next = { ...state, drawn: null, lastDiscard: null }
    return claim ? { ...next, claim } : addKong(next, seat, tile)
  }
  const tiles = [tile, tile, tile, tile]
  const konged = updatePlayer(state, seat, (p) => ({
    ...p,
    hand: sortTiles(removeTiles(p.hand, tiles)),
    melds: [...p.melds, { type: 'kong', kind: 'concealed', tiles }],
  }))
  return drawTile({ ...konged, lastDiscard: null }, seat, true)
}

/** 完成加槓：手上那張併入原本的碰，由牌尾補牌。 */
function addKong(state: GameState, seat: Seat, tile: Tile): GameState {
  const konged = updatePlayer(state, seat, (p) => ({
    ...p,
    hand: sortTiles(removeTiles(p.hand, [tile])),
    melds: p.melds.map((m) =>
      m.type === 'pung' && m.claimed === tile
        ? { ...m, type: 'kong', kind: 'added', tiles: [tile, tile, tile, tile] }
        : m,
    ),
  }))
  return drawTile(konged, seat, true)
}

/** 叫走別家打出的牌：亮出副露，輪到叫牌的人打牌。 */
function meld(state: GameState, seat: Seat, used: readonly Tile[], called: Exclude<CalledMeld, { kind: 'concealed' }>): GameState {
  const taken = updatePlayer(state, called.from, (p) => ({ ...p, river: p.river.slice(0, -1) }))
  return {
    ...updatePlayer(taken, seat, (p) => ({
      ...p,
      hand: removeTiles(p.hand, used),
      melds: [...p.melds, called],
    })),
    turn: seat,
    drawn: null,
    lastDiscard: null,
  }
}

function markPassedWin(state: GameState, seat: Seat): GameState {
  return updatePlayer(state, seat, (p) => ({ ...p, passedWin: true }))
}

function totalDiscards(state: GameState): number {
  return state.players.reduce((sum, player) => sum + player.discards, 0)
}

function anyCalled(state: GameState): boolean {
  return state.players.some((player) => player.melds.length > 0)
}

function winnerOf(state: GameState, seat: Seat, hand: readonly Tile[]): WinningSeat {
  const { melds, discards, readyAt } = state.players[seat]!
  return { seat, hand: sortTiles(hand), melds: [...melds], discards, readyAt }
}

function win(
  state: GameState,
  from: Seat | null,
  tile: Tile,
  seated: WinningSeat[],
  robbingKong = false,
): GameState {
  const context = {
    totalDiscards: totalDiscards(state),
    called: anyCalled(state),
    afterKong: state.afterKong,
    afterFlower: state.afterFlower,
    lastTile: state.wall.length <= DEAD_WALL_SIZE,
    robbingKong,
  }
  const { winners, deltas } = settle(state, from, tile, seated, context)
  return {
    ...state,
    drawn: null,
    scores: state.scores.map((score, seat) => score + deltas[seat]!),
    result: { type: 'win', from, tile, winners, deltas, ...context },
  }
}

function updatePlayer(
  state: GameState,
  seat: Seat,
  update: (player: PlayerState) => PlayerState,
): GameState {
  return { ...state, players: state.players.map((p, i) => (i === seat ? update(p) : p)) }
}

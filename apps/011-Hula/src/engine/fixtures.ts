/** 測試用的固定牌型。 */
import type { Action } from './actions'
import { applyAction, createGame, type NewGameOptions } from './game'
import { SEATS, type Seat } from './seats'
import type { GameState } from './state'
import type { Tile } from './tiles'
import { viewFor } from './view'
import { stackWall } from './wall'

export const hand = (codes: string) => codes.split(' ') as Tile[]

/** 單吊北風。 */
export const WAITS_N = hand('m1 m2 m3 p1 p2 p3 s1 s2 s3 E E E Z Z Z N')
/** 也是單吊北風，牌面與 WAITS_N 不衝突。 */
export const ALSO_WAITS_N = hand('m4 m5 m6 p4 p5 p6 s4 s5 s6 m7 m8 m9 p7 p8 p9 N')
/** 三副沒聽牌的散牌。 */
export const JUNK = [
  hand('m1 m4 m7 p1 p4 p7 s1 s4 s7 S S W W F P m9'),
  hand('m2 m5 m8 p2 p5 p8 s2 s5 s8 S S W W F P p9'),
  hand('m3 m6 m9 p3 p6 p9 s3 s6 s9 m2 m5 m8 p2 p5 F P'),
] as const

export interface TableSetup extends Pick<NewGameOptions, 'rules'> {
  hands: readonly (readonly Tile[])[]
  draws: readonly Tile[]
}

/** 座位 0 做莊的固定牌局。 */
export function fixedGame({ hands, draws, rules }: TableSetup): GameState {
  return createGame({ seed: 1, rules, setup: { dealer: 0, wall: stackWall({ dealer: 0, hands, draws }) } })
}

export function discard(game: GameState, tile: Tile): GameState {
  return applyAction(game, { type: 'discard', seat: viewFor(game, 0).turn, tile })
}

/** 依座位目前的合法動作執行一個；吃有多種組法時用 using 指定手上的兩張。 */
export function perform(game: GameState, seat: Seat, type: Action['type'], detail?: string): GameState {
  const action = viewFor(game, seat).legalActions.find(
    (a) => a.type === type && (!detail || ('using' in a ? a.using.join(' ') === detail : 'tile' in a && a.tile === detail)),
  )
  if (!action) throw new Error(`座位 ${seat} 現在不能 ${type} ${detail ?? ''}`)
  return applyAction(game, action)
}

export const respond = perform

/** 有回應窗口時，能動作的座位全部按過。 */
export function passAll(game: GameState): GameState {
  return SEATS.reduce<GameState>(
    (state, seat) =>
      viewFor(state, seat).legalActions.some((a) => a.type === 'pass') && viewFor(state, seat).turn !== seat
        ? perform(state, seat, 'pass')
        : state,
    game,
  )
}

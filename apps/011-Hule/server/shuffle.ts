/**
 * 洗牌一律用密碼學亂數。引擎的種子只有 32 位元，拿到自己的手牌就可能反推出整副牌，
 * 所以裁判不讓任何一局的牌序來自可被猜出的種子。
 */
import { randomInt } from 'node:crypto'
import { createGame, FULL_WALL, SEATS, type GameState, type RuleSettings, type Tile } from '../src/engine'

export const randomSeed = () => randomInt(2 ** 32)

function shuffled(tiles: readonly Tile[]): Tile[] {
  const result = [...tiles]
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[result[i], result[j]] = [result[j]!, result[i]!]
  }
  return result
}

export function newGame(rules: RuleSettings): GameState {
  return createGame({ seed: randomSeed(), rules, setup: { dealer: SEATS[randomInt(4)]!, wall: shuffled(FULL_WALL) } })
}

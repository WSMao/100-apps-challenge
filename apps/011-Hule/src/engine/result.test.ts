/** 台數結算要用的事實都記在牌局結果裡。 */
import { describe, expect, it } from 'vitest'
import { discard, fixedGame, hand, JUNK, passAll, perform, WAITS_N } from './fixtures'
import { createGame, stackWall, viewFor, type GameState } from './index'

const win = (game: GameState) => {
  const { result } = viewFor(game, 0)
  if (result?.type !== 'win') throw new Error('沒有胡牌')
  return result
}

describe('胡牌結果', () => {
  it('槓後補到胡的牌：標記槓後，胡牌者帶著副露', () => {
    // 單吊 N，手上另有三張東風。
    const game = createGame({
      seed: 1,
      setup: {
        dealer: 0,
        wall: stackWall({ dealer: 0, hands: [WAITS_N, ...JUNK.map(noEast)], draws: ['E'], replacements: ['N'] }),
      },
    })
    const result = win(perform(perform(game, 0, 'kong'), 0, 'hu'))

    expect(result).toMatchObject({ afterKong: true, called: true, lastTile: false })
    expect(result.winners[0]!.melds).toEqual([{ type: 'kong', kind: 'concealed', tiles: ['E', 'E', 'E', 'E'] }])
    expect(result.winners[0]!.hand).toHaveLength(14)
  })

  it('宣告聽牌時記下是自己第幾次打牌、之前有沒有人叫牌', () => {
    let state = fixedGame({ hands: [WAITS_N, ...JUNK], draws: ['m9', 'p7', 'p7', 'p7', 'N'] })
    state = passAll(perform(state, 0, 'declare-ready', 'm9'))
    for (const tile of hand('p7 p7 p7')) state = passAll(discard(state, tile))
    const result = win(perform(state, 0, 'hu'))

    expect(result.winners[0]).toMatchObject({ readyAt: { discards: 0, tableDiscards: 0, called: false }, discards: 1 })
    expect(result.totalDiscards).toBe(4)
  })

  it('摸最後一張胡牌時標記牌尾', () => {
    // 可摸的最後一張（第 64 張）輪到座位 3，把胡的牌排在那裡。
    const plain = stackWall({ dealer: 0, hands: [...JUNK, WAITS_N] })
    const drawable = 144 - 64 - 16
    const target = plain.lastIndexOf('N')
    const wall = plain.filter((_, i) => i !== target)
    wall.splice(64 + drawable - 1, 0, 'N')
    let state = createGame({ seed: 1, setup: { dealer: 0, wall } })
    for (let i = 0; i < 200 && !(viewFor(state, 0).wallRemaining === 16); i++) {
      const seat = viewFor(state, 0).turn
      const drawn = viewFor(state, seat).drawn!
      state = passAll(discard(state, drawn))
    }

    expect(win(perform(state, 3, 'hu')).lastTile).toBe(true)
  })
})

function noEast(tiles: readonly string[]) {
  return tiles.map((tile) => (tile === 'E' ? 'm2' : tile)) as never
}

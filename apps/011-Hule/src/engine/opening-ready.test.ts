/** 天聽是莊家第一張就聽；地聽是全桌打進八張內、沒人叫牌時聽牌（明星3缺1 台數頁）。 */
import { describe, expect, it } from 'vitest'
import { discard, fixedGame, hand, JUNK, passAll, perform, WAITS_N } from './fixtures'
import { viewFor, type GameState, type Seat } from './index'

const FILLERS = hand('p7 p7 p7 p8 p8 p8 s8 s8 s8')

/** 每家摸什麼打什麼；全桌第 nth 張由聽牌者打出並宣告，下家接著摸打北風。 */
function declareAt(nth: number): { game: GameState; seat: Seat } {
  const seat = ((nth - 1) % 4) as Seat
  const hands: (typeof WAITS_N)[] = [...JUNK]
  hands.splice(seat, 0, WAITS_N)
  const draws = FILLERS.slice(0, nth)
  let game = fixedGame({ hands, draws: [...draws, 'N'] })
  for (const tile of draws.slice(0, -1)) game = passAll(discard(game, tile))
  game = passAll(perform(game, seat, 'declare-ready', draws.at(-1)!))
  return { game: discard(game, 'N'), seat }
}

function readyItem(nth: number) {
  const { game, seat } = declareAt(nth)
  const result = viewFor(perform(game, seat, 'hu'), seat).result
  if (result?.type !== 'win') throw new Error('沒有胡牌')
  return result.winners[0]!.score.items.map((item) => item.name).filter((name) => name.includes('聽') && name !== '獨聽')
}

const offered = (nth: number) => {
  const { game, seat } = declareAt(nth)
  return viewFor(game, seat).legalActions.map((action) => action.type)
}

describe('地聽', () => {
  it('閒家在全桌前八張內聽牌就是地聽，不必是自己的第一張', () => {
    expect(readyItem(6)).toEqual(['地聽'])
    expect(readyItem(8)).toEqual(['地聽'])
  })

  it('莊家第一張以外、八張內聽牌也是地聽', () => {
    expect(readyItem(5)).toEqual(['地聽'])
  })

  it('第九張起只是一般宣告聽牌', () => {
    expect(readyItem(9)).toEqual(['宣告聽牌'])
    expect(offered(9)).toContain('pass')
  })

  it('八張內的地聽一樣不得過水', () => {
    expect(offered(6)).toEqual(['hu'])
  })
})

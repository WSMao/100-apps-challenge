/** 用同一套引擎在測試端推演牌局，決定玩家下一步，再透過真實介面點出來。 */
import { expect, type Page } from '@playwright/test'
import { chooseAction, type Level } from '../src/ai'
import { applyAction, createGame, forcedAction, SEATS, sortTiles, viewFor, type Action, type RuleSettings, type SeatView } from '../src/engine'
import { tileName } from '../src/labels/tileName'

const CALLS = { hu: '胡', kong: '槓', pung: '碰', chow: '吃', pass: '過' } as const

export type Pick = (view: SeatView) => Action | null

/** 依 pick 操作座位 0，直到 until 成立或這局結束。 */
export async function play(
  page: Page,
  seed: number,
  pick: Pick,
  until: (action: Action) => boolean = () => false,
  rules?: Partial<RuleSettings>,
  level: Level = 'normal',
) {
  const hand = page.getByRole('group', { name: '你的手牌' })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const clickTwice = async (name: string) => {
    const tile = hand.getByRole('button', { name, exact: true }).first()
    await tile.click()
    await expect(tile).toHaveAttribute('aria-pressed', 'true')
    await tile.click()
  }

  let game = createGame({ seed, rules })
  for (let i = 0; i < 300 && !viewFor(game, 0).result; i++) {
    let action: Action | null = null
    let forced = false
    for (const seat of SEATS) {
      const view = viewFor(game, seat)
      if (seat !== 0) action = chooseAction(view, level)
      else {
        const auto = forcedAction(view)
        forced = auto !== null
        action = auto ?? pick(view)
      }
      if (action) break
    }
    if (!action || action.type === 'next-hand') break
    // 同一種叫牌有多種組法時，畫面上要再挑一次。
    const several = viewFor(game, 0).legalActions.filter((a) => a.type === action.type).length > 1
    game = applyAction(game, action)
    if (action.seat !== 0 || forced) continue
    if (action.type in CALLS) {
      const call = CALLS[action.type as keyof typeof CALLS]
      await button(call).click()
      if (several && (action.type === 'chow' || action.type === 'kong')) {
        const tiles = action.type === 'chow' ? sortTiles([...action.using, action.tile]) : [action.tile]
        await button(`${call} ${tiles.map(tileName).join('')}`).click()
      }
    } else if (action.type === 'discard' || action.type === 'declare-ready') {
      if (action.type === 'declare-ready') await button('聽牌').click()
      await clickTwice(tileName(action.tile))
    }
    if (until(action)) break
  }
  return viewFor(game, 0)
}

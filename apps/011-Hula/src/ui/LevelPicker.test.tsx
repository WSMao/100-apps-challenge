// @vitest-environment jsdom
import { act, cleanup, render, renderHook, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { stackWall } from '../engine'
import { hand } from '../engine/fixtures'
import { PlayScreen } from '../screens/PlayScreen'
import { PracticeScreen } from '../screens/PracticeScreen'
import { useLocalSession } from '../session/useLocalSession'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  window.history.replaceState(null, '', '/')
  localStorage.clear()
})

const picker = () => screen.getByRole<HTMLSelectElement>('combobox', { name: '電腦難度' })

describe('電腦難度', () => {
  it('預設一般，可以換成新手或高手', async () => {
    render(<PlayScreen />)

    expect(picker().value).toBe('normal')
    expect(within(picker()).getAllByRole('option').map((o) => o.textContent)).toEqual(['新手', '一般', '高手'])
    await userEvent.selectOptions(picker(), '高手')
    expect(picker().value).toBe('hard')
  })

  it('網址 ?level= 指定起始難度，不認得的值當一般', () => {
    window.history.replaceState(null, '', '/?level=easy')
    render(<PlayScreen />)
    expect(picker().value).toBe('easy')

    cleanup()
    window.history.replaceState(null, '', '/?level=expert')
    render(<PlayScreen />)
    expect(picker().value).toBe('normal')
  })

  it('開局設定畫面選好，開打後沿用，下次打開與練習模式都記得', async () => {
    render(<PlayScreen />)
    await userEvent.selectOptions(picker(), '高手')
    await userEvent.click(screen.getByRole('button', { name: '開始對戰' }))
    expect(picker().value).toBe('hard')

    cleanup()
    render(<PracticeScreen />)
    expect(picker().value).toBe('hard')
  })

  it('電腦照選的難度打：新手看到能碰就碰', () => {
    vi.useFakeTimers()
    // 對家已聽牌、m5 是唯一的對子：一般電腦不碰，新手會碰。
    const hands = [
      'm4 m7 p4 p6 s4 s7 s9 E S W N Z F P m9 p5',
      'm1 m8 p2 p5 p8 s2 s5 s8 E S W N Z F P m3',
      'm1 m2 m3 p1 p2 p3 s1 s2 s3 p7 p8 p9 p4 p5 m5 m5',
      'm2 m8 p2 p5 p8 s2 s5 s8 E S W N Z F P m9',
    ].map(hand)
    const setup = { dealer: 0, wall: stackWall({ dealer: 0, hands, draws: ['m5'] }) } as const
    const { result } = renderHook(() => useLocalSession({ seed: 1, delayMs: 100, level: 'easy', setup }))

    act(() => result.current.act({ type: 'discard', seat: 0, tile: 'm5' }))
    act(() => void vi.advanceTimersByTime(100))

    expect(result.current.view.players[2]!.melds).toHaveLength(1)
  })
})

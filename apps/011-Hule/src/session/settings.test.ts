// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from './settings'

beforeEach(() => localStorage.clear())

it('沒存過就用預設：底 100、每台 20、4 圈、15 秒、一炮多響、見花見字', () => {
  expect(loadSettings()).toEqual({
    base: 100,
    perTai: 20,
    rounds: 4,
    thinkSeconds: 15,
    multiWin: true,
    flowerRule: 'all',
  })
})

it('存下的設定下次讀得回來', () => {
  const settings = { base: 30, perTai: 5, rounds: 1, thinkSeconds: 0, multiWin: false, flowerRule: 'own' as const }

  saveSettings(settings)

  expect(loadSettings()).toEqual(settings)
})

it.each(['{壞掉', 'null', '[1]'])('讀到 %s 就用預設', (stored) => {
  localStorage.setItem('hule.settings', stored)

  expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
})

it('不合理的欄位各自退回預設，其餘保留', () => {
  localStorage.setItem(
    'hule.settings',
    JSON.stringify({ base: -1, perTai: 'x', rounds: 9, thinkSeconds: 1.5, multiWin: 0, flowerRule: 'own' }),
  )

  expect(loadSettings()).toEqual({ ...DEFAULT_SETTINGS, flowerRule: 'own' })
})

it('瀏覽器不給用本機儲存時照樣能玩', () => {
  const blocked = {
    getItem: () => {
      throw new Error('blocked')
    },
    setItem: () => {
      throw new Error('blocked')
    },
  }

  expect(() => saveSettings(DEFAULT_SETTINGS, blocked)).not.toThrow()
  expect(loadSettings(blocked)).toEqual(DEFAULT_SETTINGS)
})

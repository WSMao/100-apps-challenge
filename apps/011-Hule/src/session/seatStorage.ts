/**
 * 接回座位用的憑證。分頁的 sessionStorage 供重新整理自動接回；
 * localStorage 留一份備份，分頁關掉後再用房號入座時帶上（伺服器只在該座位離線時才認）。
 */
export interface SavedSeat {
  code: string
  token: string
}

const KEY = 'hule.seat'

function read(store: () => Storage): SavedSeat | null {
  try {
    const value = JSON.parse(store().getItem(KEY) ?? 'null') as Partial<SavedSeat> | null
    return typeof value?.code === 'string' && typeof value.token === 'string'
      ? { code: value.code, token: value.token }
      : null
  } catch {
    return null
  }
}

/** 本分頁的座位。 */
export const loadSeat = () => read(() => sessionStorage)

/** 這個房號上次坐過的座位憑證。 */
export function backupToken(code: string): string | undefined {
  const saved = read(() => localStorage)
  return saved?.code === code ? saved.token : undefined
}

export function saveSeat(seat: SavedSeat): void {
  for (const store of [() => sessionStorage, () => localStorage]) {
    try {
      store().setItem(KEY, JSON.stringify(seat))
    } catch {
      // 存不了就只是沒辦法接回座位。
    }
  }
}

export function forgetSeat(): void {
  const mine = loadSeat()
  try {
    sessionStorage.removeItem(KEY)
    // 備份可能是另一個分頁的座位，只清自己的。
    if (mine && backupToken(mine.code) === mine.token) localStorage.removeItem(KEY)
  } catch {
    // 同上。
  }
}

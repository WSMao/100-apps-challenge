/** 靜音設定存在本機。 */
const KEY = 'hula.muted'

export function loadMuted(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export function saveMuted(muted: boolean): void {
  try {
    localStorage.setItem(KEY, muted ? '1' : '0')
  } catch {
    // 存不了就只在這次有效。
  }
}

/** 教學進度存在瀏覽器本機：已過關的關卡 id。儲存空間不能用時照常遊玩，只是不保留。 */
const KEY = 'hule.tutorial'

export function loadPassed(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

export function savePassed(passed: readonly string[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(passed))
  } catch {
    // 私密瀏覽或空間已滿。
  }
}

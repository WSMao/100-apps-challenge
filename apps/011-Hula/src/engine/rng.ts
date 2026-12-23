/** mulberry32：回傳 [0, 1) 的亂數與下一個狀態，狀態可存在牌局裡。 */
export function nextRandom(state: number): [value: number, next: number] {
  const next = (state + 0x6d2b79f5) | 0
  let t = Math.imul(next ^ (next >>> 15), 1 | next)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, next]
}

export function shuffle<T>(items: readonly T[], state: number): [shuffled: T[], next: number] {
  const result = [...items]
  let rng = state
  for (let i = result.length - 1; i > 0; i--) {
    const [value, next] = nextRandom(rng)
    rng = next
    const j = Math.floor(value * (i + 1))
    ;[result[i], result[j]] = [result[j]!, result[i]!]
  }
  return [result, rng]
}

/** 思考時間倒數。只用計時器，瀏覽器與裁判伺服器共用。 */
export interface CountdownHandlers {
  /** 開始時與每過一秒回報剩下的秒數。 */
  onTick?: (secondsLeft: number) => void
  onExpire: () => void
}

/** 回傳取消函式。seconds 為 0 代表不限時，什麼都不做。 */
export function startCountdown(seconds: number, { onTick, onExpire }: CountdownHandlers): () => void {
  if (seconds <= 0) return () => {}
  let left = seconds
  onTick?.(left)
  const timer = setInterval(() => {
    left -= 1
    if (left > 0) return onTick?.(left)
    clearInterval(timer)
    onExpire()
  }, 1000)
  return () => clearInterval(timer)
}

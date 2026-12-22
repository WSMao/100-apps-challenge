import { useEffect, useState } from 'react'
import { analyzeHand, type HandAnalysis } from '../analysis/analyze'
import type { SeatView } from '../engine'

/** view 的分析結果；還在算時是 null。沒有 Web Worker 的環境（測試）直接算。 */
export function useAnalysis(view: SeatView): HandAnalysis | null {
  const [done, setDone] = useState<{ view: SeatView; analysis: HandAnalysis } | null>(null)
  const background = typeof Worker !== 'undefined'

  useEffect(() => {
    if (!background) return
    // 局面一變就丟掉還沒算完的。
    const worker = new Worker(new URL('../analysis/worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<HandAnalysis>) => setDone({ view, analysis: data })
    worker.postMessage(view)
    return () => worker.terminate()
  }, [view, background])

  if (!background) return analyzeHand(view)
  return done?.view === view ? done.analysis : null
}

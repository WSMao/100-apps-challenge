/** 在背景算提示，手機上算牌時畫面不會卡住。 */
import type { SeatView } from '../engine'
import { analyzeHand, type HandAnalysis } from './analyze'

addEventListener('message', ({ data }: MessageEvent<SeatView>) => {
  const analysis: HandAnalysis = analyzeHand(data)
  postMessage(analysis)
})

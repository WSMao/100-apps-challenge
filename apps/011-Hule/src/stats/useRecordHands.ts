import { useEffect } from 'react'
import type { SeatView } from '../engine'
import { recordHand } from './stats'

export function useRecordHands(view: SeatView): void {
  useEffect(() => recordHand(view), [view])
}

import { useEffect, useRef, useState } from 'react'
import type { SeatView } from '../engine'
import { soundCue } from './cues'
import { loadMuted, saveMuted } from './mute'
import { playCue, unlockAudio } from './synth'

/** 牌局往前走時出聲；回傳靜音狀態與切換。 */
export function useTableSound(view: SeatView) {
  const [muted, setMuted] = useState(loadMuted)
  const previous = useRef(view)

  useEffect(() => {
    const cue = soundCue(previous.current, view)
    previous.current = view
    if (cue && !muted) playCue(cue)
  }, [view, muted])

  useEffect(() => {
    window.addEventListener('pointerup', unlockAudio)
    window.addEventListener('keydown', unlockAudio)
    return () => {
      window.removeEventListener('pointerup', unlockAudio)
      window.removeEventListener('keydown', unlockAudio)
    }
  }, [])

  const toggleMuted = () => {
    saveMuted(!muted)
    setMuted(!muted)
  }
  return { muted, toggleMuted }
}

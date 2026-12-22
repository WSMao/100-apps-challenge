import type { ComponentType } from 'react'
import { GuessScreen } from './GuessScreen'
import { PlayScreen } from './PlayScreen'

export interface ScreenEntry {
  /** 網址雜湊，例如 `#/play` */
  id: string
  title: string
  description: string
  component: ComponentType
}

/** 首頁選單；新功能在這裡加一筆即可。 */
export const SCREENS: ScreenEntry[] = [
  { id: 'play', title: '單機對戰', description: '跟三家電腦打一場', component: PlayScreen },
  { id: 'guess', title: '猜聽牌', description: '看牌猜聽哪幾張', component: GuessScreen },
]

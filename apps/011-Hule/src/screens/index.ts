import type { ComponentType } from 'react'
import { GuessScreen } from './GuessScreen'
import { OnlineScreen } from './OnlineScreen'
import { PlayScreen } from './PlayScreen'
import { PracticeScreen } from './PracticeScreen'
import { StatsScreen } from './StatsScreen'
import { TutorialScreen } from './TutorialScreen'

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
  { id: 'online', title: '朋友開桌', description: '用房號或連結邀朋友對戰', component: OnlineScreen },
  { id: 'practice', title: '練習模式', description: '不限時，隨時看提示', component: PracticeScreen },
  { id: 'guess', title: '猜聽牌', description: '看牌猜聽哪幾張', component: GuessScreen },
  { id: 'tutorial', title: '闖關教學', description: '邊玩邊學台灣麻將規則', component: TutorialScreen },
  { id: 'stats', title: '戰績', description: '局數、胡牌、放槍與最大台數', component: StatsScreen },
]

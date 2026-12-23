import { useSyncExternalStore } from 'react'
import { SCREENS } from './screens'
import { HomeMenu } from './ui/HomeMenu'

function subscribe(onChange: () => void) {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

export function App() {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash)
  // 帶 ?seed= 的網址直接重現牌局；有雜湊（含回首頁的 #/）就照雜湊走
  const seeded = new URLSearchParams(window.location.search).has('seed')
  const id = hash ? hash.replace(/^#\/?/, '') : seeded ? 'play' : ''
  const Screen = SCREENS.find((entry) => entry.id === id)?.component
  return Screen ? <Screen /> : <HomeMenu screens={SCREENS} />
}

import type { ScreenEntry } from '../screens'
import './menu.css'

export function HomeMenu({ screens }: { screens: ScreenEntry[] }) {
  return (
    <main className="home">
      <h1>Hula 胡啦</h1>
      <nav>
        {screens.map((entry) => (
          <a key={entry.id} href={`#/${entry.id}`}>
            <strong>{entry.title}</strong>
            <span>{entry.description}</span>
          </a>
        ))}
      </nav>
    </main>
  )
}

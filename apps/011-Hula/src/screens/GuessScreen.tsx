import { useMemo, useState } from 'react'
import { TILE_KINDS, type Tile } from '../engine'
import { generatePuzzle, LEVELS, type Level } from '../guess/puzzle'
import { TileFace } from '../ui/TileFace'
import { tileName } from '../labels/tileName'
import { WaitDiagram } from '../ui/WaitDiagram'
import '../ui/table.css'
import '../ui/guess.css'

/** 網址參數 ?seed= 重現題目。 */
function initialSeed() {
  const seed = Number(new URLSearchParams(window.location.search).get('seed') ?? NaN)
  return Number.isFinite(seed) ? seed : crypto.getRandomValues(new Uint32Array(1))[0]!
}

export function GuessScreen() {
  const [{ level, seed }, setQuestion] = useState(() => ({ level: 'easy' as Level, seed: initialSeed() }))
  const puzzle = useMemo(() => generatePuzzle(level, seed), [level, seed])
  const [marked, setMarked] = useState<ReadonlySet<Tile>>(new Set())
  const [gaveUp, setGaveUp] = useState(false)
  /** 答題中不提示對錯，只有整組完全一致才過關。 */
  const solved =
    !gaveUp && marked.size === puzzle.waits.length && puzzle.waits.every((tile) => marked.has(tile))
  const done = solved || gaveUp

  const ask = (nextLevel: Level, nextSeed: number) => {
    setQuestion({ level: nextLevel, seed: nextSeed })
    setMarked(new Set())
    setGaveUp(false)
  }

  const toggle = (tile: Tile) => {
    const next = new Set(marked)
    if (!next.delete(tile)) next.add(tile)
    setMarked(next)
  }

  return (
    <main className="guess">
      <header>
        <a href="#/">回首頁</a>
        <h1>猜聽牌</h1>
      </header>
      <div className="guess-levels" role="group" aria-label="難度">
        {LEVELS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            aria-pressed={entry.id === level}
            onClick={() => entry.id !== level && ask(entry.id, seed)}
          >
            <strong>{entry.name}</strong>
            <span>{entry.description}</span>
          </button>
        ))}
      </div>
      <ul className="guess-hand" aria-label="題目手牌">
        {puzzle.tiles.map((tile, i) => (
          <li key={i} className="tile" aria-label={tileName(tile)}>
            <TileFace tile={tile} />
          </li>
        ))}
      </ul>
      <p className="guess-status" role="status">
        {solved ? '答對了，過關！' : gaveUp ? '看看每張牌怎麼胡' : '點選你認為這手牌聽的每一張牌'}
      </p>
      <div className="guess-choices" role="group" aria-label="你認為聽哪些牌">
        {TILE_KINDS.map((tile) => (
          <button
            key={tile}
            type="button"
            className="tile"
            aria-label={tileName(tile)}
            aria-pressed={marked.has(tile)}
            disabled={done}
            onClick={() => toggle(tile)}
          >
            <TileFace tile={tile} />
          </button>
        ))}
      </div>
      <div className="guess-actions">
        {done ? (
          <button type="button" onClick={() => ask(level, puzzle.nextSeed)}>
            下一題
          </button>
        ) : (
          <button type="button" className="give-up" onClick={() => setGaveUp(true)}>
            放棄，看答案
          </button>
        )}
      </div>
      {gaveUp && (
        <section className="guess-answer">
          <h2>答案：聽 {puzzle.waits.map(tileName).join('、')}</h2>
          {puzzle.waits.map((wait) => (
            <WaitDiagram key={wait} tiles={puzzle.tiles} wait={wait} />
          ))}
        </section>
      )}
    </main>
  )
}

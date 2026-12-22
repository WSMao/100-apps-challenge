import { useState } from 'react'
import { LessonPlayer } from '../tutorial/LessonPlayer'
import { LESSONS } from '../tutorial/lessons'
import { loadPassed, savePassed } from '../tutorial/progress'
import '../ui/table.css'
import '../tutorial/tutorial.css'

export function TutorialScreen() {
  const [open, setOpen] = useState<number | null>(null)
  const [passed, setPassed] = useState(loadPassed)

  const pass = (id: string) => {
    if (passed.includes(id)) return
    const next = [...passed, id]
    savePassed(next)
    setPassed(next)
  }

  if (open !== null) {
    const lesson = LESSONS[open]!
    return (
      <main className="tutorial">
        <LessonPlayer
          key={open}
          lesson={lesson}
          number={open + 1}
          onPass={() => pass(lesson.id)}
          onExit={() => setOpen(null)}
          onNext={open + 1 < LESSONS.length ? () => setOpen(open + 1) : undefined}
        />
      </main>
    )
  }
  return (
    <main className="tutorial">
      <nav className="lesson-nav">
        <a href="#/">回首頁</a>
      </nav>
      <h1>闖關教學</h1>
      <p>依序學會台灣 16 張麻將。想先看哪一關都可以，過關紀錄會留在這台裝置。</p>
      <ol aria-label="關卡" className="lesson-list">
        {LESSONS.map((lesson, index) => (
          <li key={lesson.id}>
            <button type="button" onClick={() => setOpen(index)}>
              <strong>{lesson.title}</strong>
              <span>{lesson.summary}</span>
              {passed.includes(lesson.id) && <em>已過關</em>}
            </button>
          </li>
        ))}
      </ol>
    </main>
  )
}

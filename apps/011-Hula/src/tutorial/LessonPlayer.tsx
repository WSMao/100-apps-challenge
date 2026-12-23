import { useState } from 'react'
import { LeaveButton } from '../ui/LeaveButton'
import { ChoiceStepView } from './ChoiceStepView'
import type { Lesson } from './lessons'
import { TableStepView } from './TableStepView'

/** 一關裡的一步：作答錯了說明原因、可再試；答對看解說再往下。 */
function StepPlayer({ step, onNext, nextLabel }: { step: Lesson['steps'][number]; onNext: () => void; nextLabel: string }) {
  const [wrong, setWrong] = useState<string | null>(null)
  const [solved, setSolved] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const answer = (why: string | undefined) => (why ? setWrong(why) : setSolved(true))
  const locked = solved || wrong !== null
  const retry = () => {
    setWrong(null)
    setAttempt(attempt + 1)
  }

  return (
    <>
      <p className="prompt">{step.prompt}</p>
      {step.kind === 'choice' ? (
        <ChoiceStepView step={step} locked={locked} onAnswer={answer} />
      ) : (
        <TableStepView step={step} locked={locked} attempt={attempt} onAnswer={answer} />
      )}
      {wrong !== null && (
        <div className="feedback wrong">
          <p role="alert">{wrong}</p>
          <button type="button" onClick={retry}>
            再試一次
          </button>
        </div>
      )}
      {solved && (
        <div className="feedback right">
          <p role="status">答對了！{step.explain}</p>
          <button type="button" onClick={onNext}>
            {nextLabel}
          </button>
        </div>
      )}
    </>
  )
}

interface Props {
  lesson: Lesson
  number: number
  onPass: () => void
  /** 回關卡列表。 */
  onExit: () => void
  /** 去下一關；最後一關沒有。 */
  onNext?: () => void
}

export function LessonPlayer({ lesson, number, onPass, onExit, onNext }: Props) {
  const [index, setIndex] = useState(0)
  // 重玩時換掉 key，讓同一步的作答狀態歸零。
  const [round, setRound] = useState(0)
  const step = lesson.steps[index]
  const last = index === lesson.steps.length - 1

  const advance = () => {
    if (last) onPass()
    setIndex(index + 1)
  }
  const replay = () => {
    setIndex(0)
    setRound(round + 1)
  }

  return (
    <>
      <nav className="lesson-nav">
        <button type="button" onClick={onExit}>
          回關卡列表
        </button>
        <LeaveButton />
        {step && onNext && (
          <button type="button" onClick={onNext}>
            跳過這關
          </button>
        )}
      </nav>
      <h1>
        第 {number} 關 · {lesson.title}
      </h1>
      {step ? (
        <>
          <p className="progress">
            第 {index + 1} 步，共 {lesson.steps.length} 步
          </p>
          <StepPlayer key={`${round}-${index}`} step={step} nextLabel={last ? '完成本關' : '下一步'} onNext={advance} />
        </>
      ) : (
        <div className="feedback right">
          <h2>過關！</h2>
          <button type="button" onClick={replay}>
            重玩這關
          </button>
          {onNext && (
            <button type="button" onClick={onNext}>
              下一關
            </button>
          )}
        </div>
      )}
    </>
  )
}

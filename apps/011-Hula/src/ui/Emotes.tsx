import { useState } from 'react'
import { SEATS, type Seat } from '../engine'
import { EMOTES, type EmoteId } from '../session/emotes'
import { EmoteFace, isFace } from './EmoteFace'
import { positionOf } from '../labels/seatLabels'
import './emotes.css'

const IDS = Object.keys(EMOTES) as EmoteId[]

function Emote({ id }: { id: EmoteId }) {
  return isFace(id) ? <EmoteFace face={id} /> : <>{EMOTES[id]}</>
}

/** 快捷表情與短語：左下角的選單，加上各座位旁冒出的泡泡。 */
export function Emotes(props: { viewer: Seat; shown: Partial<Record<Seat, EmoteId>>; onSend: (id: EmoteId) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      {SEATS.map((seat) => {
        const id = props.shown[seat]
        const { label, area } = positionOf(seat, props.viewer)
        return (
          <div key={seat} className={`emote-bubble emote-${area}`} role="status" aria-label={`${label}的表情`}>
            {id && (
              <span>
                <Emote id={id} />
                {isFace(id) && <span className="sr-only">{EMOTES[id]}</span>}
              </span>
            )}
          </div>
        )
      })}
      <div className="emote-picker">
        {open && (
          <div className="emote-panel" role="group" aria-label="表情與短語">
            {IDS.map((id) => (
              <button
                key={id}
                type="button"
                aria-label={EMOTES[id]}
                onClick={() => {
                  props.onSend(id)
                  setOpen(false)
                }}
              >
                <Emote id={id} />
              </button>
            ))}
          </div>
        )}
        <button type="button" className="emote-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          表情
        </button>
      </div>
    </>
  )
}

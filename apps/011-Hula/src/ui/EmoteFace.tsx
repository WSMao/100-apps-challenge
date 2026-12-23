/** 原創的圓臉表情。 */
const FACES = {
  smile: { eyes: 'M10 13q2-3 4 0M18 13q2-3 4 0', mouth: 'M10 19q6 7 12 0z' },
  cry: { eyes: 'M10 13h4M18 13h4', mouth: 'M11 23q5-6 10 0' },
  shock: { eyes: 'M12 11v3M20 11v3', mouth: 'M16 18a3 3.5 0 1 0 .1 0z' },
  angry: { eyes: 'M9 10l6 3M23 10l-6 3M12 14v1M20 14v1', mouth: 'M11 22h10' },
} as const

export type Face = keyof typeof FACES

export const isFace = (id: string): id is Face => id in FACES

export function EmoteFace({ face }: { face: Face }) {
  return (
    <svg className="emote-face" viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="15" fill={face === 'angry' ? '#ff9b73' : '#ffd35a'} />
      <g fill="none" stroke="#23303a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d={FACES[face].eyes} />
        <path d={FACES[face].mouth} />
      </g>
      {face === 'cry' && <path d="M11 16q-3 5 0 6t0-6M21 16q3 5 0 6t0-6" fill="#5ab4ff" />}
    </svg>
  )
}

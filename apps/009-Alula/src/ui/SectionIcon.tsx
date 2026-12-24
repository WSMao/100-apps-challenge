import { memo } from 'react'
import { getSpec } from '../core/catalog'
import { sectionShape } from '../core/section'

/** 型材庫的截面圖：與 3D 幾何同一份資料畫出來 */
export const SectionIcon = memo(function SectionIcon({ spec, size = 44 }: { spec: string; size?: number }) {
  const s = getSpec(spec)
  const { outline, holes } = sectionShape(s)
  const path = `M${outline.map((p) => p.join(' ')).join('L')}Z` + holes.map(({ center: [x, y], radius: r }) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`).join('')
  const box = 94
  return (
    <svg width={size} height={size} viewBox={`${-box / 2} ${-box / 2} ${box} ${box}`} aria-hidden="true">
      <path d={path} fillRule="evenodd" className="section" />
    </svg>
  )
})

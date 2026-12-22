import { DEAD_WALL_SIZE, type Action, type HandResult } from '../engine'

export function ResultDialog({ result, act }: { result: HandResult; act: (action: Action) => void }) {
  // 胡牌結果之後依 result.type 分流。
  return (
    <div className="overlay">
      <div className="dialog" role="dialog" aria-label="流局">
        <h2>流局</h2>
        <p>牌牆剩 {DEAD_WALL_SIZE} 張仍無人胡牌。</p>
        <button type="button" autoFocus onClick={() => act({ type: 'next-hand' })}>
          下一局（{result.type === 'draw' ? '莊家連莊' : '繼續'}）
        </button>
      </div>
    </div>
  )
}

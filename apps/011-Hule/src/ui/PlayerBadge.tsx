import type { PublicPlayer } from '../engine'
import { WIND_NAMES } from '../labels/tileName'

export function PlayerBadge(props: { player: PublicPlayer; label: string; name?: string; dealer: boolean; active: boolean }) {
  return (
    <div className={`badge${props.active ? ' active' : ''}`}>
      <span className="wind">{WIND_NAMES[props.player.wind]}</span>
      <span>{props.label}</span>
      {props.name && <span className="nickname">{props.name}</span>}
      {props.dealer && <span className="dealer">莊</span>}
      {props.player.ready && <span className="ready">聽</span>}
      <span className="score" role="img" aria-label={`分數 ${props.player.score}`}>
        {props.player.score}
      </span>
    </div>
  )
}

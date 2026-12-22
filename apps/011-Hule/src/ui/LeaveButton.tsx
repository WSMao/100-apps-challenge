import { useState } from 'react'
import './toolbar.css'

const goHome = () => {
  window.location.hash = '#/'
}

/** 牌局中回首頁：先確認再離開。連線牌桌可用 onLeave 先退房。 */
export function LeaveButton({ onLeave }: { onLeave?: () => void }) {
  const [asking, setAsking] = useState(false)
  const leave = () => {
    onLeave?.()
    goHome()
  }
  return (
    <>
      <button type="button" className="leave" onClick={() => setAsking(true)}>
        回首頁
      </button>
      {asking && (
        <div className="leave-overlay">
          <div className="leave-dialog" role="alertdialog" aria-modal="true" aria-label="離開牌局？">
            <h2>離開牌局？</h2>
            <p>這一場的進度不會保留。</p>
            <button type="button" autoFocus onClick={() => setAsking(false)}>
              繼續打
            </button>
            <button type="button" className="confirm" onClick={leave}>
              離開
            </button>
          </div>
        </div>
      )}
    </>
  )
}

/** 只在手機直拿時由 CSS 顯示。 */
export function RotateHint() {
  return (
    <div className="rotate-hint" role="alert">
      <span aria-hidden="true">⟳</span>
      <p>請將手機轉為橫向</p>
    </div>
  )
}

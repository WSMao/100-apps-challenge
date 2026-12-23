/** Shown on macOS instead of a capture until screen recording is allowed. */
export function ScreenPermissionGuide({ onOpenSettings }: { onOpenSettings: () => void }) {
  return (
    <section role="alert">
      <h1>需要「螢幕錄製」權限</h1>
      <p>Pixels 需要這項權限才能截圖。</p>
      <ol>
        <li>打開「系統設定 &gt; 隱私權與安全性 &gt; 螢幕錄製」。</li>
        <li>允許 Pixels。</li>
        <li>結束後重新啟動 Pixels，授權才會生效。</li>
      </ol>
      <button type="button" onClick={onOpenSettings}>
        打開系統設定
      </button>
    </section>
  );
}

/** macOS only: how to stop the system's screenshot shortcuts from winning over ours. */
export function SystemShortcutGuide({ onOpenSettings }: { onOpenSettings: () => void }) {
  const rows = [
    ['儲存螢幕的畫面', 'Cmd+Shift+3'],
    ['拷貝螢幕的畫面', 'Ctrl+Cmd+Shift+3'],
    ['儲存所選區域', 'Cmd+Shift+4'],
    ['拷貝所選區域', 'Ctrl+Cmd+Shift+4'],
  ];

  return (
    <section className="guide">
      <h3>系統截圖快捷鍵佔用了這組按鍵</h3>
      <p>
        按下時只有 macOS 會收到。打開「系統設定 &gt; 鍵盤 &gt; 鍵盤快速鍵… &gt; 截圖」，取消勾選下列項目。
      </p>
      <figure>
        <ul>
          {rows.map(([item, keys]) => (
            <li key={keys}>
              <span aria-hidden="true">☐</span> {item} <kbd>{keys}</kbd>
            </li>
          ))}
        </ul>
        <figcaption>示意圖：四個項目左側的勾選框都要取消。</figcaption>
      </figure>
      <button type="button" onClick={onOpenSettings}>
        打開鍵盤快速鍵設定
      </button>
    </section>
  );
}

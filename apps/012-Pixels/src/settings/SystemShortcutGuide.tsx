import { useT } from '../i18n';

/** macOS only: how to stop the system's screenshot shortcuts from winning over ours. */
export function SystemShortcutGuide({ onOpenSettings }: { onOpenSettings: () => void }) {
  const t = useT();
  const rows = [
    ['systemShortcuts.screenFile', 'Cmd+Shift+3'],
    ['systemShortcuts.screenClipboard', 'Ctrl+Cmd+Shift+3'],
    ['systemShortcuts.areaFile', 'Cmd+Shift+4'],
    ['systemShortcuts.areaClipboard', 'Ctrl+Cmd+Shift+4'],
  ] as const;

  return (
    <section className="guide">
      <h3>{t('systemShortcuts.title')}</h3>
      <p>
        {t('systemShortcuts.how')}
      </p>
      <figure>
        <ul>
          {rows.map(([item, keys]) => (
            <li key={keys}>
              <span aria-hidden="true">☐</span> {t(item)} <kbd>{keys}</kbd>
            </li>
          ))}
        </ul>
        <figcaption>{t('systemShortcuts.caption')}</figcaption>
      </figure>
      <button type="button" onClick={onOpenSettings}>
        {t('systemShortcuts.open')}
      </button>
    </section>
  );
}

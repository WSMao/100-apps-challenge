import { useT } from '../i18n';

/** Shown on macOS instead of a capture until screen recording is allowed. */
export function ScreenPermissionGuide({ onOpenSettings }: { onOpenSettings: () => void }) {
  const t = useT();
  return (
    <section className="permission-guide" role="alert">
      <h1>{t('permission.title')}</h1>
      <p>{t('permission.why')}</p>
      <ol>
        <li>{t('permission.open')}</li>
        <li>{t('permission.allow')}</li>
        <li>{t('permission.restart')}</li>
      </ol>
      <button type="button" className="primary" onClick={onOpenSettings}>
        {t('permission.openSettings')}
      </button>
    </section>
  );
}

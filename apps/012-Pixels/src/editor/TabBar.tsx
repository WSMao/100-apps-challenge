import { isSaved } from '../annotation/document';
import { useT } from '../i18n';
import type { Tab } from './tabs';

interface Props {
  tabs: readonly Tab[];
  activeId: number | null;
  onSelect(id: number): void;
  onClose(id: number): void;
}

export function TabBar({ tabs, activeId, onSelect, onClose }: Props) {
  const t = useT();
  return (
    <div className="tabs" role="tablist" aria-label={t('tabs.list')}>
      {tabs.map(({ id, document }) => {
        const title = t('tabs.title', { number: id });
        return (
          <span key={id} className="tab" data-unsaved={!isSaved(document)}>
            <button role="tab" aria-selected={id === activeId} onClick={() => onSelect(id)}>
              {title}
            </button>
            <button aria-label={t('tabs.close', { title })} onClick={() => onClose(id)}>
              ×
            </button>
          </span>
        );
      })}
    </div>
  );
}

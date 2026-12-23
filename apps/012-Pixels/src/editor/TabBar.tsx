import { isSaved } from '../annotation/document';
import { useT } from '../i18n';
import { Icon } from '../ui/icons';
import type { Tab } from './tabs';

interface Props {
  tabs: readonly Tab[];
  activeId: number | null;
  onSelect(id: number): void;
  onClose(id: number): void;
  onNew(): void;
}

export function TabBar({ tabs, activeId, onSelect, onClose, onNew }: Props) {
  const t = useT();
  return (
    // The whole bar takes dropped files, the empty part too.
    <div className="tabs">
      <div role="tablist" aria-label={t('tabs.list')}>
        {tabs.map(({ id, document }) => {
          const title = t('tabs.title', { number: id });
          return (
            <span key={id} className="tab" data-unsaved={!!document && !isSaved(document)}>
              <button role="tab" aria-selected={id === activeId} onClick={() => onSelect(id)}>
                {title}
              </button>
              <button
                className="tab-close"
                aria-label={t('tabs.close', { title })}
                title={t('tabs.close', { title })}
                onClick={() => onClose(id)}
              >
                <Icon name="close" />
              </button>
            </span>
          );
        })}
      </div>
      <button
        type="button"
        className="icon-button"
        aria-label={t('tabs.new')}
        title={t('tabs.new')}
        onClick={onNew}
      >
        <Icon name="plus" />
      </button>
    </div>
  );
}

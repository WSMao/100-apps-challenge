import { isSaved } from '../annotation/document';
import type { Tab } from './tabs';

interface Props {
  tabs: readonly Tab[];
  activeId: number | null;
  onSelect(id: number): void;
  onClose(id: number): void;
}

export function TabBar({ tabs, activeId, onSelect, onClose }: Props) {
  return (
    <div className="tabs" role="tablist" aria-label="圖片分頁">
      {tabs.map(({ id, title, document }) => (
        <span key={id} className="tab" data-unsaved={!isSaved(document)}>
          <button role="tab" aria-selected={id === activeId} onClick={() => onSelect(id)}>
            {title}
          </button>
          <button aria-label={`關閉 ${title}`} onClick={() => onClose(id)}>
            ×
          </button>
        </span>
      ))}
    </div>
  );
}

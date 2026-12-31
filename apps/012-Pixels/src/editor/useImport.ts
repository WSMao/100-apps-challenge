/** Images pasted or dragged into the editor window from outside. */
import { useEffect } from 'react';

interface Handlers {
  onPaste(files: File[]): void;
  /** `target` is the element the files were let go on. */
  onDrop(files: File[], target: Element, at: { clientX: number; clientY: number }): void;
}

export function useImport({ onPaste, onDrop }: Handlers) {
  useEffect(() => {
    const holdsFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files');
    function paste(event: ClipboardEvent) {
      // A text field keeps its own paste.
      if ((event.target as Element).closest?.('input, textarea')) return;
      event.preventDefault();
      onPaste(Array.from(event.clipboardData?.files ?? []));
    }
    // Both are needed: otherwise the webview leaves the editor to show the file itself.
    function over(event: DragEvent) {
      if (holdsFiles(event)) event.preventDefault();
    }
    function drop(event: DragEvent) {
      if (!holdsFiles(event)) return;
      event.preventDefault();
      onDrop(Array.from(event.dataTransfer!.files), event.target as Element, event);
    }
    window.addEventListener('paste', paste);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('paste', paste);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  });
}

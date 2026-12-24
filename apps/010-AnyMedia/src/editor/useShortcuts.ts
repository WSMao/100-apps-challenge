import { useEffect, useEffectEvent } from 'react';
import type { Editor } from './useEditor.ts';

interface Options {
  /** Seconds in one picture of the video. */
  frame: number;
  /** Seconds that Shift with an arrow moves. */
  leap: number;
  help: boolean;
  onHelp(open: boolean): void;
}

/** What the thing with the focus needs itself. */
function isTaken(target: EventTarget | null, key: string): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) {
    if (target.type === 'range') return key.startsWith('arrow');
    if (target.type === 'checkbox' || target.type === 'radio') return key === ' ' || key.startsWith('arrow');
    return true;
  }
  if (target.matches('select, textarea')) return true;
  return key === ' ' && target.matches('button, a');
}

/** The timeline's keys, wherever on the page the focus is, except while typing. */
export function useShortcuts(editor: Editor, { frame, leap, help, onHelp }: Options) {
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    // By its place on the keyboard when a Chinese input method would have taken the letter.
    const letter = /^[a-z]$/i.test(event.key) ? event.key : /^Key([A-Z])$/.exec(event.code)?.[1];
    const key = (letter ?? event.key).toLowerCase();
    if (event.isComposing || isTaken(event.target, key)) return;
    const isHelp = key === '?' || key === '？';
    if (isHelp || (help && key === 'escape')) {
      event.preventDefault();
      editor.stop();
      return onHelp(!help);
    }
    if (help || event.ctrlKey) return;
    const step = event.shiftKey ? leap : frame;
    const acts: Record<string, (() => void) | undefined> = event.altKey
      ? { arrowleft: () => editor.swap(-1), arrowright: () => editor.swap(1) }
      : event.metaKey
        ? {
            b: () => editor.cut('split'),
            z: event.shiftKey ? editor.redo : editor.undo,
            y: editor.redo,
            '=': () => editor.zoomTo(editor.zoom * 2),
            '+': () => editor.zoomTo(editor.zoom * 2),
            '-': () => editor.zoomTo(editor.zoom / 2),
          }
        : {
            q: () => editor.cut('left'),
            w: () => editor.cut('right'),
            backspace: () => editor.cut('drop'),
            delete: () => editor.cut('drop'),
            s: editor.toggleSkim,
            j: () => editor.shuttle(-1),
            k: editor.stop,
            l: () => editor.shuttle(1),
            ' ': editor.toggle,
            arrowup: () => editor.jump(-1),
            arrowdown: () => editor.jump(1),
            arrowleft: () => editor.step(-step),
            arrowright: () => editor.step(step),
          };
    const act = acts[key];
    if (!act) return;
    event.preventDefault();
    act();
  });
  useEffect(() => {
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
}

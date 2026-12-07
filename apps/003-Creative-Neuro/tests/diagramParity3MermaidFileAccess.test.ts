/**
 * #94 (g): Mermaid Save writes back to the imported file via the File System Access API when the
 * browser has it; otherwise callers fall back to <input type=file> + download. The browser API is the
 * external boundary, so a fake host stands in for it.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  forgetMermaidFileHandle,
  hasMermaidFileHandle,
  openMermaidFileWithHandle,
  saveMermaidAsWithHandle,
  saveMermaidToLinkedFile,
  type MermaidFileHost,
} from '../src/components/diagram/mermaidFileAccess.ts';

class FakeFile {
  written: string[] = [];
  permission: 'granted' | 'denied' | 'prompt' = 'granted';
  constructor(public name: string, public content: string) {}
  handle = {
    kind: 'file',
    name: this.name,
    getFile: async () => ({ name: this.name, text: async () => this.content }),
    queryPermission: async () => this.permission,
    requestPermission: async () => this.permission,
    createWritable: async () => {
      let buf = '';
      return {
        write: async (d: string) => {
          buf += d;
        },
        close: async () => {
          this.content = buf;
          this.written.push(buf);
        },
      };
    },
  };
}

const hostFor = (f: FakeFile): MermaidFileHost => ({
  showOpenFilePicker: async () => [f.handle as any],
  showSaveFilePicker: async () => f.handle as any,
});

beforeEach(() => {
  forgetMermaidFileHandle('d1');
  forgetMermaidFileHandle('d2');
});

describe('Mermaid Save writes back to the imported file (#94 g)', () => {
  it('Open via the picker returns the text and links the file to that Diagram', async () => {
    const f = new FakeFile('arch.mmd', 'flowchart TB\n A-->B');
    const r = await openMermaidFileWithHandle('d1', hostFor(f));
    expect(r).toEqual({ status: 'opened', name: 'arch.mmd', text: 'flowchart TB\n A-->B' });
    expect(hasMermaidFileHandle('d1')).toBe(true);
    expect(hasMermaidFileHandle('d2')).toBe(false);
  });

  it('Save after Open overwrites the same file instead of downloading a copy', async () => {
    const f = new FakeFile('arch.mmd', 'old');
    await openMermaidFileWithHandle('d1', hostFor(f));
    const r = await saveMermaidToLinkedFile('d1', 'flowchart TB\n A-->C');
    expect(r).toEqual({ status: 'saved', name: 'arch.mmd' });
    expect(f.content).toBe('flowchart TB\n A-->C');
    expect(f.written).toHaveLength(1);
  });

  it('Save with no linked file reports there is nothing to write back to (caller falls back to Save As / download)', async () => {
    expect(await saveMermaidToLinkedFile('d1', 'x')).toEqual({ status: 'no-handle' });
  });

  it('Save is refused cleanly when the user denies write permission, and nothing is written', async () => {
    const f = new FakeFile('arch.mmd', 'old');
    await openMermaidFileWithHandle('d1', hostFor(f));
    f.permission = 'denied';
    expect(await saveMermaidToLinkedFile('d1', 'new')).toEqual({ status: 'denied' });
    expect(f.content).toBe('old');
  });

  it('Save As picks a new file, writes to it and links later Saves to it', async () => {
    const target = new FakeFile('picked.mmd', '');
    const r = await saveMermaidAsWithHandle('d2', 'diagram.mmd', 'flowchart LR\n X-->Y', hostFor(target));
    expect(r).toEqual({ status: 'saved', name: 'picked.mmd' });
    expect(target.content).toBe('flowchart LR\n X-->Y');
    await saveMermaidToLinkedFile('d2', 'flowchart LR\n X-->Z');
    expect(target.content).toBe('flowchart LR\n X-->Z');
  });

  it('cancelling a picker (AbortError) is reported as cancelled, not as an error', async () => {
    const abort = Object.assign(new Error('cancel'), { name: 'AbortError' });
    const host: MermaidFileHost = {
      showOpenFilePicker: async () => {
        throw abort;
      },
      showSaveFilePicker: async () => {
        throw abort;
      },
    };
    expect(await openMermaidFileWithHandle('d1', host)).toEqual({ status: 'cancelled' });
    expect(await saveMermaidAsWithHandle('d1', 'a.mmd', 'x', host)).toEqual({ status: 'cancelled' });
    expect(hasMermaidFileHandle('d1')).toBe(false);
  });

  it('browsers without the File System Access API report unsupported so the UI falls back', async () => {
    expect(await openMermaidFileWithHandle('d1', {})).toEqual({ status: 'unsupported' });
    expect(await saveMermaidAsWithHandle('d1', 'a.mmd', 'x', {})).toEqual({ status: 'unsupported' });
  });
});

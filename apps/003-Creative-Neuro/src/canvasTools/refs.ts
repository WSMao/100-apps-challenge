/**
 * Canvas Tools - temporary references within one batch
 * Path: src/canvasTools/refs.ts
 *
 * A call that creates an object may name it with `ref`; later calls in the same batch may write
 * that ref wherever an object ID is expected, and it is replaced with the real ID before the call
 * runs. Object-ID arguments are recognized by name: `id`, `…Id` (a string) or `…Ids` (an array of
 * strings), at any depth. Every tool that takes IDs follows that naming, and every tool that
 * creates one object declares `ref: refArgument` and returns `{ id }`.
 */
import type { ToolSchema } from './schema.ts';
import { CanvasToolError } from './types.ts';

export const refArgument: ToolSchema = {
  type: 'string',
  description:
    'Optional temporary name for the new object. Later calls in the same batch can use it in place of the object id.',
};

const isIdKey = (key: string) => key === 'id' || key.endsWith('Id');
const isIdListKey = (key: string) => key === 'ids' || key.endsWith('Ids');

export class BatchRefs {
  private readonly ids = new Map<string, string>();

  /** Checks a call's own `ref` before it runs, so a duplicate is rejected without side effects. */
  checkNew(args: Record<string, unknown>): void {
    const { ref } = args;
    if (typeof ref === 'string' && this.ids.has(ref)) {
      throw new CanvasToolError(`ref "${ref}" is already used in this batch`);
    }
  }

  /** Records the ref of a call that created an object. */
  record(args: Record<string, unknown>, result: Record<string, unknown>): void {
    if (typeof args.ref === 'string' && typeof result.id === 'string') {
      this.ids.set(args.ref, result.id);
    }
  }

  /** Returns `value` with every ref in an object-ID argument replaced by the real ID. */
  resolve(value: unknown): unknown {
    if (Array.isArray(value)) return value.map((item) => this.resolve(item));
    if (typeof value !== 'object' || value === null) return value;
    const resolved: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      if (isIdKey(key) && typeof child === 'string') {
        resolved[key] = this.idFor(child);
      } else if (isIdListKey(key) && Array.isArray(child)) {
        resolved[key] = child.map((item) => (typeof item === 'string' ? this.idFor(item) : item));
      } else {
        resolved[key] = this.resolve(child);
      }
    }
    return resolved;
  }

  private idFor(idOrRef: string): string {
    return this.ids.get(idOrRef) ?? idOrRef;
  }
}

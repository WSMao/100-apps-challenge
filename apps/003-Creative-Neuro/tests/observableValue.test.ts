/**
 * #177 — One small observable value replaces the hand-written listener sets of the tab controller,
 * the file controller, the storage health and the leave-draft question.
 */
import { describe, it, expect } from 'vitest';
import { observableValue } from '../src/utils/observableValue.ts';

describe('#177 observableValue', () => {
  it('holds a value and tells subscribers when it changes', () => {
    const value = observableValue<number | null>(null);
    const seen: Array<number | null> = [];
    const unsubscribe = value.subscribe(() => seen.push(value.get()));

    value.set(1);
    value.set(2);
    unsubscribe();
    value.set(3);

    expect(value.get()).toBe(3);
    expect(seen).toEqual([1, 2]);
  });

  it('does not notify when set to the same value', () => {
    const value = observableValue('a');
    let calls = 0;
    value.subscribe(() => (calls += 1));
    value.set('a');
    expect(calls).toBe(0);
  });
});

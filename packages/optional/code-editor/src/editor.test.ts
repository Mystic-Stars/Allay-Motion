// T-ANIM-98（编辑器部分）：从外面换文本只动中间不同的那一段，光标、滚动和折叠因此留在原处。真实的打字和组字在 tests/e2e/anim-code.spec.ts。
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { minimalChange } from './editor';

const apply = (a: string, b: string) => {
  const c = minimalChange(a, b);
  return a.slice(0, c.from) + c.insert + a.slice(c.to);
};

describe('T-ANIM-98 外面换来的文本', () => {
  it('换完等于目标，重复的字符也不会算重', () => {
    for (const [a, b] of [['', 'x'], ['x', ''], ['aaa', 'aa'], ['aa', 'aaa'], ['abab', 'ab'], ['{"t": 1}', '{"t": 1.5}'], ['方块一', '方块二'], ['same', 'same']] as const) expect(apply(a, b)).toBe(b);
  });

  it('只换不同的那一段；光标在它后面时跟着原来的字走', () => {
    const a = '{ "x": 10, "y": 20 }';
    const b = '{ "x": 1234, "y": 20 }';
    expect(minimalChange(a, b)).toEqual({ from: 8, to: 9, insert: '234' });
    const state = EditorState.create({ doc: a, selection: { anchor: a.indexOf('20') } });
    const next = state.update({ changes: minimalChange(a, b) }).state;
    expect(next.doc.toString()).toBe(b);
    expect(next.selection.main.head).toBe(b.indexOf('20'));
  });
});

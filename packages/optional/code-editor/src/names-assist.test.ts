// 按名字表补全和悬停（动画脚本的“脚本”页用，docs/animation-editor.md 15.7，T-ANIM-184）。
import { CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { javascript } from '@codemirror/lang-javascript';
import { EditorState } from '@codemirror/state';
import type { CodeViewName, CodeViewNames } from '@allay/host-api';
import { describe, expect, it } from 'vitest';
import { findName, namesCompletion } from './names-assist';

const name = (n: string, members?: CodeViewName[]): CodeViewName => ({ name: n, kind: 'value', signature: n, doc: '', ...(members && { members }) });
const names: CodeViewNames = {
  globals: [name('layer'), name('camera', [name('fov')])],
  members: [name('x'), name('camera', [name('fov')])],
  strings: { after: ['layer'], list: () => [{ value: 'box', detail: 'Box' }] },
};
const complete = (text: string) => {
  const state = EditorState.create({ doc: text, extensions: [javascript()] });
  const r = namesCompletion(names)(new CompletionContext(state, text.length, false)) as CompletionResult | null;
  return r?.options.map((o) => o.label) ?? null;
};

describe('T-ANIM-184 按名字表补全', () => {
  it('按写到的地方给出不同的名字', () => {
    expect(complete('la')).toContain('layer');
    expect(complete("layer('")).toEqual(['box']);
    expect(complete("layer('box').")).toEqual(['x', 'camera']);
    expect(complete('const c = 1;\nc.')).toEqual(['x', 'camera']);
    expect(complete('camera.')).toEqual(['fov']);
    expect(complete('c.camera.')).toEqual(['fov']);
    expect(complete('const speed = 1;\nsp')).toContain('speed');
  });

  it('注释、文字和小数里不打扰', () => {
    expect(complete('// la')).toBeNull();
    expect(complete("const s = 'la")).toBeNull();
    expect(complete('1.')).toBeNull();
    expect(complete('')).toBeNull();
  });

  it('悬停：全局名字、成员、变量的成员都找得到，不认识的没有', () => {
    expect(findName(names, ['camera', 'fov'])?.name).toBe('fov');
    expect(findName(names, ['c', 'x'])?.name).toBe('x');
    expect(findName(names, ['nope'])).toBeNull();
    expect(findName(names, ['camera', 'nope'])).toBeNull();
  });
});

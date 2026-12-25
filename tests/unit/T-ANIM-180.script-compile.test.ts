// 动画脚本的编译（docs/animation-editor.md 第 15 节）：只分析、改写文本，不执行。
import { describe, expect, it } from 'vitest';
import { compileScript, MAX_SCRIPT_CHARS, type CompiledScript } from '../../apps/desktop/src/shared/animation/script';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { analyzeTemplateCode } from '../../apps/desktop/src/shared/template-code';

const ok = (code: string): CompiledScript => {
  const r = compileScript(code);
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r;
};
const issue = (code: string) => {
  const r = compileScript(code);
  expect(r.ok, code).toBe(false);
  return r.ok ? { message: '' } : r.issues[0]!;
};

describe('T-ANIM-180 脚本的编译', () => {
  it('插入计数后，模块里的每个位置都能换算回原文', () => {
    const code = 'const a = 1;\r\nfunction f(n) { return n * a; }\nonFrame((t) => {\n  for (let i = 0; i < 3; i++) if (i) f(i);\n  while (false) { log("x"); }\n  const g = (x) => x + marker;\n  const marker = 2;\n});\n';
    const r = ok(code);
    const lines = r.module.split(/\r\n|\n/);
    const original = code.split(/\r\n|\n/);
    for (const word of ['return n * a', 'f(i);', 'log("x")', 'x + marker', 'const marker']) {
      const row = lines.findIndex((l) => l.includes(word));
      const want = original.findIndex((l) => l.includes(word));
      expect(r.locate(row + 1, lines[row]!.indexOf(word) + 1), word).toEqual({ line: want + 1, column: original[want]!.indexOf(word) + 1 });
    }
  });

  it('不该用的名字和写法报错，带行列', () => {
    for (const [code, text, line, column] of [
      ['\n  Math.random();', 'random(key)', 2, 3],
      ['const a = Date.now();', 'real clock', 1, 11],
      ['onFrame(() => { fetch("x"); });', 'not available', 1, 17],
      ['const x = nope + 1;', 'not defined', 1, 11],
      ['import a from "a";', 'import', 1, 1],
      ['const m = import("a");', 'import', 1, 11],
      ['let last = 0;\nonFrame((t) => {\n  last = t;\n});', 'remember earlier frames', 3, 3],
      ['let n = 0;\nonFrame(() => { n++; });', 'remember earlier frames', 2, 17],
      ['let n = 0;\nonFrame(() => { [n] = [1]; });', 'remember earlier frames', 2, 18],
      ['const f = [].constructor;', 'constructor', 1, 14],
      ['const f = async () => 1;', 'wait', 1, 11],
      ['Math = 1;', 'cannot be changed', 1, 1],
      ['onFrame(() => { param("a", 1); });', 'top of the script', 1, 17],
      ['param("a", 1); param("a", 2);', 'twice', 1, 16],
      ['param("a", 1 + 1);', 'plain number', 1, 12],
      ['param("a", 5, { max: 3 });', 'within min and max', 1, 15],
    ] as const) {
      const e = issue(code);
      expect(e.message, code).toContain(text);
      expect([e.line, e.column], code).toEqual([line, column]);
    }
    expect(issue('const a = ;')).toMatchObject({ line: 1, column: 11 });
    expect(issue('x'.repeat(MAX_SCRIPT_CHARS + 1)).message).toContain('longer');
  });

  it('局部变量、同名遮盖、标签、解构、类都认得', () => {
    ok(`
      const name = 'a', { b, ...rest } = { b: 1 }, [c = 2] = [];
      class P { x = 1; static y = 2; get z() { return this.x; } }
      function walk(n) { if (n > 0) walk(n - 1); return arguments.length; }
      onFrame((t) => {
        let i = 0;
        outer: for (const k in rest) { for (const q of [1]) { i += q; continue outer; } }
        do i++; while (i < 3);
        try { walk(i); } catch { i = 0; } finally { i = 1; }
        switch (i) { case 1: { const z = name; log(z, b, c, new P().z); break; } default: log(t); }
      });`);
  });

  it('param() 的声明不用跑就读得到', () => {
    expect(ok(`param('speed', 1.5, { min: 0, max: 3, step: 0.1, label: '速度' }); param('on', true); param('mode', 'a', { options: ['a', 'b'] }); param('low', -2);`).params).toEqual([
      { key: 'speed', default: 1.5, min: 0, max: 3, step: 0.1, label: '速度' },
      { key: 'on', default: true },
      { key: 'mode', default: 'a', options: ['a', 'b'] },
      { key: 'low', default: -2 },
    ]);
  });

  it('改写出来的模块过得了模板代码的检查', async () => {
    await expect(analyzeTemplateCode(ok('onFrame((t) => { for (const l of layers()) l.x = t; });').module)).resolves.toBeDefined();
  });

  it('文档里的脚本：没写完的也收，字段不对的不收', () => {
    const base = newAnimationDoc('A', 'B');
    expect(AnimationDocSchema.safeParse(base).success && 'script' in AnimationDocSchema.parse(base)).toBe(false);
    expect(AnimationDocSchema.safeParse({ ...base, script: { code: 'const a = ', values: { speed: 2, on: false } } }).success).toBe(true);
    for (const script of [{}, { code: 1 }, { code: '', extra: 1 }, { code: '', values: { 'a b': 1 } }, { code: '', values: { a: Infinity } }, { code: 'x'.repeat(MAX_SCRIPT_CHARS + 1) }]) {
      expect(AnimationDocSchema.safeParse({ ...base, script }).success, JSON.stringify(script).slice(0, 60)).toBe(false);
    }
  });
});

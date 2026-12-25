// 动画脚本的信任和出错时的退路（docs/animation-editor.md 15.5、15.6）。
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TemplateError } from '../../packages/engine/src/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TrustedScripts } from '../../apps/desktop/src/main/trusted-scripts';
import { DOC_PARAM, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { compileScript } from '../../apps/desktop/src/shared/animation/script';
import { addTrusted, ScriptProblem, scriptForRender, useScriptTrust } from '../../apps/desktop/src/renderer/engine-host/anim-script';
import { PreviewScript, type ScriptPick } from '../../apps/desktop/src/renderer/features/preview/previewScript';
import type { TemplateSource } from '../../apps/desktop/src/renderer/templates/catalog';
import type { Logger } from '../../apps/desktop/src/main/logger';

const log = { info: () => undefined, warn: () => undefined, error: () => undefined } as unknown as Logger;

describe('T-ANIM-183 认过的脚本', () => {
  let dir = '';
  beforeEach(async () => void (dir = await mkdtemp(join(tmpdir(), 'allay-scripts-'))));
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('写的只认这次运行，存盘才记下；同意过的马上记下；内容变了重新问', async () => {
    const a = new TrustedScripts(dir, log);
    expect(await a.has('mine')).toBe(false);
    await a.trust('mine', false);
    await a.trust('saved', false);
    await a.trust('allowed', true);
    await a.keep('saved');
    await a.keep('never seen');
    expect(await a.has('mine')).toBe(true);
    const b = new TrustedScripts(dir, log);
    expect(await Promise.all(['mine', 'saved', 'allowed', 'allowed ', 'never seen'].map((c) => b.has(c)))).toEqual([false, true, true, false, false]);
    expect(await readFile(join(dir, 'trusted-scripts.json'), 'utf8')).not.toContain('allowed');
  });

  it('文件坏了当成都没同意过', async () => {
    await writeFile(join(dir, 'trusted-scripts.json'), '{ "hashes": ');
    const a = new TrustedScripts(dir, log);
    expect(await a.has('x')).toBe(false);
    await a.trust('x', true);
    expect(await new TrustedScripts(dir, log).has('x')).toBe(true);
  });
});

describe('T-ANIM-183 预览跑哪一份脚本', () => {
  beforeEach(() => useScriptTrust.setState({ trusted: new Set() }));
  const source = (code: string, name = 'A') => {
    const doc = { ...newAnimationDoc(name, 'B'), script: { code } };
    return { animation: { doc, text: '', issues: [] } } as unknown as TemplateSource;
  };
  const params = (s: TemplateSource) => ({ [DOC_PARAM]: JSON.stringify(s.animation!.doc) });
  const setup = () => {
    let issue: unknown = null;
    const script = new PreviewScript((s) => void ('issue' in s && (issue = s.issue)));
    return { script, issue: () => issue, pick: (s: TemplateSource) => script.pick(s, params(s)) };
  };
  const good = 'onFrame((t) => { layer("a").x = t; });';
  const failure = (line: number) => new TemplateError('x', { kind: 'setup', severity: 'error', code: 'script-failed', message: 'boom', line, column: 1 });
  const codeIn = (p: ScriptPick) => (JSON.parse(String(p.params[DOC_PARAM])) as { script: { code: string } }).script.code;

  it('没同意不跑，也不导出；同意后跑', () => {
    const { pick, issue } = setup();
    expect(pick(source(good))).toMatchObject({ module: null, code: null });
    expect(issue()).toBeNull();
    expect(() => scriptForRender(source(good))).toThrow(ScriptProblem);
    addTrusted(good);
    expect(pick(source(good)).code).toBe(good);
    expect(scriptForRender(source(good)).script).toContain('export default');
    expect(scriptForRender(source('  \n'))).toEqual({});
  });

  it('改到一半编译不过：接着用上一份，说出哪一行；还没有过能跑的就不跑', () => {
    const { script, pick, issue } = setup();
    const bad = `${good}\nconst a = ;`;
    [good, bad].forEach(addTrusted);
    expect(pick(source(bad)).module).toBeNull();
    script.worked(pick(source(good)), null);
    const p = pick(source(bad));
    expect([p.code, codeIn(p)]).toEqual([good, good]);
    expect(issue()).toMatchObject({ line: 2 });
    expect(() => scriptForRender(source(bad))).toThrow('line 2');
    pick(source(good));
    expect(issue()).toBeNull();
  });

  it('跑起来出错、卡死：退回上一份；文档变了再试', () => {
    const { script, pick, issue } = setup();
    const next = `const z = 1;\n${good}`;
    [good, next].forEach(addTrusted);
    script.worked(pick(source(good)), null);
    const p = pick(source(next));
    expect(p.code).toBe(next);
    const compiled = compileScript(next);
    if (!compiled.ok) throw new Error('unreachable');
    const row = compiled.module.split('\n').findIndex((l) => l.includes('const z')) + 1;
    expect(script.loadFailed(p, failure(row))).toBe(true);
    expect(pick(source(next)).code).toBe(good);
    expect(issue()).toMatchObject({ message: 'boom', line: 1 });
    expect(pick(source(next, 'renamed')).code).toBe(next);
    expect(script.hung(pick(source(next)), 'stuck')).toBe(true);
    expect(pick(source(next)).code).toBe(good);
    expect(script.loadFailed(pick(source(good)), new Error('an asset is missing'))).toBe(false);
  });
});

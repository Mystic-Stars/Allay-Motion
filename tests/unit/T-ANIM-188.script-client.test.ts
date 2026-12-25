// 外部客户端读写动画脚本（docs/animation-editor.md 15.11）。试跑用替身：真的引擎由 T-ANIM-189 覆盖。
import { randomUUID } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { dispatch, registerCommand } from '../../apps/desktop/src/renderer/app/registry';
import { localAnimationCommand } from '../../apps/desktop/src/renderer/app/localAnimation';
import { addTrusted, useScriptTrust } from '../../apps/desktop/src/renderer/engine-host/anim-script';
import { bakeCurrentScript } from '../../apps/desktop/src/renderer/features/animation/bakeCurrent';
import { tryScript } from '../../apps/desktop/src/renderer/features/animation/scriptTrial';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { ANIMATION_COMMANDS } from '../../apps/desktop/src/renderer/features/animation/workspace';
import { clearHistory, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { AnimationDocSchema, newAnimationDoc, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { compileScript } from '../../apps/desktop/src/shared/animation/script';
import { scriptGuide } from '../../apps/desktop/src/shared/animation/script-guide';
import type { LocalAnimationRequest } from '../../apps/desktop/src/shared/local-animation';

vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: vi.fn(), requestRender: vi.fn(), viewChanged: vi.fn(), get loadedProjectRevision() { return useProjectStore.getState().revision; } } }));
vi.mock('../../apps/desktop/src/renderer/features/animation/scriptTrial', () => ({ tryScript: vi.fn() }));
vi.mock('../../apps/desktop/src/renderer/features/animation/bakeCurrent', () => ({ bakeCurrentScript: vi.fn() }));

const CODE = `const speed = param('speed', 1, { min: 0, max: 5 });\nconst side = param('side', 'left', { options: ['left', 'right'] });\nonFrame((t) => { layer('box').x = t * speed; });`;
const connection = randomUUID();
const invoke = (action: LocalAnimationRequest['action']) => dispatch('local.animation', { connection, action }, { source: 'main' });
const project = useProjectStore.getState;
const doc = () => project().template!.animation!.doc;
const set = (args: object) => invoke({ name: 'set_script', args: { revision: project().revision, ...args } });
const open = async (patch: Partial<AnimationDoc> = {}) => {
  const layers = [{ id: 'box', name: 'box', type: 'rect', width: 60, height: 60, color: '#33aaff', props: {} }];
  project().reset({ template: sourceFromDoc(draftRef(), AnimationDocSchema.parse({ ...newAnimationDoc('S', undefined, { blank: true }), layers, ...patch })), name: null, handle: null });
  const { target } = (await invoke('describe')) as { target: string };
  expect(await invoke({ grant: target })).toEqual({ ok: true });
};

beforeAll(async () => {
  await initI18n('zh-CN');
  vi.stubGlobal('window', { allay: { animations: { trustScript: async () => undefined, scriptTrusted: async () => false } } });
  for (const command of [...ANIMATION_COMMANDS, localAnimationCommand]) registerCommand(command);
});
beforeEach(() => {
  clearHistory();
  useScriptTrust.setState({ trusted: new Set() });
  vi.mocked(tryScript).mockReset().mockResolvedValue({ ok: true, report: { controlled: { box: ['x'] }, logs: ['hi'] }, msPerFrame: 0.1 });
  vi.mocked(bakeCurrentScript).mockReset();
});
afterEach(async () => { await invoke('revoke'); });

describe('T-ANIM-188 外部客户端的脚本工具', () => {
  it('写、读、调参数、去掉；每次一步撤销', async () => {
    await open();
    expect(await invoke({ name: 'get_script', args: {} })).toMatchObject({ code: null, status: 'none' });
    expect(await set({ values: { speed: 2 } })).toMatchObject({ error: 'invalid' });
    const wrote = await set({ code: CODE, values: { speed: 2 } });
    expect(wrote).toMatchObject({ dryRun: false, msPerFrame: 0.1, controls: { box: ['x'] }, logs: ['hi'], params: [{ key: 'speed', value: 2, default: 1, min: 0, max: 5 }, { key: 'side', value: 'left' }] });
    expect(doc().script).toEqual({ code: CODE, values: { speed: 2 } });
    expect(await invoke({ name: 'get_script', args: {} })).toMatchObject({ code: CODE, status: 'running', params: [{ value: 2 }, {}] });
    expect(await set({ values: { speed: null, side: 'right' } })).toMatchObject({ params: [{ value: 1 }, { value: 'right' }] });
    // 换了代码：不再声明的参数，取值不留
    await set({ code: `onFrame(() => {});` });
    expect(doc().script).toEqual({ code: 'onFrame(() => {});' });
    await set({ code: null });
    expect(doc().script).toBeUndefined();
    for (const expected of ['onFrame(() => {});', CODE, CODE, undefined]) {
      expect(await invoke({ name: 'undo_last_edit', args: { revision: project().revision } })).toHaveProperty('revision');
      expect(doc().script?.code).toBe(expected);
    }
  });

  it('试跑不写；写错的、跑不起来的带行列，什么都不改', async () => {
    await open();
    const before = project().template;
    expect(await set({ code: CODE, dryRun: true })).toMatchObject({ dryRun: true, revision: project().revision });
    expect(await set({ code: 'const a = 1;\nonFrame((t) => { layer( });' })).toMatchObject({ error: 'invalid', issues: [{ path: 'code', message: expect.stringMatching(/^line 2, column \d+: /) }] });
    vi.mocked(tryScript).mockResolvedValue({ ok: false, issue: { message: 'no layer "x"', line: 3, column: 7 } });
    expect(await set({ code: CODE })).toMatchObject({ error: 'invalid', issues: [{ path: 'code', message: 'line 3, column 7: no layer "x"' }] });
    expect(project().template).toBe(before);
  });

  it('参数的取值要对得上声明', async () => {
    await open();
    for (const [values, message] of [[{ speed: 9 }, /from 0 to 5/], [{ speed: 'a' }, /number/], [{ side: 'up' }, /left, right/], [{ gone: 1 }, /speed, side/]] as const) {
      expect(await set({ code: CODE, values })).toMatchObject({ error: 'invalid', issues: [{ path: `values.${Object.keys(values)[0]!}`, message: expect.stringMatching(message) }] });
    }
    expect(tryScript).not.toHaveBeenCalled();
  });

  it('试跑的途中用户改过动画：conflict，用户的改动留着', async () => {
    await open();
    vi.mocked(tryScript).mockImplementation(async () => {
      await dispatch('animAddLayer', { type: 'ellipse' });
      return { ok: true, report: { controlled: {}, logs: [] }, msPerFrame: 1 };
    });
    const { revision } = project();
    expect(await set({ code: CODE })).toEqual({ error: 'conflict', revision: project().revision });
    expect(project().revision).not.toBe(revision);
    expect(doc().layers).toHaveLength(2);
    expect(doc().script).toBeUndefined();
  });

  it('文件里带来、用户没同意的脚本：不跑、不能换、不能从别的工具绕过去；同意后可以', async () => {
    await open({ script: { code: CODE } });
    expect(await invoke({ name: 'get_script', args: {} })).toMatchObject({ status: 'waiting', code: CODE });
    const revision = project().revision;
    expect(await set({ code: CODE, dryRun: true })).toMatchObject({ error: 'invalid', issues: [{ message: expect.stringContaining('not allowed') }] });
    for (const script of [null, { code: 'onFrame(() => {});' }]) expect(await invoke({ name: 'update_animation', args: { revision, changes: { script } } })).toMatchObject({ error: 'invalid', issues: [{ path: 'script' }] });
    // 改别的不受影响，脚本仍然等着
    expect(await invoke({ name: 'update_animation', args: { revision, changes: { name: 'New' } } })).toHaveProperty('revision');
    expect(tryScript).not.toHaveBeenCalled();
    expect(useScriptTrust.getState().trusted.size).toBe(0);
    addTrusted(CODE);
    expect(await set({ values: { speed: 3 } })).toHaveProperty('revision');
  });

  it('整份文档里的脚本也要编译得过', async () => {
    await open();
    expect(await invoke({ name: 'update_animation', args: { revision: project().revision, changes: { script: { code: 'fetch("x");' } } } })).toMatchObject({ error: 'invalid', issues: [{ path: 'script.code', message: expect.stringContaining('line 1') }] });
  });

  it('转成关键帧：原因用英文说，用户的改动不会被盖掉', async () => {
    await open({ script: { code: CODE } });
    const bake = () => invoke({ name: 'bake_script', args: { revision: project().revision, tolerance: 2 } });
    vi.mocked(bakeCurrentScript).mockResolvedValueOnce({ ok: false, reason: 'arranged', text: 'why' });
    expect(await bake()).toMatchObject({ error: 'invalid', issues: [{ message: 'why' }] });
    expect(bakeCurrentScript).toHaveBeenCalledWith(2, expect.objectContaining({ source: 'main', lng: 'en' }));
    vi.mocked(bakeCurrentScript).mockResolvedValueOnce({ ok: false, reason: 'changed', text: '' });
    expect(await bake()).toMatchObject({ error: 'conflict' });
    vi.mocked(bakeCurrentScript).mockResolvedValueOnce({ ok: true, keys: 12, layers: 3 });
    expect(await bake()).toMatchObject({ keys: 12, bakedLayers: 3 });
  });

  it('指南里的例子都编译得过，说明是英文的', () => {
    const guide = scriptGuide();
    for (const [kind, code] of Object.entries(guide.examples)) expect(compileScript(code!).ok, kind).toBe(true);
    expect(JSON.stringify(guide)).not.toMatch(/[一-鿿]/);
    expect(JSON.stringify(guide).length).toBeLessThan(20_000);
  });
});

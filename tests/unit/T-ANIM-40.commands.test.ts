// T-ANIM-40：第三轮新功能的类型化命令（docs/animation-editor.md 第 7 节）——检查器里的修改都有命令（图层字段、某一刻的属性值、
// 整段设置），经注册表执行、校验输入、不合法的文档整条拒绝；新功能的命令都注册了；代码窗口的实时标记覆盖复制器、路径和逐字动画。
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { CommandError, dispatch as run, getCommand, registerCommand } from '../../apps/desktop/src/renderer/app/registry';
import { ANIMATION_COMMANDS } from '../../apps/desktop/src/renderer/features/animation/workspace';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { beginGesture, endGesture, clearHistory, historyList, redo, undo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { useAnimationUi } from '../../apps/desktop/src/renderer/features/animation/uiState';
import { useTransportStore } from '../../apps/desktop/src/renderer/stores/transportStore';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { MAX_ANIMATION_CHARS, AnimationDocSchema, newAnimationDoc, serializeAnimation, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { liveMarks } from '../../apps/desktop/src/shared/animation/source-map';

beforeAll(async () => {
  await initI18n('en');
  for (const c of ANIMATION_COMMANDS) registerCommand(c);
});

const base = (): AnimationDoc =>
  AnimationDocSchema.parse({
    ...newAnimationDoc('C', 'B'),
    layers: [
      { id: 'r', name: 'R', type: 'rect', props: { x: { keys: [{ t: 0, v: 0 }, { t: 1, v: 100 }] } } },
      { id: 'txt', name: 'T', type: 'text', text: 'Hi there', props: {} },
    ],
  });

beforeEach(() => {
  useProjectStore.getState().reset({ template: sourceFromDoc(draftRef(), base()), name: null, handle: null });
  useAnimationUi.getState().setInside(null);
  clearHistory();
});

/** 经注册表执行；失败时给出 CommandError 的码 */
async function dispatch(id: string, input?: unknown): Promise<{ ok: true; output: unknown } | { ok: false; code: string | null }> {
  try {
    return { ok: true, output: await run(id, input) };
  } catch (error) {
    return { ok: false, code: error instanceof CommandError ? error.code : null };
  }
}

const doc = () => useProjectStore.getState().template!.animation!.doc;
const layer = (id: string) => doc().layers.find((l) => l.id === id) as unknown as Record<string, unknown>;

describe('T-ANIM-40 类型化命令', () => {
  it('animUpdateLayer：改形状的圆角、渐变、描边、混合；null 去掉字段；保留字段和不合法的值拒绝', async () => {
    const ok = await dispatch('animUpdateLayer', { layer: 'r', fields: { radius: 20, gradient: { type: 'linear', from: '#000000', to: '#FFFFFF', angle: 0 }, stroke: { color: '#FF0000', width: 4 }, blend: 'add' } });
    expect(ok).toMatchObject({ ok: true, output: true });
    expect(layer('r')).toMatchObject({ radius: 20, blend: 'add', stroke: { width: 4 } });
    await dispatch('animUpdateLayer', { layer: 'r', fields: { blend: null } });
    expect('blend' in layer('r')).toBe(false);
    expect(await dispatch('animUpdateLayer', { layer: 'r', fields: { type: 'text' } })).toMatchObject({ ok: false, code: 'invalid-input' });
    // schema 不允许的值（圆角是负数）：整条拒绝，文档不变
    const before = serializeAnimation(doc());
    expect(await dispatch('animUpdateLayer', { layer: 'r', fields: { radius: -5 } })).toMatchObject({ ok: true, output: false });
    expect(serializeAnimation(doc())).toBe(before);
  });

  it('animUpdateLayer：文字的逐字动画；animSetPropValues 在某一刻落关键帧；animUpdateDoc 改成转场时补剪辑点', async () => {
    await dispatch('animUpdateLayer', { layer: 'txt', fields: { chars: { stagger: 0.1, order: 'center', seed: 1 } } });
    expect(layer('txt').chars).toEqual({ stagger: 0.1, order: 'center', seed: 1 });
    expect(await dispatch('animSetPropValues', { layer: 'r', values: { x: 42, y: 7 }, t: 0.5 })).toMatchObject({ ok: true, output: true });
    const r = doc().layers.find((l) => l.id === 'r')!;
    expect((r.props.x as { keys: { t: number; v: number }[] }).keys.find((k) => k.t === 0.5)?.v).toBe(42);
    expect(r.props.y).toBe(7);
    await dispatch('animUpdateDoc', { name: 'Renamed', category: 'transition', duration: 3 });
    expect(doc()).toMatchObject({ name: 'Renamed', category: 'transition', duration: 3, cutTime: 1.5 });
    expect(await dispatch('animUpdateDoc', { duration: 999 })).toMatchObject({ ok: false, code: 'invalid-input' });
  });

  it('第三轮的新功能都有命令', () => {
    const ids = [
      // 图层、复制器、路径（第二批）
      'animSetLayerFlags', 'animRenameLayer', 'animDuplicateLayers', 'animGroupLayers', 'animUngroup', 'animSetParent', 'animMoveLayer', 'animMoveLayerRelative', 'animSetLayerInterval', 'animSetRepeat', 'animSetPath',
      // 新图层类型和检查器里的修改
      'animAddLayer', 'animUpdateLayer', 'animSetPropValues', 'animUpdateDoc',
      // 时间轴
      'animAddMarker', 'animMoveMarker', 'animRenameMarker', 'animRemoveMarker', 'animSetWorkArea', 'animWorkAreaStart', 'animWorkAreaEnd', 'animClearWorkArea', 'animPrevKey', 'animNextKey', 'animPrevMarker', 'animNextMarker', 'animStepBack', 'animStepForward', 'animSetKeysEase',
      // 模板往返
      'animEditTemplate', 'animUpdateTemplate', 'animConvertToTemplate',
    ];
    for (const id of ids) expect(getCommand(id), id).toBeDefined();
  });
});

describe('T-ANIM-49 画布与多选命令', () => {
  it('画布与导出同一组限制，非法新建参数在丢弃旧工程之前被拒绝', async () => {
    const before = doc();
    for (const output of [{ width: 127, height: 128, fps: 25 }, { width: 128, height: 128, fps: 29 }, { width: 128, height: 8192, fps: 30 }]) {
      expect(await dispatch('animNew', { output })).toEqual({ ok: false, code: 'invalid-input' });
      expect(await dispatch('animSetCanvas', output)).toEqual({ ok: false, code: 'invalid-input' });
    }
    const output = { width: 1080, height: 1920, fps: 24 };
    expect(await dispatch('animSetCanvas', output)).toMatchObject({ ok: true });
    expect(useProjectStore.getState().output).toEqual(output);
    expect(doc()).toBe(before);
  });

  it('动画画布独占一步，重复应用不进历史；与文档编辑交错时重做也重载预览', async () => {
    const state = useProjectStore.getState;
    const initial = state();
    const output = { width: 1080, height: 1920, fps: 24 };
    await run('animSetCanvas', output);
    await run('animSetCanvas', output);
    expect(state().revision).toBe(initial.revision + 1);
    expect(historyList().entries.map((e) => e.labelKey)).toEqual([null, 'anim.commands.canvas']);
    await run('animUpdateLayer', { layer: 'r', fields: { radius: 10 } });
    undo();
    expect(state().output).toEqual(output);
    const revision = state().structureRevision;
    undo();
    expect(state().output).toEqual(initial.output);
    expect(state().structureRevision).toBe(revision + 1);
    redo();
    expect(state().output).toEqual(output);
    expect(state().structureRevision).toBe(revision + 2);
    redo();
    expect(layer('r')).toMatchObject({ radius: 10 });
  });

  it('画布连续操作只占一步，普通模板输出设置仍独立于历史', () => {
    const state = useProjectStore.getState;
    const { output, template } = state();
    beginGesture();
    state().setOutput({ ...output, fps: 24 });
    state().setOutput({ ...output, fps: 25 });
    endGesture();
    expect(historyList().current).toBe(1);
    undo();
    expect(state().output).toEqual(output);
    const plain = { ...template! };
    delete plain.animation;
    state().reset({ template: plain, name: null, handle: null });
    clearHistory();
    state().setOutput({ ...output, fps: 25 });
    expect(historyList().current).toBe(0);
  });

  it('复制完整轨道后超过文档限制，拒绝拆分并保留工程与撤销历史', async () => {
    const keys = Array.from({ length: 256 }, (_, i) => ({ t: i / 128, v: i, ease: 'cubicInOut' }));
    const layers = Array.from({ length: 60 }, (_, i) => ({ id: `r-${i}`, name: 'R', type: 'rect', props: { x: { keys }, y: { keys }, z: { keys }, rotX: { keys } } }));
    const large = AnimationDocSchema.parse({ ...base(), layers });
    const text = serializeAnimation(large);
    expect(text.length).toBeLessThanOrEqual(MAX_ANIMATION_CHARS);
    expect(text.length).toBeGreaterThan(MAX_ANIMATION_CHARS / 2);
    expect(JSON.parse(text)).toEqual(large);
    useProjectStore.getState().reset({ template: sourceFromDoc(draftRef(), large), name: null, handle: null });
    clearHistory();
    useTransportStore.getState().setTimeline(2, null);
    useTransportStore.getState().setTime(1);
    useAnimationUi.getState().selectLayers(layers.map((l) => l.id));
    expect(await run('animSplitSelection')).toBe(false);
    expect(doc()).toBe(large);
    expect(historyList().current).toBe(0);
  });

  it('多选拆分与裁切各占一步历史，重做后完整恢复', async () => {
    useTransportStore.getState().setTimeline(2, null);
    useTransportStore.getState().setTime(0.25);
    useAnimationUi.getState().selectLayers(['r', 'txt']);
    const before = doc();
    expect(await run('animTrimIn')).toBe(true);
    const trimmed = doc();
    expect(trimmed.layers.map((l) => l.from)).toEqual([0.25, 0.25]);
    useTransportStore.getState().setTime(0.75);
    expect(await run('animSplitSelection')).toBe(true);
    const split = doc();
    expect(split.layers).toHaveLength(4);
    expect(historyList().current).toBe(2);
    undo();
    expect(doc()).toEqual(trimmed);
    undo();
    expect(doc()).toEqual(before);
    redo();
    redo();
    expect(doc()).toEqual(split);
  });
});

describe('T-ANIM-40 实时标记覆盖复制器、路径和逐字动画', () => {
  it('图层可见时标出 repeat、path、chars 整段，标签写份数 / 点数 / 字数', () => {
    const d = AnimationDocSchema.parse({
      ...newAnimationDoc('M', 'B'),
      layers: [
        { id: 'b', name: 'Wall', type: 'rect', props: {}, repeat: { mode: 'grid', cols: 4, rows: 2, stagger: 0.05 }, path: { points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], orient: true } },
        { id: 't', name: 'Title', type: 'text', text: 'Go go', props: {}, chars: { stagger: 0.1 } },
      ],
    });
    const text = serializeAnimation(d);
    const labels = liveMarks(resolveDoc(d), text, 0.5).filter((m) => m.kind === 'param').map((m) => m.label);
    expect(labels).toContain('Wall · repeat ×8 · +0.05s');
    expect(labels).toContain('Wall · path ×2 · orient');
    expect(labels).toContain('Title · chars ×4 · +0.1s');
  });
});

it('T-ANIM-54/60 连续预合成编号、进入和逐层退出不产生历史', async () => {
  const ui = useAnimationUi.getState;
  ui().selectLayers(['r']);
  expect(await dispatch('animEnterComposition')).toEqual({ ok: false, code: 'disabled' });
  const inner = String(await run('animPrecompose'));
  const outer = String(await run('animPrecompose'));
  expect(layer(inner).name).toBe('Pre-comp 1');
  expect(layer(outer).name).toBe('Pre-comp 2');
  ui().selectLayers([inner]);
  await run('animEnterComposition');
  expect(ui().inside).toBe(inner);
  await run('animExitComposition');
  expect(ui().inside).toBe(outer);
  await run('animExitComposition');
  expect(ui().inside).toBeNull();
  expect(historyList().current).toBe(2);
});

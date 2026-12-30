import { randomUUID } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { defineCommand, dispatch, registerCommand } from '../../apps/desktop/src/renderer/app/registry';
import { renderFrames } from '../../apps/desktop/src/renderer/app/localFrames';
import { localAnimationCommand } from '../../apps/desktop/src/renderer/app/localAnimation';
import * as structureClient from '../../apps/desktop/src/renderer/engine-host/structure-client';
import type { BakedBlock } from '../../packages/assets/src';
import { reviewExternalExport } from '../../apps/desktop/src/renderer/features/export/external';
import { ANIMATION_COMMANDS } from '../../apps/desktop/src/renderer/features/animation/workspace';
import { CodeSync } from '../../apps/desktop/src/renderer/features/animation/codeText';
import { draftRef, setAnimationText, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { previewEngine } from '../../apps/desktop/src/renderer/features/preview/previewEngine';
import { saveProject } from '../../apps/desktop/src/renderer/features/project/actions';
import { beginGesture, clearHistory, endGesture, isDirty, undo, undoInfo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { AnimationDocSchema, newAnimationDoc, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { AnimationAction, type LocalAnimationRequest } from '../../apps/desktop/src/shared/local-animation';

vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: vi.fn(), requestRender: vi.fn() } }));
vi.mock('../../apps/desktop/src/renderer/features/export/external', () => ({ reviewExternalExport: vi.fn(async () => true) }));
vi.mock('../../apps/desktop/src/renderer/app/localFrames', () => ({ renderFrames: vi.fn(async () => ({ width: 64, height: 36, frames: [{ t: 0, mimeType: 'image/png', data: 'AAAA' }] })) }));
vi.mock('../../apps/desktop/src/renderer/features/project/actions', async (load) => ({ ...await load<object>(), saveProject: vi.fn() }));

let connection: string;
type Action = LocalAnimationRequest['action'];
const invoke = (action: Action, id = connection) => dispatch('local.animation', { connection: id, action }, { source: 'main' });
const project = useProjectStore.getState;
const doc = () => project().template!.animation!.doc;
const open = (name = 'Local', patch: Partial<AnimationDoc> = {}, handle: string | null = null) => project().reset({ template: sourceFromDoc(draftRef(), AnimationDocSchema.parse({ ...newAnimationDoc(name, undefined, { blank: true, duration: 2 }), ...patch })), name: null, handle });
/** 主进程的两步：先问现在开着什么，用户点了允许再授权 */
const grant = async () => {
  const seen = z.object({ target: z.string().nullable(), title: z.string().nullable() }).parse(await invoke('describe'));
  expect(await invoke({ grant: seen.target })).toEqual({ ok: true });
  return seen;
};
const create = () => invoke({ name: 'create_animation', args: { duration: 1 } });
const get = async (args = {}) => z.object({ revision: z.number(), animation: z.record(z.string(), z.unknown()), unsaved: z.boolean(), codeEditPending: z.boolean() }).parse(await invoke({ name: 'get_animation', args }));
const edit = (operations: object[], revision = project().revision) => invoke(AnimationAction.parse({ name: 'edit_layers', args: { revision, operations } }));
const save = () => invoke({ name: 'save_animation', args: {} });
const rect = { op: 'add', layer: { type: 'rect', width: 100, height: 50 } };

/** 保持在“已经输入、还没到解析时间”的窗口内，退出时和编辑器失去焦点一样交回文本。 */
async function whileTyping(text: string, run: () => Promise<void>) {
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', vi.fn());
  const editor = new CodeSync(project().template!.animation!.text, () => undefined);
  try {
    editor.typed(text);
    await run();
  } finally {
    editor.flush();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
}

beforeAll(async () => {
  await initI18n('en');
  for (const command of [...ANIMATION_COMMANDS, localAnimationCommand]) registerCommand(command);
});
beforeEach(() => {
  connection = randomUUID();
  useProjectStore.setState(useProjectStore.getInitialState(), true);
  clearHistory();
  vi.mocked(saveProject).mockReset();
});
afterEach(async () => { await invoke('revoke'); });

describe('T-DEV-4 授权只针对用户点过的那条动画', () => {
  it('没授权时读不到、写不了任何东西；确认框要写的只有动画名', async () => {
    open('Mine');
    const before = project();
    for (const action of [
      { name: 'get_animation', args: {} }, { name: 'get_animation_format', args: {} }, { name: 'list_assets', args: { kind: 'easing' } },
      { name: 'render_frames', args: { times: [0] } }, { name: 'set_canvas', args: { revision: before.revision, width: 64, height: 64, fps: 30 } },
      { name: 'create_animation', args: { duration: 1 } }, { name: 'save_animation', args: {} }, { name: 'start_export', args: {} },
    ] as Action[]) expect(await invoke(action)).toEqual({ error: 'inactive' });
    expect(await invoke('describe')).toEqual({ target: `${before.template!.ref.id}@`, title: 'Mine' });
    expect(project()).toBe(before);
    expect(renderFrames).not.toHaveBeenCalled();
  });

  it('已打开、有未保存修改的动画可以授权；确认期间换了工程就不授权', async () => {
    open('A');
    project().setOutput({ ...project().output, width: 640 });
    expect(isDirty(project())).toBe(true);
    const { target } = z.object({ target: z.string() }).parse(await invoke('describe'));
    open('B');
    expect(await invoke({ grant: target })).toEqual({ error: 'inactive' });
    expect(await invoke({ grant: null })).toEqual({ error: 'inactive' });
    expect((await grant()).title).toBe('B');
    expect((await get()).animation.name).toBe('B');
    expect(await invoke({ name: 'get_animation', args: {} }, randomUUID())).toEqual({ error: 'inactive' });
  });

  it('没有动画、工程有未保存修改时不授权；授权后还没新建时的本机改动会撤销', async () => {
    project().setOutput({ ...project().output, width: 640 });
    expect(await invoke('describe')).toEqual({ error: 'inactive' });
    useProjectStore.setState(useProjectStore.getInitialState(), true);
    expect(await grant()).toEqual({ target: null, title: null });
    project().setOutput({ ...project().output, width: 640 });
    const before = project();
    expect(await create()).toEqual({ error: 'inactive' });
    expect(project()).toBe(before);
  });

  it('同一条动画里用户手改、撤销、保存都不撤销授权，用旧修订号写入得到 conflict', async () => {
    open();
    await grant();
    const { revision } = await get();
    await dispatch('animAddLayer', { type: 'ellipse' });
    const mine = doc();
    expect(await edit([rect], revision)).toEqual({ error: 'conflict', revision: project().revision });
    expect(doc()).toBe(mine);
    project().markSaved('file', randomUUID());
    undo();
    expect(await edit([rect])).toMatchObject({ ids: ['rect-1'] });
    expect(doc().layers.map((l) => l.id)).toEqual(['rect-1']);
  });

  it('打开别的工程、别的动画或同一动画的另一份文件都撤销，换回来也不恢复', async () => {
    for (const change of [
      () => open('Other'),
      () => project().reset({ template: sourceFromDoc(project().template!.ref, { ...doc(), name: 'Copy' }), name: 'copy', handle: randomUUID() }),
      () => useProjectStore.setState({ template: null }),
    ]) {
      open();
      await grant();
      const owned = project();
      change();
      const other = project();
      expect(await invoke({ name: 'get_animation', args: {} })).toEqual({ error: 'inactive' });
      useProjectStore.setState(owned, true);
      expect(await edit([rect])).toEqual({ error: 'inactive' });
      expect(other).not.toBe(owned);
    }
  });

  it('撤销后不能再写，动画保留', async () => {
    open();
    await grant();
    await edit([rect]);
    await invoke('revoke');
    const before = project();
    expect(await edit([rect])).toEqual({ error: 'inactive' });
    expect(project()).toBe(before);
  });
});

describe('T-DEV-4 新建', () => {
  it('没有未保存修改时可以连着新建，有修改时拒绝；空白、干净、一次提交', async () => {
    await grant();
    const seen: ReturnType<typeof project>[] = [];
    const stop = useProjectStore.subscribe((state) => { seen.push(state); });
    try {
      expect(await create()).toEqual({ revision: project().revision });
      expect(seen).toHaveLength(1);
      expect(doc()).toMatchObject({ layers: [], duration: 1 });
      expect(isDirty(project())).toBe(false);
      const first = project().template!.ref.id;
      expect(await invoke({ name: 'create_animation', args: { name: 'Two', duration: 3, category: 'transition', canvas: { width: 640, height: 360, fps: 30 } } })).toHaveProperty('revision');
      expect(project().template!.ref.id).not.toBe(first);
      expect(doc()).toMatchObject({ name: 'Two', category: 'transition', cutTime: 1.5 });
      expect(project().output).toEqual({ width: 640, height: 360, fps: 30 });
      await edit([rect]);
      const before = project();
      expect(await create()).toEqual({ error: 'unsaved' });
      expect(project()).toBe(before);
    } finally {
      stop();
    }
  });

  it('并发撤权先到时不新建；新建发起后立刻换工程，不会在之后补写', async () => {
    await grant();
    const before = project();
    expect(await Promise.all([invoke('revoke'), create()])).toEqual([{ ok: true }, { error: 'inactive' }]);
    expect(project()).toBe(before);
    await grant();
    const pending = create();
    open('Other');
    const local = project();
    await pending;
    expect(project()).toBe(local);
    expect(await edit([rect])).toEqual({ error: 'inactive' });
  });
});

describe('T-DEV-4 读写当前动画', () => {
  it('一批图层修改是一步撤销，来源是外部；任一步不成立整批不做，问题指到字段', async () => {
    open();
    await grant();
    expect(await edit([
      { op: 'add', layer: { type: 'block', block: 'minecraft:stone', size: 160 } },
      { op: 'add', layer: { type: 'text', id: 'title', text: 'Hi', size: 8 } },
      { op: 'update', id: 'title', fields: { parent: 'block-1', props: { y: 200 } } },
      { op: 'setKey', id: 'title', prop: 'x', t: 0, v: -100, ease: 'cubicOut' }, { op: 'setKey', id: 'title', prop: 'x', t: 1, v: 100 },
      { op: 'setLoop', id: 'title', prop: 'x', after: 'accumulate' },
      { op: 'duplicate', id: 'title' }, { op: 'move', id: 'title-1', index: 0 },
    ])).toMatchObject({ ids: ['block-1', 'title', 'title-1'] });
    expect(doc().layers.map((l) => l.id)).toEqual(['title-1', 'block-1', 'title']);
    expect(doc().layers[2]).toMatchObject({ parent: 'block-1', props: { y: 200, x: { keys: [{ t: 0, v: -100, ease: 'cubicOut' }, { t: 1, v: 100 }], loop: { after: 'accumulate' } } } });
    expect(undoInfo().undo).toEqual({ labelKey: 'command.items.localAnimation', source: 'main' });
    const before = project();
    for (const [operations, path] of [
      [[rect, { op: 'update', id: 'title', fields: { size: 'big' } }], 'operations.1.fields.size'],
      [[{ op: 'add', layer: { type: 'rect', width: 1, height: 1, code: 'alert(1)' } }], 'operations.0.layer'],
      [[{ op: 'update', id: 'title', fields: { props: { x: { keys: [{ t: 0, v: 'no' }] } } } }], 'operations.0.fields.props.x.keys.0.v'],
      [[{ op: 'setLoop', id: 'title', prop: 'y', after: 'repeat' }], 'operations.0.prop'],
      [[{ op: 'remove', id: 'nope' }], 'operations.0.id'],
      [[{ op: 'update', id: 'title', fields: { type: 'rect' } }], 'operations.0.fields.type'],
      [[{ op: 'removeKey', id: 'title', prop: 'x', t: 0.5 }], 'operations.0.t'],
    ] as const) expect(await edit([...operations])).toMatchObject({ error: 'invalid', issues: [{ path }] });
    expect(project()).toBe(before);
    undo();
    expect(doc().layers).toEqual([]);
  });

  it('动作片段：放自带动作、存成片段、放到另一个角色；做不成时问题指到字段', async () => {
    open();
    await grant();
    expect(await edit([
      { op: 'add', layer: { type: 'player', id: 'a' } }, { op: 'add', layer: { type: 'entity', id: 'b', entity: 'minecraft:zombie' } },
      { op: 'placeClip', id: 'a', clip: 'swing', at: 0.2, mirror: true },
      { op: 'saveClip', id: 'a', name: 'Chop' },
      { op: 'placeClip', id: 'b', clip: 'clip-1', at: 0.5, speed: 2 },
    ])).toMatchObject({ ids: ['a', 'b', 'clip-1'] });
    expect(doc().clips).toMatchObject([{ id: 'clip-1', name: 'Chop' }]);
    for (const id of ['a', 'b']) expect(doc().layers.find((l) => l.id === id)!.props).toHaveProperty('leftArmX.keys');
    for (const [operations, path] of [
      [[{ op: 'placeClip', id: 'a', clip: 'nope', at: 0 }], 'operations.0.clip'],
      [[{ op: 'placeClip', id: 'a', clip: 'mine', at: 0, repeat: 100 }], 'operations.0.repeat'],
      [[{ op: 'add', layer: { type: 'player', id: 'c' } }, { op: 'saveClip', id: 'c', name: 'x' }], 'operations.1.from'],
    ] as const) expect(await edit([...operations])).toMatchObject({ error: 'invalid', issues: [{ path }] });
    undo();
    expect(doc().layers).toEqual([]);
  });

  it('手脚目标：开、按住、踩实步伐都写成普通的字段和关键帧，出错时指出是哪一项', async () => {
    open();
    await grant();
    expect(await edit([
      { op: 'add', layer: { type: 'player', id: 'a', action: 'walk', props: { z: { keys: [{ t: 0, v: 0 }, { t: 1, v: 200 }] } } } },
      { op: 'setIk', id: 'a', limb: 'rightHand', create: 'Goal' }, { op: 'holdLimb', id: 'a', limb: 'leftHand', at: 0.5 }, { op: 'plantFeet', id: 'a' },
    ])).toMatchObject({ ids: ['a', 'target-1'] });
    expect(doc().layers[0]).toMatchObject({ ik: { rightHand: { target: 'target-1' }, leftHand: {}, rightFoot: {}, leftFoot: {}, settle: true }, props: { leftHandIk: { keys: [{}, {}] }, rightFootIk: 1 } });
    for (const [operation, path] of [
      [{ op: 'setIk', id: 'a' }, 'limb'], [{ op: 'setIk', id: 'a', limb: 'leftHand', target: 'zz' }, 'target'], [{ op: 'holdLimb', id: 'target-1', limb: 'leftHand', at: 0 }, 'id'],
    ] as const) expect(await edit([operation])).toMatchObject({ error: 'invalid', issues: [{ path: `operations.0.${path}` }] });
    undo();
    expect(doc().layers).toEqual([]);
    // 骨骼的末端在哪里这边不知道：目标点放在模型图层的位置，返回里说明；换到一个图层时不用说
    const bone = await edit([{ op: 'add', layer: { type: 'model', id: 'm' } }, { op: 'add', layer: { type: 'bone', id: 'b', parent: 'm', bone: 'arm' } }, { op: 'setIk', id: 'b' }]);
    expect(bone).toMatchObject({ ids: ['m', 'b'], notes: [expect.stringContaining('goalX')] });
    expect(await edit([{ op: 'add', layer: { type: 'null', id: 'n' } }, { op: 'setIk', id: 'b', target: 'n' }])).not.toHaveProperty('notes');
  });

  it('T-ANIM-CONTACTS 单独调用 plantFeet 也先读地面模型，与检查器的目标键一致', async () => {
    const source = AnimationDocSchema.parse({ ...newAnimationDoc('Walk'), duration: 2, layers: [
      { id: 'room', name: 'Room', type: 'group', composite: true, scene3d: true },
      { id: 'tile', name: 'Tile', parent: 'room', type: 'block', size: 400, props: { y: 50 }, block: 'test:platform', state: { type: 'bottom' } },
      { id: 'a', name: 'A', type: 'player', parent: 'room', action: 'walk', size: 100, props: { y: 100, z: { keys: [{ t: 0, v: -100 }, { t: 2, v: 100 }] } } },
    ] });
    open('Walk', source);
    await grant();
    const face = { dir: 'up', pos: [0, 0.5, 0, 0, 0.5, 1, 1, 0.5, 1, 1, 0.5, 0] };
    const block = { parts: [{ choices: [{ quads: [face] }] }] } as unknown as BakedBlock;
    const bake = vi.spyOn(structureClient, 'bakeStatesForEditor').mockResolvedValue({ baked: [block], warnings: [] });
    try {
      expect(await edit([{ op: 'plantFeet', id: 'a' }])).toHaveProperty('revision');
      expect(bake).toHaveBeenCalledWith(['test:platform[type=bottom]']);
      const result = doc();
      expect(result.layers[2]!.props.leftFootGoalY).toHaveProperty('keys.0.v', 50);
      undo();
      expect(doc()).toEqual(source);
      expect(await dispatch('animPlantFeet', { layer: 'a' })).toBe(true);
      expect(doc()).toEqual(result);
      undo();
      expect(doc()).toEqual(source);
    } finally {
      bake.mockRestore();
    }
  });

  it('属性链接的算式：写得进去，写错指到算式；某些时刻除以零时在返回里说', async () => {
    open();
    await grant();
    const link = (formula: string) => ({ x: { formula, inputs: { a: { source: 'b', prop: 'x' } } } });
    expect(await edit([{ op: 'add', layer: { type: 'null', id: 'b', props: { x: { keys: [{ t: 0, v: 0 }, { t: 1, v: 60 }] } } } }, { op: 'add', layer: { type: 'null', id: 'a', links: link('clamp(a, 0, 5)') } }])).not.toHaveProperty('notes');
    expect(await edit([{ op: 'update', id: 'a', fields: { links: link('eval(a)') } }])).toMatchObject({ error: 'invalid', issues: [{ message: expect.stringContaining('unknown function') }] });
    expect(await edit([{ op: 'update', id: 'a', fields: { links: link('1 / a') } }])).toMatchObject({ notes: [expect.stringContaining('a.x divides by zero at 0.000')] });
  });

  it('整份写入、改顶层字段、改画布；类型和图层不能从顶层改', async () => {
    open();
    await grant();
    const { animation, revision } = await get();
    expect(await invoke({ name: 'set_animation', args: { revision, animation: { ...animation, name: 'New', layers: [{ id: 'a', name: 'A', type: 'null', props: {} }] } as never } })).toEqual({ revision: project().revision });
    const camera = { type: 'perspective', fov: 40 };
    expect(await invoke({ name: 'update_animation', args: { revision: project().revision, changes: { camera, markers: [{ id: 'beat', t: 0.5 }] } } })).toHaveProperty('revision');
    expect(doc()).toMatchObject({ name: 'New', camera, markers: [{ id: 'beat', t: 0.5 }], layers: [{ id: 'a' }] });
    expect(await invoke({ name: 'set_canvas', args: { revision: project().revision, width: 640, height: 360, fps: 30 } })).toHaveProperty('revision');
    expect(project().output).toEqual({ width: 640, height: 360, fps: 30 });
    const now = project();
    for (const changes of [{ layers: [] }, { formatVersion: 1 }, { duration: 999 }, { script: 'x' }]) {
      expect(await invoke(AnimationAction.parse({ name: 'update_animation', args: { revision: now.revision, changes } }))).toMatchObject({ error: 'invalid', issues: [{}] });
    }
    expect(project()).toBe(now);
    expect((await get({ outline: true })).animation.layers).toEqual([{ id: 'a', name: 'A', type: 'null' }]);
    expect(await invoke({ name: 'get_animation', args: { layers: ['zz'] } })).toMatchObject({ error: 'invalid', issues: [{ path: 'layers.0' }] });
  });

  it('本机图片、皮肤和导入的字体换成占位；写回时还原，编造的占位和本机引用被拒绝', async () => {
    const image = `file:${randomUUID()}`;
    const font = `user:${'a'.repeat(32)}`;
    const layers = [
      { id: 'pic', name: 'P', type: 'image', image, width: 10, height: 10, props: {} },
      { id: 'txt', name: 'T', type: 'text', text: 'Hi', size: 8, font: { family: font }, props: {} },
    ];
    open('Local', { layers } as unknown as Partial<AnimationDoc>);
    const original = structuredClone(doc());
    await grant();
    const { animation, revision } = await get();
    const sent = JSON.stringify(animation);
    expect(sent).not.toContain(image);
    expect(sent).not.toContain(font);
    expect(animation.layers).toMatchObject([{ image: 'local:image-1' }, { font: { family: 'local:font-1' } }]);
    expect(await invoke({ name: 'set_animation', args: { revision, animation: { ...animation, name: 'Renamed' } as never } })).toHaveProperty('revision');
    expect(doc().layers).toEqual(original.layers);
    expect(await edit([{ op: 'add', layer: { type: 'image', image: 'local:image-1', width: 5, height: 5 } }])).toMatchObject({ ids: ['image-1'] });
    expect(doc().layers[2]).toMatchObject({ image });
    expect(await edit([{ op: 'update', id: 'txt', fields: { text: 'local:image-1', name: 'local:image-1' } }])).toHaveProperty('revision');
    expect(doc().layers[1]).toMatchObject({ text: 'local:image-1', name: 'local:image-1' });
    const again = await get();
    expect(await invoke({ name: 'set_animation', args: { revision: again.revision, animation: again.animation as never } })).toHaveProperty('revision');
    expect(doc().layers.slice(0, 2)).toMatchObject([{ image }, { text: 'local:image-1' }]);
    // 旧版本的文档会先迁移，文字同样不会变成真实编号
    const old = await get();
    expect(await invoke({ name: 'set_animation', args: { revision: old.revision, animation: { ...(old.animation as object), formatVersion: 1 } as never } })).toHaveProperty('revision');
    expect(doc().layers.slice(0, 2)).toMatchObject([{ image }, { text: 'local:image-1' }]);
    for (const value of ['local:image-9', image, `file:${randomUUID()}`, 'asset:x.png']) {
      expect(await edit([{ op: 'update', id: 'pic', fields: { image: value } }])).toMatchObject({ error: 'invalid', issues: [{ path: 'operations.0.fields.image' }] });
    }
  });

  it('三维内容能读能写：场景、结构、灯光、方块状态；格式是第 3 版，旧版文档照收，放错地方时指到字段', async () => {
    const mine = `user:${'3'.repeat(32)}`;
    open('Local', { layers: [{ id: 'town', name: 'T', type: 'structure', structure: mine, size: 80, props: {} }] } as unknown as Partial<AnimationDoc>);
    await grant();
    expect(JSON.stringify(await get())).not.toContain(mine);
    expect(await edit([
      { op: 'add', layer: { id: 's', type: 'group', composite: true, scene3d: true } },
      { op: 'update', id: 'town', fields: { parent: 's' } },
      { op: 'add', layer: { type: 'structure', structure: 'minecraft:igloo/top', parent: 's', props: { emission: 1 } } },
      { op: 'add', layer: { type: 'structure', structure: 'local:structure-1', parent: 's' } },
      { op: 'add', layer: { id: 'lamp', type: 'block', block: 'minecraft:furnace', state: { facing: 'north', lit: 'true' }, parent: 's' } },
      { op: 'add', layer: { id: 'sun', type: 'light', kind: 'directional', castShadow: true, parent: 's', props: { rotX: 40 } } },
      { op: 'setKey', id: 'sun', prop: 'intensity', t: 0, v: 0 }, { op: 'setKey', id: 'sun', prop: 'intensity', t: 1, v: 2 },
      { op: 'update', id: 'sun', fields: { color: '#FFD0A0', shadowDistance: 2000 } },
      { op: 'update', id: 's', fields: { look: { sky: { top: '#223355' }, fog: {}, focus: { target: 'lamp' } } } },
      { op: 'setKey', id: 's', prop: 'fog', t: 0, v: 0.2 }, { op: 'setKey', id: 's', prop: 'fog', t: 1, v: 0.9 },
    ])).toMatchObject({ ids: ['s', 'structure-1', 'structure-2', 'lamp', 'sun'] });
    const at = (id: string) => doc().layers.find((l) => l.id === id);
    expect(doc().formatVersion).toBe(3);
    expect(at('s')).toMatchObject({ scene3d: true, look: { sky: { top: '#223355', cloudStyle: 'soft' }, focus: { target: 'lamp' } }, props: { fog: { keys: [{ t: 0, v: 0.2 }, { t: 1, v: 0.9 }] } } });
    expect(at('town')).toMatchObject({ structure: mine, parent: 's' });
    expect(at('structure-2')).toMatchObject({ structure: mine });
    expect(at('lamp')).toMatchObject({ state: { facing: 'north', lit: 'true' } });
    expect(at('sun')).toMatchObject({ kind: 'directional', castShadow: true, color: '#FFD0A0', shadowDistance: 2000, props: { rotX: 40, intensity: { keys: [{ t: 0, v: 0 }, { t: 1, v: 2 }] } } });
    // 整份读出、整份写回，改顶层字段，三维内容都不变
    const layers = structuredClone(doc().layers);
    const { animation, revision } = await get();
    expect(await invoke({ name: 'set_animation', args: { revision, animation: { ...animation, name: 'Again' } as never } })).toHaveProperty('revision');
    expect(await invoke({ name: 'update_animation', args: { revision: project().revision, changes: { params: [{ key: 'build', label: 'Build', type: 'structure', default: 'local:structure-1' }] } } } as Action)).toHaveProperty('revision');
    expect(doc()).toMatchObject({ name: 'Again', params: [{ default: mine }] });
    expect(doc().layers).toEqual(layers);
    const before = doc();
    for (const [operation, path] of [
      [{ op: 'add', layer: { type: 'light', kind: 'point' } }, 'layers.6.parent'],
      [{ op: 'add', layer: { type: 'rect', parent: 's' } }, 'layers.6.parent'],
      [{ op: 'add', layer: { type: 'light', kind: 'directional', castShadow: true, parent: 's' } }, 'layers.6.castShadow'],
      [{ op: 'update', id: 's', fields: { look: { focus: { target: 'nobody' } } } }, 'layers.1.look.focus.target'],
      [{ op: 'update', id: 'town', fields: { structure: mine } }, 'operations.0.fields.structure'],
      [{ op: 'update', id: 'town', fields: { structure: '../secret.nbt' } }, 'operations.0.fields.structure'],
      [{ op: 'update', id: 'lamp', fields: { state: { facing: 1 } } }, 'operations.0.fields.state.facing'],
    ] as const) expect(await edit([operation]), JSON.stringify(operation)).toMatchObject({ error: 'invalid', issues: [{ path }] });
    expect(doc()).toBe(before);
    expect(await edit([{ op: 'update', id: 'lamp', fields: { state: null } }])).toHaveProperty('revision');
    expect(at('lamp')).not.toHaveProperty('state');
    // 第 2 版的文档先迁移再写入
    const old = await get();
    expect(await invoke({ name: 'set_animation', args: { revision: old.revision, animation: { ...newAnimationDoc('Old', undefined, { blank: true }), formatVersion: 2 } as never } })).toHaveProperty('revision');
    expect(doc()).toMatchObject({ name: 'Old', formatVersion: 3 });
  });

  it('用户正在拖动或代码没改完时返回 busy，不丢用户的输入，也不转发没改完的文本', async () => {
    open();
    await grant();
    beginGesture();
    expect(await edit([rect])).toEqual({ error: 'busy' });
    endGesture();
    setAnimationText('{ "secret": ');
    expect(await edit([rect])).toEqual({ error: 'busy' });
    expect(project().template!.animation!.text).toContain('secret');
    const seen = await get();
    expect(seen.codeEditPending).toBe(true);
    expect(JSON.stringify(seen)).not.toContain('secret');
    expect(await save()).toEqual({ error: 'busy' });
    expect(saveProject).not.toHaveBeenCalled();
  });

  it('代码等待解析时仍可授权和读取上次合法稿，不能写入、替用户保存或切换工作区；输入生效后恢复编辑', async () => {
    open();
    const before = project();
    await whileTyping(JSON.stringify({ ...doc(), name: 'New draft' }), async () => {
      expect((await grant()).title).toBe('Local');
      expect(await get()).toMatchObject({ revision: before.revision, unsaved: true, codeEditPending: true, animation: { name: 'Local' } });
      expect(await invoke({ name: 'get_editor_state', args: {} })).toMatchObject({ busy: true });
      expect(await edit([rect])).toEqual({ error: 'busy' });
      expect(await create()).toEqual({ error: 'busy' });
      expect(await invoke({ name: 'select_layers', args: { ids: [] } })).toEqual({ error: 'busy' });
      expect(await invoke({ name: 'undo_last_edit', args: { revision: before.revision } })).toEqual({ error: 'busy' });
      expect(await save()).toEqual({ error: 'busy' });
      expect(saveProject).not.toHaveBeenCalled();
      expect(project()).toBe(before);
    });
    expect(await get()).toMatchObject({ codeEditPending: false, animation: { name: 'New draft' } });
    expect(await invoke({ name: 'get_editor_state', args: {} })).toMatchObject({ busy: false });
    expect(await edit([rect])).toHaveProperty('revision');
  });

  it('输入期间打开同标识的新副本，旧面板不阻挡新授权和编辑，也不能在失焦时覆盖副本', async () => {
    open();
    const template = project().template!;
    await whileTyping('{ "fromPreviousProject":', async () => {
      project().reset({ template, name: 'Copy', handle: null });
      await grant();
      expect(await get()).toMatchObject({ codeEditPending: false, unsaved: false });
      expect(await edit([rect])).toHaveProperty('revision');
    });
    expect(doc().layers).toHaveLength(1);
    expect(project().template!.animation!.issues).toEqual([]);
  });

  it('刚输入还没交回工程时，客户端用仍相同的修订号也不能写入', async () => {
    open();
    await grant();
    const seen = await get();
    await whileTyping('{ "unfinished":', async () => {
      expect(await edit([rect], seen.revision)).toEqual({ error: 'busy' });
      expect(project().revision).toBe(seen.revision);
    });
    expect(project().template?.animation?.text).toBe('{ "unfinished":');
    expect(doc().layers).toHaveLength(0);
  });

  it('客户端正在等待保存回执时用户开始打字，再问仍是同一次保存，并告知已有未保存输入', async () => {
    open();
    await grant();
    let finish!: (result: Awaited<ReturnType<typeof saveProject>>) => void;
    vi.mocked(saveProject).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const first = save();
    await whileTyping('{', async () => {
      const again = save();
      finish({ handle: randomUUID(), current: false });
      expect(await first).toEqual({ saved: true, unsaved: true });
      expect(await again).toEqual({ saved: true, unsaved: true });
      expect(saveProject).toHaveBeenCalledOnce();
    });
  });

  it('取帧的时刻不能超过时长；画完之前撤权就不返回画面', async () => {
    open();
    await grant();
    expect(await invoke({ name: 'render_frames', args: { times: [0, 2.5] } })).toMatchObject({ error: 'invalid', issues: [{ path: 'times.1' }] });
    expect(await invoke({ name: 'render_frames', args: { times: [0] } })).toMatchObject({ revision: project().revision, frames: [{ t: 0 }] });
    // 画不了时写原因，不带路径
    vi.mocked(renderFrames).mockRejectedValueOnce(Object.assign(new Error('x'), { diagnostic: { kind: 'render', severity: 'error', code: 'asset-failed', message: 'model x: C:/private/a.bbmodel' } }));
    const failed = await invoke({ name: 'render_frames', args: { times: [0] } });
    expect(failed).toMatchObject({ error: expect.any(String), issues: [{ message: expect.any(String) }] });
    expect(JSON.stringify(failed)).not.toContain('private');
    vi.mocked(renderFrames).mockImplementationOnce(async () => {
      open('Other');
      return { width: 1, height: 1, frames: [{ t: 0, mimeType: 'image/png', data: 'AAAA' }] };
    });
    expect(await invoke({ name: 'render_frames', args: { times: [0] } })).toEqual({ error: 'inactive' });
    for (const args of [{ times: [] }, { times: [0, 0, 0, 0, 0, 0, 0] }, { times: [0], maxEdge: 1025 }]) expect(AnimationAction.safeParse({ name: 'render_frames', args }).success).toBe(false);
  });

  it('换角度取画面要说得清看哪个三维场景；工程和修订号不变', async () => {
    const layers = ['a', 'b'].flatMap((id) => [{ id, name: id, type: 'group', composite: true, scene3d: true, props: {} }, { id: `${id}-cube`, name: id, type: 'block', block: 'minecraft:stone', parent: id, props: {} }]);
    open('Local', { layers: [...layers, { id: 'flat', name: 'flat', type: 'rect', props: {} }] } as unknown as Partial<AnimationDoc>);
    await grant();
    const before = JSON.stringify(doc());
    const { revision } = project();
    const look = (view: object) => invoke(AnimationAction.parse({ name: 'render_frames', args: { times: [0], view } }));
    vi.mocked(renderFrames).mockClear();
    for (const view of [{ from: 'top' }, { from: 'top', target: 'flat' }, { from: 'top', target: 'none' }]) expect(await look(view)).toMatchObject({ error: 'invalid', issues: [{ path: 'view.target' }] });
    expect(renderFrames).not.toHaveBeenCalled();
    expect(await look({ from: { yaw: 30, pitch: 45 }, target: 'b-cube', zoom: 2 })).toMatchObject({ revision, frames: [{ t: 0 }] });
    expect(vi.mocked(renderFrames).mock.lastCall![2]).toMatchObject({ view: { from: { yaw: 30, pitch: 45 }, target: 'b-cube', zoom: 2 } });
    expect([JSON.stringify(doc()), project().revision]).toEqual([before, revision]);
    for (const view of [{}, { from: 'above' }, { from: { yaw: 0, pitch: 91 } }, { from: 'top', zoom: 0 }, { from: 'top', path: 'x' }]) expect(AnimationAction.safeParse({ name: 'render_frames', args: { times: [0], view } }).success).toBe(false);
  });

  it('高质量取帧：张数更少，开着光影包时说明原因；接着等、取消、换工程都不影响工程', async () => {
    open();
    await grant();
    const frames = (args: object) => invoke(AnimationAction.parse({ name: 'render_frames', args: { times: [0], quality: 'high', ...args } }));
    const cancel = () => invoke({ name: 'cancel_render', args: {} });
    vi.mocked(renderFrames).mockClear();
    expect(await frames({ times: [0, 0.5, 1] })).toMatchObject({ error: 'invalid', issues: [{ path: 'times' }] });
    expect(await cancel()).toEqual({ error: 'unavailable' });
    useProjectStore.setState({ shader: { enabled: true } as ReturnType<typeof project>['shader'] });
    expect(await frames({})).toMatchObject({ error: 'unsupported', issues: [{ path: 'quality', message: expect.stringContaining('shader pack') }] });
    expect(renderFrames).not.toHaveBeenCalled();
    useProjectStore.setState({ shader: undefined });
    const before = [JSON.stringify(doc()), project().revision];
    expect(await frames({ times: [0, 1] })).toMatchObject({ revision: project().revision, frames: [{ t: 0 }] });
    const [, , options, , high] = vi.mocked(renderFrames).mock.lastCall!;
    expect(options).not.toHaveProperty('quality');
    expect(high?.signal.aborted).toBe(false);
    // 实时画面不走这条路
    await invoke({ name: 'render_frames', args: { times: [0] } });
    expect(vi.mocked(renderFrames).mock.lastCall![4]).toBeUndefined();

    const never = () => new Promise<never>(() => undefined);
    vi.mocked(renderFrames).mockImplementationOnce(never);
    const canceled = frames({});
    await vi.waitFor(() => expect(renderFrames).toHaveBeenCalledTimes(3));
    expect(await cancel()).toEqual({ ok: true });
    expect(await canceled).toEqual({ error: 'unavailable' });
    expect([JSON.stringify(doc()), project().revision]).toEqual(before);
    vi.mocked(renderFrames).mockImplementationOnce(never);
    const dropped = frames({});
    await vi.waitFor(() => expect(renderFrames).toHaveBeenCalledTimes(4));
    open('Other');
    expect(await dropped).toEqual({ error: 'inactive' });
    expect(vi.mocked(renderFrames).mock.lastCall![4]?.signal.aborted).toBe(true);
    expect(AnimationAction.safeParse({ name: 'render_frames', args: { times: [0], quality: 'best' } }).success).toBe(false);
  });

  it('保存位置由用户选：第一次总是另存为，之后写回同一个文件，带上授权编号', async () => {
    open('Local', {}, randomUUID());
    await grant();
    const handle = randomUUID();
    vi.mocked(saveProject).mockImplementation(async () => { project().markSaved('x', handle); return { handle, current: true }; });
    expect(await save()).toEqual({ saved: true, unsaved: false });
    expect(await save()).toEqual({ saved: true, unsaved: false });
    expect(vi.mocked(saveProject).mock.calls).toEqual([[true, connection], [false, connection]]);
    vi.mocked(saveProject).mockResolvedValue(null);
    expect(await save()).toEqual({ saved: false, unsaved: false });
  });

  it('用户迟迟不选保存位置时先答复还在等，不当成失败；选好以后再问就有结果', async () => {
    open();
    await grant();
    let finish = (_: Awaited<ReturnType<typeof saveProject>>) => {};
    vi.mocked(saveProject).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    vi.useFakeTimers();
    try {
      const first = save();
      await vi.advanceTimersByTimeAsync(46_000);
      expect(await first).toEqual({ error: 'waiting' });
    } finally {
      vi.useRealTimers();
    }
    const again = save();
    finish({ handle: randomUUID(), current: true });
    expect(await again).toMatchObject({ saved: true });
    expect(saveProject).toHaveBeenCalledOnce();
  });

  it('保存期间拒绝写入、新建和第二次保存；用户改过的仍是未保存，也不把用户原来的文件当成客户端选过的', async () => {
    open('Local', {}, randomUUID());
    await grant();
    let finish = (_: Awaited<ReturnType<typeof saveProject>>) => {};
    vi.mocked(saveProject).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const first = save();
    expect(await edit([rect])).toEqual({ error: 'waiting' });
    expect(await create()).toEqual({ error: 'waiting' });
    // 再调用一次是接着等同一次，不另弹窗口
    const again = save();
    await dispatch('animAddLayer', { type: 'ellipse' });
    finish({ handle: randomUUID(), current: false });
    expect(await first).toEqual({ saved: true, unsaved: true });
    expect(await again).toEqual({ saved: true, unsaved: true });
    expect(saveProject).toHaveBeenCalledOnce();
    vi.mocked(saveProject).mockResolvedValue(null);
    await save();
    expect(vi.mocked(saveProject)).toHaveBeenLastCalledWith(true, connection);
    expect(await edit([rect])).toHaveProperty('revision');
  });

  it('链接着的属性不能悄悄改；同一步里去掉链接就可以', async () => {
    open();
    await grant();
    await edit([rect, { op: 'add', layer: { type: 'rect', id: 'follow', width: 1, height: 1, links: { x: { source: 'rect-1', prop: 'x' } } } }]);
    expect(await edit([{ op: 'update', id: 'follow', fields: { props: { x: 5 } } }])).toMatchObject({ error: 'invalid', issues: [{ path: 'operations.0.fields.props.x' }] });
    expect(await edit([{ op: 'update', id: 'follow', fields: { links: null, props: { x: 5 } } }])).toHaveProperty('revision');
  });

  it('素材目录可搜索、分页，生物带变种', async () => {
    open();
    await grant();
    const list = (args: object) => invoke(AnimationAction.parse({ name: 'list_assets', args }));
    expect(await list({ kind: 'entity', query: 'fox' })).toEqual({ total: 1, offset: 0, items: [{
      id: 'minecraft:fox', name: 'Fox', nameZh: '狐狸', size: [0.55, 0.78, 1.9], variants: ['red', 'snow'], baby: true, gait: 'walk', poses: ['stand', 'sit', 'sleep', 'crouch'],
      joints: ['head', 'body', 'rightArm', 'leftArm', 'rightLeg', 'leftLeg', 'tail'], gear: ['mainHand'],
    }] });
    // 变种太多的给每一段；中文名也能搜
    expect(await list({ kind: 'entity', query: '流浪' })).toMatchObject({ total: 2 });
    expect(await list({ kind: 'entity', query: 'minecraft:villager' })).toMatchObject({ items: [{ variantParts: [expect.arrayContaining(['desert']), expect.arrayContaining(['', '/farmer']), ['', '/1', '/2', '/3', '/4', '/5']] }] });
    const page = z.object({ total: z.number(), items: z.array(z.object({ id: z.string() })) });
    const first = page.parse(await list({ kind: 'easing', limit: 2 }));
    const second = page.parse(await list({ kind: 'easing', limit: 2, offset: 2 }));
    expect(first.items).toHaveLength(2);
    expect(second.items[0]).not.toEqual(first.items[0]);
    expect(page.parse(await list({ kind: 'easing', query: 'hold' })).items).toEqual([{ id: 'hold' }]);
  });

  it('结构目录只有游戏里的，不带用户自己的结构和名字', async () => {
    open();
    await grant();
    vi.stubGlobal('window', { allay: { structures: { list: async () => ({ vanilla: { available: true, gameVersion: '1', ids: ['minecraft:igloo/top', 'minecraft:village/plains/houses/plains_small_house_1'] }, user: [{ id: `user:${'4'.repeat(32)}`, name: 'My town' }] }) } } });
    try {
      expect(await invoke({ name: 'list_assets', args: { kind: 'structure' } })).toEqual({ total: 2, offset: 0, items: [{ id: 'minecraft:igloo/top' }, { id: 'minecraft:village/plains/houses/plains_small_house_1' }] });
      expect(await invoke({ name: 'list_assets', args: { kind: 'structure', query: 'plains house' } })).toMatchObject({ total: 1 });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('T-EXP-PREFLIGHT 等待风险确认期间若撤权或工程被修改，不启动外部导出', async () => {
    const begin = vi.fn(() => ({ taskId: randomUUID() }));
    const remove = registerCommand(defineCommand({ id: 'exportTask.start', titleKey: 'test', effect: 'read', run: begin }));
    try {
      open();
      await grant();
      Object.defineProperty(previewEngine, 'loadedProjectRevision', { get: () => project().revision, configurable: true });
      vi.mocked(reviewExternalExport).mockImplementationOnce(async () => {
        project().setExportSettings({ shutterAngle: 17 });
        return true;
      });
      expect(await invoke({ name: 'start_export', args: {} })).toEqual({ error: 'busy' });
      let started!: () => void;
      const ready = new Promise<void>((done) => { started = done; });
      vi.mocked(reviewExternalExport).mockImplementationOnce((signal) => new Promise((done) => {
        signal.addEventListener('abort', () => done(true), { once: true });
        started();
      }));
      const waiting = invoke({ name: 'start_export', args: {} });
      await ready;
      expect(await invoke({ name: 'start_export', args: {} })).toEqual({ error: 'busy' });
      await invoke('revoke');
      expect(await waiting).toEqual({ error: 'inactive' });
      expect(begin).not.toHaveBeenCalled();
    } finally {
      remove();
    }
  });

  it('仅返回本次任务的进度，撤权只取消本连接的导出', async () => {
    const taskId = randomUUID();
    const cancel = vi.fn((_input: { taskId: string }) => undefined);
    const input = z.strictObject({ taskId: z.uuid() });
    let task: object = { status: 'rendering', progress: 0.5 };
    const remove = [
      registerCommand(defineCommand({ id: 'exportTask.start', titleKey: 'test', effect: 'read', run: () => ({ taskId }) })),
      registerCommand(defineCommand({ id: 'exportTask.get', titleKey: 'test', effect: 'read', input, run: () => ({ ...task, result: { path: 'private' } }) })),
      registerCommand(defineCommand({ id: 'exportTask.cancel', titleKey: 'test', effect: 'read', input, run: cancel })),
    ];
    try {
      open();
      await grant();
      expect(await invoke({ name: 'get_export', args: {} })).toEqual({ error: 'unavailable' });
      Object.defineProperty(previewEngine, 'loadedProjectRevision', { get: () => project().revision, configurable: true });
      vi.mocked(reviewExternalExport).mockResolvedValueOnce(false);
      expect(await invoke({ name: 'start_export', args: {} })).toEqual({ error: 'unavailable' });
      expect(await invoke({ name: 'get_export', args: {} })).toEqual({ error: 'unavailable' });
      expect(await invoke({ name: 'start_export', args: {} })).toEqual({ ok: true });
      expect(await invoke({ name: 'get_export', args: {} })).toEqual({ status: 'rendering', progress: 0.5 });
      // 失败时说原因，不带原文里的路径
      task = { status: 'failed', progress: 0.5, error: { code: 'asset-failed', detail: 'C:/private/a.bbmodel' } };
      expect(await invoke({ name: 'get_export', args: {} })).toEqual({ status: 'failed', progress: 0.5, reason: expect.stringMatching(/^A model, structure or texture could not be read/) });
      expect(await invoke({ name: 'cancel_export', args: {} }, randomUUID())).toEqual({ error: 'inactive' });
      expect(cancel).not.toHaveBeenCalled();
      await invoke('revoke');
      expect(cancel).toHaveBeenCalledExactlyOnceWith({ taskId });
    } finally {
      for (const dispose of remove) dispose();
    }
  });
});

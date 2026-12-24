import { randomUUID } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { dispatch, registerCommand } from '../../apps/desktop/src/renderer/app/registry';
import { localAnimationCommand } from '../../apps/desktop/src/renderer/app/localAnimation';
import { useClientEdits } from '../../apps/desktop/src/renderer/features/animation/clientEdits';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { useAnimationUi } from '../../apps/desktop/src/renderer/features/animation/uiState';
import { ANIMATION_COMMANDS } from '../../apps/desktop/src/renderer/features/animation/workspace';
import { beginGesture, clearHistory, endGesture, undo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { useTransportStore } from '../../apps/desktop/src/renderer/stores/transportStore';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { AnimationAction } from '../../apps/desktop/src/shared/local-animation';

vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: vi.fn(), requestRender: vi.fn(), setView: vi.fn(), viewChanged: vi.fn() } }));

let connection: string;
const project = useProjectStore.getState;
const doc = () => project().template!.animation!.doc;
const layer = (id: string) => doc().layers.find((l) => l.id === id)!;
const raw = (action: object | string, id = connection) => dispatch('local.animation', { connection: id, action }, { source: 'main' });
const call = (name: string, args: object = {}) => raw(AnimationAction.parse({ name, args }));
const edit = (...operations: object[]) => call('edit_layers', { revision: project().revision, operations });
const grant = async () => {
  const { target } = (await raw('describe')) as { target: string };
  expect(await raw({ grant: target })).toEqual({ ok: true });
};
const keys = (...ts: number[]) => ({ keys: ts.map((t) => ({ t, v: t * 100 })) });

beforeAll(async () => {
  await initI18n('en');
  for (const command of [...ANIMATION_COMMANDS, localAnimationCommand]) registerCommand(command);
});
beforeEach(async () => {
  connection = randomUUID();
  useProjectStore.setState(useProjectStore.getInitialState(), true);
  useAnimationUi.setState(useAnimationUi.getInitialState(), true);
  useClientEdits.setState(useClientEdits.getInitialState(), true);
  const rect = { type: 'rect', width: 100, height: 100 };
  project().reset({ template: sourceFromDoc(draftRef(), AnimationDocSchema.parse({
    ...newAnimationDoc('A', undefined, { blank: true, duration: 4 }),
    layers: [
      { id: 'a', name: 'A', ...rect, props: { x: keys(0, 1, 2), y: keys(0, 1), rotZ: 5 } },
      { id: 'b', name: 'B', ...rect, props: { x: 300, y: 50 } },
      { id: 'comp', name: 'C', type: 'group', composite: true, offset: 1, props: {} },
      { id: 'in', name: 'In', ...rect, parent: 'comp', props: { x: -200 } },
      { id: 'world', name: 'W', type: 'group', composite: true, scene3d: true, camera: { type: 'perspective', fov: 40 }, props: {} },
    ],
  })), name: null, handle: null });
  clearHistory();
  await grant();
});
afterEach(async () => { await raw('revoke'); });

test('T-ANIM-163 一段关键帧换缓动、平移、缩放时间：可以只挑属性和起止，挪不进去时整批不做', async () => {
  expect(await edit({ op: 'setEase', id: 'a', props: ['x'], from: 0.5, ease: 'cubicOut' })).toMatchObject({ ids: [] });
  expect(layer('a').props.x).toMatchObject({ keys: [{ t: 0 }, { t: 1, ease: 'cubicOut' }, { t: 2, ease: 'cubicOut' }] });
  expect(JSON.stringify(layer('a').props.y)).not.toContain('ease');
  await edit({ op: 'shiftKeys', id: 'a', by: 0.5 }, { op: 'scaleKeys', id: 'a', props: ['x'], factor: 0.5 });
  expect((layer('a').props.x as { keys: { t: number }[] }).keys.map((k) => k.t)).toEqual([0.5, 1, 1.5]);
  expect((layer('a').props.y as { keys: { t: number }[] }).keys.map((k) => k.t)).toEqual([0.5, 1.5]);
  const before = doc();
  expect(await edit({ op: 'setKey', id: 'b', prop: 'x', t: 0, v: 1 }, { op: 'shiftKeys', id: 'a', by: 3 })).toMatchObject({ error: 'invalid', issues: [{ path: 'operations.1.by' }] });
  expect(await edit({ op: 'setEase', id: 'b', ease: 'linear' })).toMatchObject({ error: 'invalid', issues: [{ path: 'operations.0.id' }] });
  expect(doc()).toBe(before);
});

test('T-ANIM-166 smoothKeys 把一个图层的几条轨迹一次平滑，一步撤销；没有可平滑的报错', async () => {
  await edit({ op: 'setKey', id: 'a', prop: 'x', t: 2, v: 500 });
  const before = doc();
  expect(await edit({ op: 'smoothKeys', id: 'a' })).toMatchObject({ ids: [] });
  expect(layer('a').props.x).toMatchObject({ keys: [{ t: 0, ease: [0.3333, 0, 0.6667, expect.any(Number)] }, { t: 1, ease: [0.3333, expect.any(Number), 0.6667, 1] }, { t: 2 }] });
  expect(layer('a').props.y).toMatchObject({ keys: [{ ease: [0.3333, 0, 0.6667, 1] }, {}] });
  expect(await edit({ op: 'smoothKeys', id: 'a' })).toMatchObject({ error: 'invalid', issues: [{ path: 'operations.0.id', message: expect.stringMatching(/nothing to smooth/) }] });
  undo();
  expect(doc()).toEqual(before);
  await edit({ op: 'smoothKeys', id: 'a', props: ['x'], from: 1, ends: 'keep' });
  expect(JSON.stringify(layer('a').props.y)).not.toContain('ease');
  expect(layer('a').props.x).toMatchObject({ keys: [{ v: 0 }, { ease: expect.any(Array) }, {}] });
  expect((layer('a').props.x as { keys: object[] }).keys[0]).not.toHaveProperty('ease');
});

test('T-ANIM-166 界面命令：选中的关键帧所在的整条轨道，没选关键帧时是选中图层的全部轨道', async () => {
  useAnimationUi.getState().selectLayers(['a']);
  useAnimationUi.getState().selectKeys([{ layer: 'a', prop: 'y', t: 1 }]);
  expect(await dispatch('animSmoothTracks')).toBe(true);
  expect(JSON.stringify(layer('a').props.y)).toContain('ease');
  expect(JSON.stringify(layer('a').props.x)).not.toContain('ease');
  useAnimationUi.getState().selectLayers(['a']);
  expect(await dispatch('animSmoothTracks', { ends: 'stop' })).toBe(true);
  expect(JSON.stringify(layer('a').props.x)).toContain('ease');
  expect(await dispatch('animSmoothTracks')).toBe(false);
  useAnimationUi.getState().selectLayers(['b']);
  await expect(dispatch('animSmoothTracks')).rejects.toThrow();
});

test('T-ANIM-163 成组、预合成、解组、拆分、对齐、灯光预设，规则和界面一样', async () => {
  const { ids: [group] } = (await edit({ op: 'group', ids: ['a', 'b'], name: 'Pair' })) as { ids: string[] };
  expect(layer(group!)).toMatchObject({ name: 'Pair', type: 'group' });
  expect(layer('a').parent).toBe(group);
  await edit({ op: 'ungroup', id: group! });
  expect(layer('a').parent).toBeUndefined();
  expect(((await edit({ op: 'group', ids: ['b'], composite: true })) as { ids: string[] }).ids).toHaveLength(1);
  undo();
  expect(await edit({ op: 'ungroup', id: 'b' })).toMatchObject({ issues: [{ path: 'operations.0.id', message: 'is not a group' }] });
  expect(await edit({ op: 'group', ids: ['b', 'nope'] })).toMatchObject({ issues: [{ path: 'operations.0.ids.1' }] });

  const { ids: [later] } = (await edit({ op: 'split', ids: ['b'], t: 1.5 })) as { ids: string[] };
  expect([layer('b').to, layer(later!).from]).toEqual([1.5, 1.5]);
  expect(await edit({ op: 'split', ids: ['b'], t: 3 })).toMatchObject({ issues: [{ path: 'operations.0.t' }] });

  await edit({ op: 'align', ids: ['b'], to: 'left' });
  expect(layer('b').props.x).toBe(-910);
  // 整组合成里的图层：t 是它自己的时间，这时外层是 1 秒
  await edit({ op: 'setKey', id: 'in', prop: 'x', t: 0, v: -200 }, { op: 'align', ids: ['in'], to: 'centerX', t: 0 });
  expect(layer('in').props.x).toMatchObject({ keys: [{ t: 0, v: 0 }] });
  expect(await edit({ op: 'align', ids: ['b', 'in'], to: 'left' })).toMatchObject({ error: 'invalid' });

  await edit({ op: 'scenePreset', id: 'world', preset: 'sunset' });
  expect(doc().layers.filter((l) => l.parent === 'world' && l.type === 'light').length).toBeGreaterThan(1);
  expect(await edit({ op: 'scenePreset', id: 'b', preset: 'day' })).toMatchObject({ error: 'invalid' });
  expect(await edit({ op: 'ground', id: 'b' })).toMatchObject({ issues: [{ path: 'operations.0.id' }] });
});

test('T-ANIM-163 读得到用户选中什么、停在哪；替用户选中时不改动画，用户手上正忙就不动', async () => {
  useAnimationUi.getState().selectKeys([{ layer: 'a', prop: 'x', t: 1 }]);
  useTransportStore.setState({ duration: 4 });
  useTransportStore.getState().setTime(0.5);
  const state = await call('get_editor_state');
  expect(state).toEqual({ revision: project().revision, time: 0.5, playing: false, workspace: 'layout', timeline: 'keys', composition: null, selected: ['a'], selectedCount: 1, keys: [{ id: 'a', prop: 'x', t: 1 }], busy: false, canUndo: false });

  const before = project();
  useAnimationUi.setState({ folded: { comp: true, world: true }, inside: 'world' });
  expect(await call('select_layers', { ids: ['in', 'b'], workspace: 'animate', t: 2 })).toEqual({ selectedCount: 2, time: 2 });
  expect(useAnimationUi.getState()).toMatchObject({ layers: ['in', 'b'], inside: null, folded: { world: true } });
  expect(useAnimationUi.getState().folded.comp).toBeUndefined();
  expect([...useClientEdits.getState().flash]).toEqual(['in', 'b']);
  expect(project().template).toBe(before.template);
  expect(project().revision).toBe(before.revision);
  expect(await call('get_editor_state')).toMatchObject({ workspace: 'animate', time: 2 });

  expect(await call('select_layers', { ids: ['nope'] })).toMatchObject({ error: 'invalid', issues: [{ path: 'ids.0' }] });
  expect(await call('select_layers', { ids: ['a'], t: 9 })).toMatchObject({ error: 'invalid', issues: [{ path: 't' }] });
  beginGesture();
  expect(await call('get_editor_state')).toMatchObject({ busy: true });
  expect(await call('select_layers', { ids: ['a'] })).toEqual({ error: 'busy' });
  endGesture();
  expect(useAnimationUi.getState().layers).toEqual(['in', 'b']);
  expect(await raw(AnimationAction.parse({ name: 'get_editor_state', args: {} }), randomUUID())).toEqual({ error: 'inactive' });
});

test('T-ANIM-163 只撤自己的上一步：能接着往前撤，用户改过、换了连接就不撤', async () => {
  const start = doc();
  const undoLast = () => call('undo_last_edit', { revision: project().revision });
  expect(await undoLast()).toMatchObject({ error: 'invalid' });
  await edit({ op: 'update', id: 'b', fields: { name: 'B1' } });
  expect(useClientEdits.getState().steps.at(-1)).toMatchObject({ changed: ['b'], removed: 0 });
  await edit({ op: 'remove', id: 'in' });
  expect(useClientEdits.getState().steps.at(-1)).toMatchObject({ changed: [], removed: 1 });
  expect(await call('get_editor_state')).toMatchObject({ canUndo: true });
  expect(await call('undo_last_edit', { revision: 0 })).toMatchObject({ error: 'conflict' });
  expect(await undoLast()).toEqual({ revision: project().revision });
  expect(await undoLast()).toEqual({ revision: project().revision });
  expect(doc()).toBe(start);

  await edit({ op: 'update', id: 'b', fields: { name: 'B2' } });
  await dispatch('animRenameLayer', { layer: 'a', name: 'Mine' });
  expect(await undoLast()).toMatchObject({ error: 'invalid' });
  expect(await dispatch('animUndoClientEdit').catch(() => false)).toBeFalsy();
  expect(layer('a').name).toBe('Mine');
  // 用户撤掉自己那步之后，又停在客户端的那步上
  undo();
  expect(await call('get_editor_state')).toMatchObject({ canUndo: true });
  await raw('revoke');
  connection = randomUUID();
  await grant();
  expect(await undoLast()).toMatchObject({ error: 'invalid' });
  expect(layer('b').name).toBe('B2');
});

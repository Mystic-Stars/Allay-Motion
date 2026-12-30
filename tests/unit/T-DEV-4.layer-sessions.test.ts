import { randomUUID } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { localAnimationCommand } from '../../apps/desktop/src/renderer/app/localAnimation';
import { dispatch, registerCommand } from '../../apps/desktop/src/renderer/app/registry';
import { hasUnsavedPaint, paintPixels, patchPaint, startPaint, usePaintSession } from '../../apps/desktop/src/renderer/features/animation/paintSession';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { useModelTool } from '../../apps/desktop/src/renderer/features/models/modelTool';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { clearHistory, undoInfo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { AnimationAction } from '../../apps/desktop/src/shared/local-animation';

vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({
  previewEngine: { retry: vi.fn(), setPaint: vi.fn(), paintReady: true,
    paintSource: async () => [{ id: 'skin', width: 64, height: 64, pixels: new Uint8Array(64 * 64 * 4) }] },
}));

const project = useProjectStore.getState;
const connection = randomUUID();
const model = 'a'.repeat(64);
const send = (action: object | string) => dispatch('local.animation', { connection, action }, { source: 'main' });
const call = (name: string, args: object = {}) => send(AnimationAction.parse({ name, args }));
const edit = (...operations: object[]) => call('edit_layers', { revision: project().revision, operations });
const paint = async () => {
  expect(await startPaint('hero', 'skin')).toBe(true);
  paintPixels(0, [[12, 12]]);
  expect(hasUnsavedPaint()).toBe(true);
  return usePaintSession.getState().session;
};

beforeAll(async () => {
  await initI18n('en');
  registerCommand(localAnimationCommand);
});
beforeEach(async () => {
  const doc = AnimationDocSchema.parse({
    ...newAnimationDoc('Demo', undefined, { blank: true, duration: 2 }),
    params: [{ key: 'actor', type: 'skin', label: 'Skin', default: { source: 'default', model: 'wide' } }],
    layers: [
      { id: 'hero', name: 'Hero', type: 'player', skin: { $param: 'actor' }, props: {} },
      { id: 'other', name: 'Other', type: 'player', skin: { source: 'default', model: 'wide' }, props: {} },
      { id: 'prop', name: 'Prop', type: 'model', model, props: {} },
    ],
  });
  project().reset({ template: sourceFromDoc(draftRef(), doc), name: null, handle: null });
  clearHistory();
  const { target } = await send('describe') as { target: string };
  expect(await send({ grant: target })).toEqual({ ok: true });
});
afterEach(async () => {
  usePaintSession.setState({ session: null });
  useModelTool.setState({ session: null });
  await send('revoke');
});

describe('T-DEV-4 客户端与用户同时编辑时保护未完成的图层', () => {
  it('画笔不改工程修订号，新建动画也不能丢掉尚未完成的笔画', async () => {
    const before = project();
    const session = await paint();
    expect(await call('create_animation', { duration: 1 })).toEqual({ error: 'busy' });
    expect(project()).toBe(before);
    expect(usePaintSession.getState().session).toBe(session);
    expect(await call('get_editor_state')).toMatchObject({ busy: true });
    expect(await call('get_animation')).toMatchObject({ revision: before.revision });
  });

  it('整批拒绝移除正在画的图层，另一层可独立修改', async () => {
    const session = await paint();
    const before = project();
    const rename = { op: 'update', id: 'other', fields: { name: 'Other 2' } };
    expect(await edit(rename, { op: 'remove', id: 'hero' })).toEqual({ error: 'busy' });
    expect(project()).toBe(before);
    expect(undoInfo().undo).toBeNull();
    expect(await edit(rename)).toMatchObject({ revision: before.revision + 1 });
    expect(usePaintSession.getState().session).toBe(session);
    expect(hasUnsavedPaint()).toBe(true);
  });

  it('同时修改共用皮肤时保护所有选中的图层，退出后可继续操作', async () => {
    await paint();
    patchPaint({ all: true });
    const remove = { op: 'remove', id: 'other' };
    expect(await edit(remove)).toEqual({ error: 'busy' });
    expect(hasUnsavedPaint()).toBe(true);
    usePaintSession.setState({ session: null });
    expect(await edit(remove)).toMatchObject({ ids: [] });
  });

  it('保护绑定到皮肤的参数和整份文档替换', async () => {
    await paint();
    const { revision } = project();
    const params = [{ key: 'actor', type: 'skin', label: 'Skin', default: { source: 'default', model: 'slim' } }];
    expect(await call('update_animation', { revision, changes: { params } })).toEqual({ error: 'busy' });
    expect(await call('set_animation', { revision, animation: newAnimationDoc('Replace', undefined, { blank: true }) })).toEqual({ error: 'busy' });
    expect(project().revision).toBe(revision);
    expect(hasUnsavedPaint()).toBe(true);
  });

  it('内嵌建模期间保护目标，允许无关图层的改动和只读查询', async () => {
    useModelTool.setState({ session: { layer: 'prop', model, phase: 'ready', error: null } });
    const before = project();
    expect(await call('create_animation', { duration: 1 })).toEqual({ error: 'busy' });
    expect(await edit({ op: 'remove', id: 'prop' })).toEqual({ error: 'busy' });
    expect(await call('get_animation')).toMatchObject({ revision: before.revision });
    expect(await edit({ op: 'remove', id: 'other' })).toMatchObject({ revision: before.revision + 1 });
  });

  it('授权对话框打开期间重开同名动画副本，需要重新确认', async () => {
    await send('revoke');
    const { target } = await send('describe') as { target: string };
    const source = project().template!;
    project().reset({ template: sourceFromDoc(source.ref, source.animation!.doc), name: null, handle: null });
    expect(await send({ grant: target })).toEqual({ error: 'inactive' });
    expect(await call('get_animation')).toEqual({ error: 'inactive' });
    const refreshed = await send('describe') as { target: string };
    expect(await send({ grant: refreshed.target })).toEqual({ ok: true });
  });

  it.each([null, '87c24ee2-7f75-47f0-95b0-9b6bc2201ac4'])('同标识同句柄重开副本仍撤销原授权，普通保存保持授权（%s）', async (handle) => {
    const source = project().template!;
    if (handle) project().markSaved('Demo', handle);
    expect(await call('get_animation')).toHaveProperty('revision');
    project().reset({ template: sourceFromDoc(source.ref, source.animation!.doc), name: 'Recovered', handle, unsaved: true });
    expect(await call('get_animation')).toEqual({ error: 'inactive' });
  });
});

import { randomUUID } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { z } from 'zod';
import { defineCommand, dispatch, registerCommand } from '../../apps/desktop/src/renderer/app/registry';
import { previewEngine } from '../../apps/desktop/src/renderer/features/preview/previewEngine';
import { ANIMATION_COMMANDS } from '../../apps/desktop/src/renderer/features/animation/workspace';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { localAnimationCommand } from '../../apps/desktop/src/renderer/app/localAnimation';
import { clearHistory, isDirty, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import type { LocalAnimationRequest } from '../../apps/desktop/src/shared/local-animation';

vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: vi.fn() } }));
let connection: string;
const invoke = (action: LocalAnimationRequest['action'], id = connection) => dispatch('local.animation', { connection: id, action }, { source: 'main' });
const create = () => invoke({ name: 'create_animation', args: { duration: 1 } });
const shape = { name: 'add_shape', args: { type: 'ellipse' } } as const;
const project = useProjectStore.getState;

beforeAll(async () => {
  await initI18n('en');
  for (const command of [...ANIMATION_COMMANDS, localAnimationCommand]) registerCommand(command);
});
beforeEach(() => {
  connection = randomUUID();
  useProjectStore.setState(useProjectStore.getInitialState(), true);
  clearHistory();
});
afterEach(async () => { await invoke('revoke'); });

describe('T-DEV-4 连接只能控制自己新建的空白动画', () => {
  it('已有未保存改动、已保存文件和已有动画都不授权，不调用放弃对话框', async () => {
    project().setOutput({ ...project().output, width: 640 });
    expect(isDirty(project())).toBe(true);
    expect(await invoke('grant')).toEqual({ error: 'inactive' });
    project().markSaved('local', randomUUID());
    expect(await invoke('grant')).toEqual({ error: 'inactive' });
    project().reset({ template: sourceFromDoc(draftRef(), newAnimationDoc('Local')), name: null, handle: null });
    const before = project();
    expect(await invoke('grant')).toEqual({ error: 'inactive' });
    expect(await create()).toEqual({ error: 'inactive' });
    expect(project()).toBe(before);
  });

  it('新建后不能换连接或第二次新建，断开后保留动画，不能再写', async () => {
    expect(await invoke('grant')).toEqual({ ok: true });
    expect(await create()).toEqual({ ok: true });
    expect(project().template?.animation?.doc).toMatchObject({ layers: [], duration: 1 });
    // 与本机新建一致：空白动画算干净；第一次编辑后算未保存，离开时会走放弃确认
    expect(isDirty(project())).toBe(false);
    expect(await create()).toEqual({ error: 'invalid' });
    expect(await invoke(shape, randomUUID())).toEqual({ error: 'inactive' });
    expect(await invoke(shape)).toEqual({ layer: 'ellipse-1' });
    expect(isDirty(project())).toBe(true);
    expect(await invoke({ name: 'set_keyframe', args: { layer: 'ellipse-1', prop: 'opacity', t: 2, v: 1 } })).toEqual({ error: 'invalid' });
    const before = project();
    await invoke('revoke');
    expect(await invoke(shape)).toEqual({ error: 'inactive' });
    expect(project()).toBe(before);
  });

  it('仅返回本次任务的进度，断开只取消本连接的导出', async () => {
    const taskId = randomUUID();
    const cancel = vi.fn((_input: { taskId: string }) => undefined);
    const input = z.strictObject({ taskId: z.uuid() });
    const remove = [
      registerCommand(defineCommand({ id: 'exportTask.start', titleKey: 'test', effect: 'read', run: () => ({ taskId }) })),
      registerCommand(defineCommand({ id: 'exportTask.get', titleKey: 'test', effect: 'read', input, run: () => ({ status: 'rendering', progress: 0.5, result: { path: 'private' } }) })),
      registerCommand(defineCommand({ id: 'exportTask.cancel', titleKey: 'test', effect: 'read', input, run: cancel })),
    ];
    try {
      await invoke('grant');
      await create();
      Object.defineProperty(previewEngine, 'loadedProjectRevision', { value: project().revision, configurable: true });
      expect(await invoke({ name: 'start_export', args: {} })).toEqual({ ok: true });
      expect(await invoke({ name: 'get_export', args: {} })).toEqual({ status: 'rendering', progress: 0.5 });
      expect(await invoke({ name: 'cancel_export', args: {} }, randomUUID())).toEqual({ error: 'inactive' });
      expect(cancel).not.toHaveBeenCalled();
      await invoke('revoke');
      expect(cancel).toHaveBeenCalledExactlyOnceWith({ taskId });
    } finally {
      for (const dispose of remove) dispose();
    }
  });

  it('授权后尚未新建时的本机改动也会撤权', async () => {
    expect(await invoke('grant')).toEqual({ ok: true });
    project().setOutput({ ...project().output, width: 640 });
    const before = project();
    expect(await create()).toEqual({ error: 'inactive' });
    expect(project()).toBe(before);
  });

  it('新建全程同步：只提交一次空白文档，不经示例图层；并发撤权或换工程时不覆盖工程', async () => {
    const seen: ReturnType<typeof project>[] = [];
    const stop = useProjectStore.subscribe((state) => { seen.push(state); });
    try {
      // 撤权与新建在同一轮排队：撤权先到，新建不能在之后覆盖工程
      expect(await invoke('grant')).toEqual({ ok: true });
      const before = project();
      const [revoked, created] = await Promise.all([invoke('revoke'), create()]);
      expect([revoked, created]).toEqual([{ ok: true }, { error: 'inactive' }]);
      expect(project()).toBe(before);
      expect(seen).toEqual([]);

      // 授权后另一处换了工程（例如放弃对话框间隔里打开别的文件），新建同样不写
      expect(await invoke('grant')).toEqual({ ok: true });
      project().reset({ template: sourceFromDoc(draftRef(), newAnimationDoc('Other')), name: null, handle: null });
      const other = project();
      seen.length = 0;
      expect(await create()).toEqual({ error: 'inactive' });
      expect(project()).toBe(other);
      expect(seen).toEqual([]);

      // 干净工程上的正常新建：恰好一次 reset，修订号只加一，中途没有任何带示例图层的状态
      useProjectStore.setState(useProjectStore.getInitialState(), true);
      clearHistory();
      expect(await invoke('grant')).toEqual({ ok: true });
      const start = project().revision;
      seen.length = 0;
      vi.mocked(previewEngine.retry).mockClear();
      expect(await create()).toEqual({ ok: true });
      expect(seen).toHaveLength(1);
      expect(seen[0]!.template?.animation?.doc).toMatchObject({ layers: [], duration: 1 });
      expect(project().revision).toBe(start + 1);
      expect(previewEngine.retry).toHaveBeenCalledOnce();
      expect(await invoke(shape)).toEqual({ layer: 'ellipse-1' });
    } finally {
      stop();
    }
  });

  it.each(['撤权', '换工程'])('新建已发起但还没收到回复时立即%s，不会在之后补写工程', async (change) => {
    expect(await invoke('grant')).toEqual({ ok: true });
    const pending = create();
    // 故意不 await，让本机操作落在旧版等待 confirmDiscard 的间隔内。
    const submitted = project();
    const revoke = change === '撤权' ? invoke('revoke') : undefined;
    if (change === '换工程') {
      project().reset({ template: sourceFromDoc(draftRef(), newAnimationDoc('Other')), name: null, handle: null });
    }
    const local = project();
    const writes = vi.fn();
    const stop = useProjectStore.subscribe(writes);
    try {
      const result = await pending;
      if (revoke) expect(await revoke).toEqual({ ok: true });
      expect(writes).not.toHaveBeenCalled();
      expect(project()).toBe(local);
      expect(submitted.template?.animation?.doc).toMatchObject({ layers: [], duration: 1 });
      expect(result).toEqual({ ok: true });
      expect(await invoke(shape)).toEqual({ error: 'inactive' });
    } finally {
      stop();
    }
  });

  it('切换到不同工程，甚至恢复原始状态对象也不恢复授权', async () => {
    await invoke('grant');
    expect(await create()).toEqual({ ok: true });
    const owned = project();
    project().reset({ template: sourceFromDoc(draftRef(), newAnimationDoc('Other')), name: null, handle: null });
    expect(await invoke(shape)).toEqual({ error: 'inactive' });
    useProjectStore.setState(owned, true);
    expect(await invoke(shape)).toEqual({ error: 'inactive' });
  });
});

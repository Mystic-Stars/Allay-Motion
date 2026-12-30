import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { ProjectDataSchema, type ProjectRecoverResult } from '../../apps/desktop/src/shared/project';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { restoreRecovery } from '../../apps/desktop/src/renderer/features/project/actions';
import { startRecovery, useRecoveryStatus } from '../../apps/desktop/src/renderer/features/project/recovery';
import { useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';

const choose = vi.hoisted(() => vi.fn());
vi.mock('../../apps/desktop/src/renderer/features/project/confirm', () => ({ askChoice: choose }));
vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: vi.fn() } }));
vi.mock('../../apps/desktop/src/renderer/stores/noticeStore', () => ({ notify: vi.fn() }));

const project = useProjectStore.getState;
const initial = sourceFromDoc(draftRef(), newAnimationDoc('Working'));
const id = crypto.randomUUID();
const data = ProjectDataSchema.parse({
  name: 'Middle', template: draftRef(), animation: newAnimationDoc('Middle'), params: {},
  output: { width: 320, height: 180, fps: 30 }, export: { preset: 'png-sequence', quality: 'draft', shutterAngle: 0 },
  preview: { background: 'checker' }, resourceHint: [],
});
const result: ProjectRecoverResult = { ok: true, handle: null, name: 'Middle', data, missingFiles: [], missingSkins: [], missingVideos: [] };
const read = vi.fn<() => Promise<ProjectRecoverResult>>();
const discard = vi.fn<() => Promise<boolean>>();
const write = vi.fn<() => Promise<void>>();
let stop: () => void;

beforeAll(() => initI18n('en'));
beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  read.mockResolvedValue(result);
  discard.mockResolvedValue(true);
  write.mockResolvedValue(undefined);
  vi.stubGlobal('window', { allay: {
    project: { restoreRecovery: read, discardRecovery: discard, writeRecovery: write },
    window: { setUnsaved: async () => undefined }, settings: { set: async () => undefined },
    templates: { list: async () => [] },
  } });
  project().reset({ template: initial, name: 'Working', handle: null });
  stop = startRecovery();
});
afterEach(async () => {
  stop();
  await vi.runAllTimersAsync();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('T-ARC-10 按编号恢复草稿', () => {
  it('写入当前副本并收到成功回执后才清理所选记录', async () => {
    let finish!: () => void;
    write.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    const pending = restoreRecovery(id);
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledExactlyOnceWith(id);
    expect(write).toHaveBeenCalledExactlyOnceWith(null, expect.objectContaining({ name: 'Middle', animation: data.animation }));
    expect(discard).not.toHaveBeenCalled();
    finish();
    expect(await pending).toBe(true);
    expect(discard).toHaveBeenCalledExactlyOnceWith(id);
  });

  it('确认时取消不丢当前改动，旧模板不可用时连确认都不弹', async () => {
    project().setOutput({ width: 640, height: 360, fps: 30 });
    choose.mockResolvedValueOnce(null);
    expect(await restoreRecovery(id)).toBe(false);
    expect(choose).toHaveBeenCalledTimes(1);
    read.mockResolvedValueOnce({ ...result, ok: true, data: { ...data, animation: undefined } });
    expect(await restoreRecovery(id)).toBe(false);
    expect(choose).toHaveBeenCalledTimes(1);
    expect(project().name).toBe('Working');
    expect(project().output.width).toBe(640);
    expect(discard).not.toHaveBeenCalled();
  });

  it('读取结果迟到时不能覆盖后来打开的工程', async () => {
    const pending = restoreRecovery(id);
    project().reset({ template: initial, name: 'New', handle: null });
    expect(await pending).toBe(false);
    expect(project().name).toBe('New');
    expect(discard).not.toHaveBeenCalled();
  });

  it('新的恢复文件写入失败，已打开的工程保持未保存，原恢复记录不删除', async () => {
    write.mockRejectedValueOnce(new Error('disk full'));
    expect(await restoreRecovery(id)).toBe(true);
    expect(project().name).toBe('Middle');
    expect(project().revision).not.toBe(project().savedRevision);
    expect(useRecoveryStatus.getState().failed).toBe(true);
    expect(discard).not.toHaveBeenCalled();
  });

  it('收到成功回执前又切换工程时保留所选记录', async () => {
    write.mockImplementationOnce(async () => { project().reset({ template: initial, name: 'New', handle: null }); });
    await restoreRecovery(id);
    expect(project().name).toBe('New');
    expect(discard).not.toHaveBeenCalled();
  });
});

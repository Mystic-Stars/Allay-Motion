// 对话框等候、导入、读取模板每一步都可能跨过另一次编辑，不能替换那份更新的稿件。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArchiveResult } from '../../apps/desktop/src/shared/project-archive';
import { ProjectDataSchema } from '../../apps/desktop/src/shared/project';
import { openArchiveCopy } from '../../apps/desktop/src/renderer/features/project/archiveActions';

const fixture = vi.hoisted(() => ({
  state: { epoch: 1, revision: 1 },
  ui: { dialog: 'projectArchive' },
  archive: vi.fn<() => Promise<ArchiveResult>>(),
  confirm: vi.fn<() => Promise<boolean>>(),
  apply: vi.fn<(result: unknown, unsaved: boolean, current: () => boolean) => Promise<boolean>>(),
}));
vi.mock('../../apps/desktop/src/renderer/stores/projectStore', () => ({ useProjectStore: { getState: () => fixture.state } }));
vi.mock('../../apps/desktop/src/renderer/stores/uiStore', () => ({ useUiStore: { getState: () => fixture.ui } }));
vi.mock('../../apps/desktop/src/renderer/features/project/actions', () => ({ confirmDiscard: fixture.confirm, applyOpened: fixture.apply }));

const result: ArchiveResult = { status: 'restored', count: 1, data: ProjectDataSchema.parse({
  name: 'Copy', template: { id: 'user.test.demo', version: '1.0.0' }, output: { width: 640, height: 360, fps: 30 },
  export: { preset: 'prores4444', quality: 'standard', shutterAngle: 180 }, preview: { background: 'checker' }, params: {}, resourceHint: [],
}) };

describe('T-ARC-PACK-18 等待期间保护新编辑', () => {
  beforeEach(() => {
    fixture.state = { epoch: 1, revision: 3 };
    fixture.ui.dialog = 'projectArchive';
    fixture.confirm.mockResolvedValue(true);
    fixture.archive.mockResolvedValue(result);
    fixture.apply.mockImplementation(async (_result, _unsaved, current) => current());
    vi.stubGlobal('window', { allay: { project: { archive: fixture.archive } } });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  });

  it('确认期间换工程就不发导入请求', async () => {
    fixture.confirm.mockImplementationOnce(async () => { fixture.state.epoch++; return true; });
    expect(await openArchiveCopy('x')).toEqual({ status: 'error', error: 'changed' });
    expect(fixture.archive).not.toHaveBeenCalled();
  });

  it('导入期间修改工程，返回不能清掉新内容', async () => {
    fixture.archive.mockImplementationOnce(async () => { fixture.state.revision++; return result; });
    expect(await openArchiveCopy('x')).toEqual({ status: 'error', error: 'changed' });
    expect(fixture.apply).not.toHaveBeenCalled();
  });

  it('最后一次检查发现偏离或关闭窗口时停止替换', async () => {
    fixture.apply.mockImplementationOnce(async (_r, _u, current) => { fixture.ui.dialog = ''; return current(); });
    expect(await openArchiveCopy('x')).toEqual({ status: 'error', error: 'changed' });
  });

  it('成功时没有任何原稿句柄，必须作为未保存副本打开', async () => {
    expect(await openArchiveCopy('x')).toEqual(result);
    expect(fixture.apply).toHaveBeenCalledWith(expect.objectContaining({ handle: null, name: 'Copy' }), true, expect.any(Function));
  });
});

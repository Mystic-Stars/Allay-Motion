import { randomUUID } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { localAnimationCommand } from '../../apps/desktop/src/renderer/app/localAnimation';
import { dispatch, registerCommand } from '../../apps/desktop/src/renderer/app/registry';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { inspectProjectMedia } from '../../apps/desktop/src/renderer/features/project/media';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { clearHistory, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { useResourceStore } from '../../apps/desktop/src/renderer/stores/resourceStore';
import { useTransportStore } from '../../apps/desktop/src/renderer/stores/transportStore';
import { useUiStore } from '../../apps/desktop/src/renderer/stores/uiStore';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { AnimationAction, AnimationResult, AnimationReviewPage, AnimationTarget, type LocalAnimationRequest } from '../../apps/desktop/src/shared/local-animation';
import { ServiceTool } from '../../apps/desktop/src/shared/service-activity';

vi.mock('../../apps/desktop/src/renderer/features/project/media', () => ({ inspectProjectMedia: vi.fn(async () => []) }));
vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: vi.fn(), requestRender: vi.fn() } }));

let connection: string;
const project = useProjectStore.getState;
const invoke = (action: LocalAnimationRequest['action'], id = connection) => dispatch('local.animation', { connection: id, action }, { source: 'main' });
const review = (args: Extract<AnimationAction, { name: 'review_animation' }>['args'] = {}) => invoke({ name: 'review_animation', args });
const open = (extra: object = {}) => {
  const doc = AnimationDocSchema.parse({
    ...newAnimationDoc('Private project', undefined, { blank: true, duration: 2 }),
    layers: [
      { type: 'player', id: 'a', name: 'Private one', props: { x: 5000 } },
      { type: 'player', id: 'b', name: 'Private two', from: 0.5, props: { x: -5000 } },
    ],
    ...extra,
  });
  project().reset({ template: sourceFromDoc(draftRef(), doc), name: null, handle: null });
  clearHistory();
};
const grant = async () => {
  const { target } = AnimationTarget.parse(await invoke('describe'));
  expect(await invoke({ grant: target })).toEqual({ ok: true });
};
function holdMedia() {
  let finish = () => {};
  vi.mocked(inspectProjectMedia).mockImplementationOnce(() => new Promise((resolve) => {
    finish = () => resolve([]);
  }));
  const pending = review();
  expect(inspectProjectMedia).toHaveBeenCalledOnce();
  return { pending, finish };
}

beforeAll(async () => {
  await initI18n('en');
  registerCommand(localAnimationCommand);
});
beforeEach(() => {
  connection = randomUUID();
  useProjectStore.setState(useProjectStore.getInitialState(), true);
  useResourceStore.setState(useResourceStore.getInitialState(), true);
  vi.mocked(inspectProjectMedia).mockReset().mockResolvedValue([]);
  open();
});
afterEach(async () => {
  vi.useRealTimers();
  await invoke('revoke');
});

describe('T-MCP-REVIEW 授权范围内的动画质量检查', () => {
  it('没有当前授权、修订号不匹配或输入越界时不查素材，拒绝写入参数与未知字段', async () => {
    expect(ServiceTool.parse('review_animation')).toBe('review_animation');
    expect(await review()).toEqual({ error: 'inactive' });
    await grant();
    expect(await invoke({ name: 'review_animation', args: {} }, randomUUID())).toEqual({ error: 'inactive' });
    const revision = project().revision;
    expect(await review({ revision: revision + 1 })).toEqual({ error: 'conflict', revision });
    for (const args of [{ apply: true }, { path: 'private' }, { limit: 0 }, { limit: 101 }, { offset: -2 }, { offset: 1.5 }]) {
      expect(AnimationAction.safeParse({ name: 'review_animation', args }).success).toBe(false);
    }
    expect(inspectProjectMedia).not.toHaveBeenCalled();
  });

  it('按主时间轴分页，保留位置和可信度，绝不回传名称、文件或执行修正', async () => {
    await grant();
    const state = project(), transport = useTransportStore.getState(), ui = useUiStore.getState();
    const { revision } = state;
    const first = AnimationReviewPage.parse(await review({ limit: 1 }));
    const second = AnimationReviewPage.parse(await review({ revision, offset: 1, limit: 1 }));
    expect(first).toMatchObject({ revision, total: 2, issues: [{ index: 0, code: 'outside', at: 0, layer: 'a', verified: false }] });
    expect(second).toMatchObject({ revision, total: 2, issues: [{ index: 1, code: 'outside', at: 0.5, layer: 'b', verified: false }] });
    expect(await review({ offset: 2 })).toMatchObject({ revision, total: 2, issues: [] });
    const all = AnimationReviewPage.parse(await review());
    expect(all.issues).toEqual([...first.issues, ...second.issues]);
    expect(JSON.stringify(all)).not.toContain('Private');
    for (const leaked of [{ ...all, title: 'Private' }, { ...all, issues: [{ ...all.issues[0], repair: { at: 1 } }] }]) {
      expect(AnimationResult.safeParse(leaked).success).toBe(false);
    }
    expect(project()).toBe(state);
    expect(useTransportStore.getState()).toBe(transport);
    expect(useUiStore.getState()).toBe(ui);
    expect(useProjectStore.temporal.getState().pastStates).toHaveLength(0);
  });

  it('脚本动画不执行脚本，素材查询失败只说明检查不完整', async () => {
    open({ script: { code: 'onFrame(() => {}); // Private script' } });
    vi.mocked(inspectProjectMedia).mockRejectedValueOnce(new Error('Private path'));
    await grant();
    const result = await review();
    expect(result).toMatchObject({ skippedScript: true, partialMedia: true, samples: 0 });
    expect(JSON.stringify(result)).not.toContain('Private');
  });

  it('全片检查超过默认页长时保留总数和后续页的全局序号', async () => {
    open({ layers: Array.from({ length: 101 }, (_, i) => ({
      id: 'p' + i, type: 'text', text: 'Private', name: 'Private', props: { x: 5000 },
    })) });
    await grant();
    const first = AnimationReviewPage.parse(await review());
    expect(first.total).toBe(101);
    expect(first.issues).toHaveLength(100);
    expect(first.issues.at(-1)?.index).toBe(99);
    expect(await review({ offset: 100, revision: first.revision })).toMatchObject({ total: 101, issues: [{ index: 100 }] });
  });

  it.each(['revoke', 'switch', 'edit', 'resource'] as const)('素材未返回时 %s 立即中止，迟到的结果无效', async (reason) => {
    await grant();
    const { pending, finish } = holdMedia();
    expect(await review()).toEqual({ error: 'busy' });
    if (reason === 'revoke') await invoke('revoke');
    if (reason === 'switch') open();
    if (reason === 'edit') project().setOutput({ ...project().output, width: 640 });
    if (reason === 'resource') useResourceStore.getState().replace({
      detecting: false, stamp: 'next', hasAssets: false, layers: [], brokenPacks: [], download: { status: 'idle' },
      vanilla: { consent: false, enabled: false, local: null, cached: null, active: null, problem: null, baseId: null, baseVersion: null, missingSources: [] },
    });
    const revoked = reason === 'revoke' || reason === 'switch';
    expect(await pending).toEqual(revoked ? { error: 'inactive' } : { error: 'conflict', revision: project().revision });
    finish();
    if (revoked) await grant();
    expect(await review()).toMatchObject({ revision: project().revision });
  });

  it('单次素材查询无回音也在命令超时前结束，随后可重试', async () => {
    await grant();
    vi.useFakeTimers();
    const { pending, finish } = holdMedia();
    await vi.advanceTimersByTimeAsync(45_000);
    expect(await pending).toEqual({ error: 'timeout' });
    finish();
    vi.useRealTimers();
    expect(await review()).toMatchObject({ revision: project().revision, total: 2 });
  });
});

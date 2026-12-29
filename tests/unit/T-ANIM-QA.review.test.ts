import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { dispatch, registerCommand } from '../../apps/desktop/src/renderer/app/registry';
import type { BakedBlock } from '../../packages/assets/src';
import { changeDecision, declined, reviewOutcome } from '../../apps/desktop/src/renderer/features/animation/qualityDecisions';
import { compareCut, locateIssue, renderQualityNotes, repairIssue, runReview, safeQualityResult } from '../../apps/desktop/src/renderer/features/animation/qualityReview';
import { useShotMonitor } from '../../apps/desktop/src/renderer/features/animation/shotMonitorState';
import { loadGroundBlocks } from '../../apps/desktop/src/renderer/features/animation/groundBlocks';
import { easeEval } from '../../apps/desktop/src/renderer/features/animation/easeEval';
import { draftRef, setAnimationText, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { useAnimationUi } from '../../apps/desktop/src/renderer/features/animation/uiState';
import { ANIMATION_COMMANDS } from '../../apps/desktop/src/renderer/features/animation/workspace';
import { inspectProjectMedia } from '../../apps/desktop/src/renderer/features/project/media';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { beginGesture, clearHistory, endGesture, undo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { currentStamp } from '../../apps/desktop/src/renderer/stores/resourceStore';
import { useTransportStore } from '../../apps/desktop/src/renderer/stores/transportStore';
import { useUiStore } from '../../apps/desktop/src/renderer/stores/uiStore';
import { eventCues } from '../../apps/desktop/src/shared/animation/event-cues';
import { propValue } from '../../apps/desktop/src/shared/animation/edit';
import { blockGround, blockGroundKey } from '../../apps/desktop/src/shared/animation/ground';
import { resolveShared } from '../../apps/desktop/src/shared/animation/resolve';
import { defaultDuel } from '../../apps/desktop/src/shared/animation/event-plan';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { AnimationResult } from '../../apps/desktop/src/shared/local-animation';

vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: vi.fn(), setView: vi.fn(), requestRender: vi.fn(), viewChanged: vi.fn() } }));
vi.mock('../../apps/desktop/src/renderer/features/project/media', () => ({ inspectProjectMedia: vi.fn(async () => []) }));
vi.mock('../../apps/desktop/src/renderer/features/animation/groundBlocks', () => ({ loadGroundBlocks: vi.fn(async () => {}) }));

const project = useProjectStore.getState;
const doc = () => project().template!.animation!.doc;
const source = () => ({ doc: doc(), output: project().output, revision: project().revision, stamp: currentStamp() });
const review = () => runReview(source(), { from: 0, to: 2 }, () => true, () => {});
const open = (layers: object[], extra: object = {}) => {
  const data = AnimationDocSchema.parse({ ...newAnimationDoc('A private title', undefined, { blank: true }), layers, ...extra });
  project().reset({ template: sourceFromDoc(draftRef(), data), name: null, handle: null });
  clearHistory();
};
const player = { type: 'player', id: 'hero', name: 'A private name', props: { x: 2000 } };
beforeAll(async () => {
  await initI18n('en');
  for (const cmd of ANIMATION_COMMANDS) registerCommand(cmd);
});
beforeEach(() => {
  useProjectStore.setState(useProjectStore.getInitialState(), true);
  useTransportStore.setState({ duration: 2, playing: true });
  useAnimationUi.setState(useAnimationUi.getInitialState(), true);
  vi.mocked(inspectProjectMedia).mockClear();
  open([player]);
});

describe('T-ANIM-QA 检查面板与现有接口', () => {
  it('闪切定位可对照原机位，主画布停在中间机位第一刻，分镜和撤销记录不变', async () => {
    open([{
      id: 'set', type: 'group', composite: true, scene3d: true, name: 'Scene', camera: { type: 'perspective', fov: 50 },
      shots: { main: 'A', cameras: [{ id: 'b', name: 'B', camera: { type: 'perspective', fov: 30 } }],
        cuts: [{ camera: 'main', t: 0 }, { camera: 'b', t: 1 }, { camera: 'main', t: 1.02 }] },
    }]);
    const value = project();
    const result = (await review())!;
    expect(compareCut(result, result.report.issues[0]!)).toBe(true);
    expect(useShotMonitor.getState().target).toEqual({ scene: 'set', camera: 'main' });
    expect(useTransportStore.getState().time).toBe(1);
    expect(useAnimationUi.getState().layer).toBe('set');
    expect(project()).toBe(value);
    expect(useProjectStore.temporal.getState().pastStates).toHaveLength(0);
  });
  it('打开时暂停，定位到图层及主时间，展开祖先并保留工程与撤销历史', async () => {
    open([{ id: 'group', type: 'group', name: 'G', composite: true, offset: 0.5, length: 1 }, { ...player, parent: 'group' }]);
    const before = project();
    useAnimationUi.setState({ folded: { group: true }, inside: 'group' });
    await dispatch('animQualityCheck');
    expect(useUiStore.getState().dialog).toBe('quality');
    expect(useTransportStore.getState().playing).toBe(false);
    const result = (await review())!;
    expect(locateIssue(result, result.report.issues[0]!)).toBe(true);
    expect(useAnimationUi.getState()).toMatchObject({ folded: {}, layer: 'hero', inside: null });
    expect(useTransportStore.getState().time).toBe(0.5);
    const end = result.report.issues[0]!.until;
    expect(locateIssue(result, result.report.issues[0]!, false, 'end')).toBe(true);
    expect(useTransportStore.getState().time).toBe(end);
    expect(project()).toBe(before);
    expect(useProjectStore.temporal.getState().pastStates).toHaveLength(0);
  });

  it('音效修正仅移动同 ID 的片段并自动复核，拒绝开着的无效代码、过时结果和拖动期间的修改', async () => {
    const plan = defaultDuel(0);
    const event = { type: 'group', id: 'event-1', name: 'Event', eventSequence: { version: 1, language: 'en', aspect: 1, plan } };
    const sounds = eventCues(plan).filter((c) => c.sound).map((c) => ({ id: 'event-1-' + c.key, at: c.at, sound: c.sound, rate: c.rate, gain: c.gain }));
    const at = sounds[0]!.at;
    const markers = sounds.map((s) => ({ id: s.id, t: s.at }));
    sounds[0]!.at = 1;
    open([event], { sounds, markers });
    const before = doc();
    const result = (await review())!;
    const offset = result.report.issues[0]!;
    expect(locateIssue(result, offset)).toBe(true);
    expect(useAnimationUi.getState().sound).toBe(sounds[0]!.id);
    expect(useTransportStore.getState().time).toBe(at);
    expect(locateIssue(result, offset, false, 'sound')).toBe(true);
    expect(useTransportStore.getState().time).toBe(1);
    beginGesture();
    expect(await repairIssue(result, offset)).toBe(false);
    endGesture();
    expect(await repairIssue(result, offset)).toBe(true);
    expect(doc().sounds[0]).toEqual({ ...sounds[0], at });
    const after = (await review())!;
    expect(after.report.issues).toEqual([]);
    expect(reviewOutcome({ before: result, issue: offset }, after)).toBe('aligned');
    expect(await repairIssue(result, offset)).toBe(false);
    expect(useProjectStore.temporal.getState().pastStates).toHaveLength(1);
    undo();
    expect(doc()).toBe(before);
    setAnimationText('{');
    const pending = (await review())!;
    expect(await repairIssue(pending, pending.report.issues[0]!)).toBe(false);
    expect(project().template?.animation?.text).toBe('{');
  });

  it('拒绝和恢复单项不改工程，接受另一项并复查后仍保留之前拒绝的建议', async () => {
    const plan = { ...defaultDuel(0), markers: false };
    const group = { type: 'group', id: 'event-1', name: 'Event', eventSequence: { version: 1, language: 'en', aspect: 1, plan } };
    const sounds = eventCues(plan).filter((c) => c.sound).map((c, i) => ({ id: 'event-1-' + c.key, at: c.at + (i < 2 ? 0.1 : 0), sound: c.sound }));
    open([group], { sounds });
    const before = project();
    const first = (await review())!;
    const [a, b] = first.report.issues;
    changeDecision(first, a!, true);
    expect(await repairIssue(first, a!)).toBe(false);
    expect(declined(first, a!)).toBe(true);
    expect(declined(first, b!)).toBe(false);
    expect(project()).toBe(before);
    expect(useProjectStore.temporal.getState().pastStates).toHaveLength(0);
    const rerun = (await review())!;
    expect(declined(rerun, rerun.report.issues[0]!)).toBe(true);
    expect(await repairIssue(rerun, rerun.report.issues[1]!)).toBe(true);
    const updated = (await review())!;
    expect(updated.report.issues.map((i) => i.sound)).toEqual([a!.sound]);
    expect(declined(updated, updated.report.issues[0]!)).toBe(true);
    changeDecision(updated, updated.report.issues[0]!, false);
    expect(declined(updated, updated.report.issues[0]!)).toBe(false);
    expect(useProjectStore.temporal.getState().pastStates).toHaveLength(1);
    expect(await repairIssue(updated, updated.report.issues[0]!)).toBe(true);
    expect((await review())!.report.issues).toEqual([]);
  });

  it('局部踩实的渐变不越过检查边界，复查只确认目标轨道，区间外的滑动仍能发现', async () => {
    open([{ ...player, action: 'walk', size: 100, props: { x: { keys: [{ t: 0, v: 0 }, { t: 4, v: 1000 }] } } }], { duration: 4 });
    const range = { from: 1, to: 2 };
    const next = () => runReview(source(), range, () => true, () => {});
    const before = (await next())!;
    const issue = before.report.issues[0]!;
    expect(issue.repair).toMatchObject({ type: 'plant', affected: range });
    expect(await repairIssue(before, issue)).toBe(true);
    const role = resolveShared(doc()).layers[0]!;
    for (const prop of ['leftFootIk', 'rightFootIk'] as const) {
      expect(propValue(role, prop, 0.99, easeEval)).toBe(0);
      expect(propValue(role, prop, 1.5, easeEval)).toBe(1);
      expect(propValue(role, prop, 2.01, easeEval)).toBe(0);
    }
    const after = (await next())!;
    expect(reviewOutcome({ before, issue }, after)).toBe('targets');
    expect(after.report.uncheckedFeet).toBe(1);
    const full = (await runReview(source(), { from: 0, to: 4 }, () => true, () => {}))!;
    expect(full.report.issues.some((i) => i.code === 'slide' && i.at > 2)).toBe(true);
    expect(reviewOutcome({ before, issue }, full)).toBe('unchecked');
    expect(safeQualityResult(after).limited).toBe(true);
  });

  it('静态落地只有重查时两脚确实有地表才报告已落地，表面变化或证据缺失时不误报成功', async () => {
    const quad = { dir: 'up', pos: [0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0] };
    const block = { parts: [{ choices: [{ weight: 1, quads: [quad] }] }], fluid: null } as unknown as BakedBlock;
    const bake: typeof loadGroundBlocks = async (states, into) => { for (const s of states) into.set(blockGroundKey(s), blockGround(s, block)); };
    vi.mocked(loadGroundBlocks).mockImplementationOnce(bake).mockImplementationOnce(bake);
    open([
      { id: 'set', name: 'Set', type: 'group', composite: true, scene3d: true },
      { ...player, props: {}, parent: 'set', size: 100 },
      { id: 'floor', name: 'Floor', type: 'block', block: 'minecraft:stone', size: 100, parent: 'set', props: { y: -200 } },
    ]);
    const before = (await review())!;
    const issue = before.report.issues[0]!;
    expect(issue.repair).toMatchObject({ type: 'ground', y: -50 });
    expect(await repairIssue(before, issue)).toBe(true);
    const after = (await review())!;
    expect(reviewOutcome({ before, issue }, after)).toBe('grounded');
    expect(reviewOutcome({ before, issue }, { ...after, report: before.report })).toBe('remains');
    const noSurface = (await review())!;
    expect(noSurface.partialGround).toBe(true);
    expect(reviewOutcome({ before, issue }, noSurface)).toBe('unchecked');
  });

  it('结构化质量报告只按白名单返回零基页码和实际图层编号。人工拒绝、本机素材编号、私有文字和修正参数不外送', async () => {
    vi.mocked(inspectProjectMedia).mockResolvedValueOnce([{
      kind: 'skin', id: 'private-key', name: 'private-name', status: 'missing', uses: [{ layerId: 'hero', label: 'private-use' }],
    }]);
    const result = (await review())!;
    changeDecision(result, result.report.issues[0]!, true);
    const first = safeQualityResult(result, 1, 0);
    expect(first.total).toBe(2);
    expect(first.issues).toEqual([{ index: 0, code: 'missing', at: 0, layer: 'hero', verified: true }]);
    expect(safeQualityResult(result, 1, 1).issues).toMatchObject([{ index: 1, code: 'outside', layer: 'hero', verified: false }]);
    expect(safeQualityResult(result, 1, 2).issues).toEqual([]);
    expect(JSON.stringify(safeQualityResult(result))).not.toMatch(/private|declined|repair|"media"/i);
    expect(safeQualityResult({ ...result, report: { ...result.report, issues: [
      { code: 'float', at: 0, layer: 'unknown', other: 'private', sound: 'private', amount: Number.NaN },
      { code: 'offset', at: 301 }, { code: 'slide', at: Number.NaN },
    ] } }).issues).toEqual([{ index: 0, code: 'float', at: 0, verified: false }]);
  });

  it('踩实仅生成普通 IK 轨，复核不再报告滑步并且一步可撤销', async () => {
    open([{ ...player, action: 'walk', size: 100, props: { x: { keys: [{ t: 0, v: 0 }, { t: 2, v: 600 }] } } }]);
    const before = doc();
    const result = (await review())!;
    expect(await repairIssue(result, result.report.issues[0]!)).toBe(true);
    expect(doc().layers[0]).toMatchObject({ ik: { leftFoot: {}, rightFoot: {}, settle: true }, props: { x: before.layers[0]!.props.x } });
    expect((await review())?.report.issues).toEqual([]);
    undo();
    expect(doc()).toBe(before);
  });

  it('换工程、取消扫描和晚到的素材结果都不能继续使用旧快照', async () => {
    const result = (await review())!;
    const pending = review();
    open([{ ...player, props: {} }]);
    expect(await pending).toBeNull();
    expect(locateIssue(result, result.report.issues[0]!)).toBe(false);
    expect(await runReview(source(), { from: 0, to: 2 }, () => false, () => {})).toBeNull();
  });

  it('授权取帧附带限量的纯文本提示，撤权时停止，也不向本机素材库发起查询', async () => {
    const notes = await renderQualityNotes(doc(), project().output, [1], 1, () => true);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(/Estimate.*hero.*outside/);
    expect(notes[0]).not.toContain('private');
    expect(AnimationResult.safeParse({ revision: project().revision, width: 64, height: 36, notes, frames: [{ t: 1, mimeType: 'image/png', data: 'AAAA' }] }).success).toBe(true);
    expect(await renderQualityNotes(doc(), project().output, [1], 20, () => false)).toEqual([]);
    expect(await renderQualityNotes(doc(), project().output, [1], 0, () => true)).toEqual([]);
    expect(inspectProjectMedia).not.toHaveBeenCalled();
  });
});

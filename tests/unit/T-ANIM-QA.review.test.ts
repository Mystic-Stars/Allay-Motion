import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { dispatch, registerCommand } from '../../apps/desktop/src/renderer/app/registry';
import { locateIssue, renderQualityNotes, repairIssue, runReview } from '../../apps/desktop/src/renderer/features/animation/qualityReview';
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
import { defaultDuel } from '../../apps/desktop/src/shared/animation/event-plan';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { AnimationResult } from '../../apps/desktop/src/shared/local-animation';

vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: vi.fn(), setView: vi.fn(), requestRender: vi.fn(), viewChanged: vi.fn() } }));
vi.mock('../../apps/desktop/src/renderer/features/project/media', () => ({ inspectProjectMedia: vi.fn(async () => []) }));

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
    beginGesture();
    expect(await repairIssue(result, offset)).toBe(false);
    endGesture();
    expect(await repairIssue(result, offset)).toBe(true);
    expect(doc().sounds[0]).toEqual({ ...sounds[0], at });
    expect((await review())?.report.issues).toEqual([]);
    expect(await repairIssue(result, offset)).toBe(false);
    expect(useProjectStore.temporal.getState().pastStates).toHaveLength(1);
    undo();
    expect(doc()).toBe(before);
    setAnimationText('{');
    const pending = (await review())!;
    expect(await repairIssue(pending, pending.report.issues[0]!)).toBe(false);
    expect(project().template?.animation?.text).toBe('{');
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

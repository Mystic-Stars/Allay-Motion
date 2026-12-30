import { beforeEach, describe, expect, it } from 'vitest';
import { commitSpeechEdit } from '../../apps/desktop/src/renderer/features/animation/speech/actions';
import { keepVoice, voiceAt } from '../../apps/desktop/src/renderer/features/animation/speech/voiceSelection';
import { draftRef, editDoc, setAnimationText, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { clearHistory, historyList, projectRevision, redo, undo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { addCaptions, editCaptions } from '../../apps/desktop/src/shared/animation/dialogue';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { fitSpeech } from '../../apps/desktop/src/shared/animation/lip-sync';
import { useAnimationUi } from '../../apps/desktop/src/renderer/features/animation/uiState';

const current = () => useProjectStore.getState().template!.animation!.doc;
const addTwo = () => addCaptions(current(), [
  { from: 0, to: 0.9, text: '一' }, { from: 1, to: 2, text: '二' },
], { offset: 0, output: { width: 1280, height: 720 }, extend: false, speaker: 'player' });

beforeEach(() => {
  const doc = AnimationDocSchema.parse({
    ...newAnimationDoc('Dialog'),
    layers: [
      { id: 'stage', name: 'Stage', type: 'group', composite: true, offset: 0.4, props: {} },
      { id: 'player', name: 'Actor', type: 'player', parent: 'stage', props: {} },
    ],
  });
  useProjectStore.getState().reset({ template: sourceFromDoc(draftRef(), doc), name: null, handle: null });
  useAnimationUi.getState().setInside('stage');
  clearHistory();
});

describe('T-ANIM-SPEECH 主时间轴和工程历史', () => {
  it('T-ANIM-SPEECH-3 重排声音时继续使用原片段，缺失、替换和重用同一 ID 都需重新确认', () => {
    const line = { id: 'voice', at: 1, sound: 'test:voice', gain: 1 };
    const cue = { ...line, rate: 1, pan: 0, variant: { file: 'test:first', pitch: 1, volume: 1 } };
    const other = { ...line, id: 'music', sound: 'test:music', at: 0 };
    const before = { ...current(), sounds: [line] };
    const saved = voiceAt(before, line.id, 'a', [cue]);
    expect(saved?.id).toBe('voice');
    const moved = { ...before, sounds: [other, line] };
    const live = voiceAt(moved, line.id, 'a', [{ ...cue, ...other }, cue]);
    expect(keepVoice(saved, live)).toBe(saved);
    expect(keepVoice(saved, voiceAt(moved, line.id, 'a', [cue]))).toBe(saved);
    expect(keepVoice(saved, voiceAt(moved, other.id, 'a', []))).toBeNull();
    expect(keepVoice(saved, voiceAt(before, line.id, 'b', [cue]))).toBeNull();
    expect(keepVoice(saved, voiceAt(before, line.id, 'a', [{ ...cue, variant: { ...cue.variant, file: 'test:other' } }]))).toBeNull();
    for (const patch of [{ sound: 'test:replaced' }, { offset: 0.25 }, { at: 2 }, { rate: 2 }, { fadeIn: 0.1 }]) {
      expect(keepVoice(saved, voiceAt({ ...before, sounds: [{ ...line, ...patch }] }, line.id, 'a', []))).toBeNull();
    }
    const removed = keepVoice(saved, voiceAt({ ...before, sounds: [other] }, line.id, 'a', []));
    expect(removed).toBeNull();
    expect(keepVoice(removed, live)).toBeNull();
  });

  it('添加和批处理各一步，组内开始时新增字幕仍留在主时间轴，生成口型后撤销重做不丢键', () => {
    const imported = addTwo();
    if ('error' in imported) throw new Error(imported.error);
    expect(commitSpeechEdit(projectRevision(), 'add', imported)).toBeNull();
    expect(useAnimationUi.getState().inside).toBeNull();
    expect(current().layers[2]).not.toHaveProperty('parent');
    const styled = editCaptions(current(), imported.ids, { style: { size: 7, color: '#FF0033', shadow: false, align: 'right' } });
    expect(commitSpeechEdit(projectRevision(), 'style', styled)).toBeNull();
    const styledDoc = current();
    const generated = fitSpeech(current(), [
      { t: 0.45, mouthOpen: 1, mouthWide: 0.2 },
      { t: 1.6, mouthOpen: 0.3, mouthWide: -0.2 },
    ], { from: 0, to: 2 }, { captions: imported.ids }, () => (x) => x);
    expect(commitSpeechEdit(projectRevision(), 'sync', generated)).toBeNull();
    expect(current().layers[1]).toHaveProperty('lipSync');
    const final = current();
    expect(historyList().entries.map((e) => e.labelKey)).toEqual([null, 'speechFlow.history.add', 'speechFlow.history.style', 'speechFlow.history.sync']);
    undo();
    expect(current()).toEqual(styledDoc);
    redo();
    expect(current()).toEqual(final);
  });

  it('旧修订号和动画代码错误都禁止回写', () => {
    const stale = projectRevision();
    const edit = addTwo();
    expect(editDoc((draft) => { draft.name = 'new'; })).toBe(true);
    expect(commitSpeechEdit(stale, 'add', edit)).toBe('stale');
    expect(current().name).toBe('new');
    expect(current().layers.length).toBe(2);
    setAnimationText('{');
    expect(commitSpeechEdit(projectRevision(), 'add', edit)).toBe('stale');
    expect(useProjectStore.getState().template?.animation?.text).toBe('{');
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import { commitSpeechEdit } from '../../apps/desktop/src/renderer/features/animation/speech/actions';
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

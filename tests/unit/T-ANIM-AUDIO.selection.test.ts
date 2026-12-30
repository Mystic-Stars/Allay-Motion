// 音频片段命令和图层命令共享快捷键。只替代本机音源查询与解码，实际提交、撤销和增益包络走生产路径。
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { dispatch, registerCommand } from '../../apps/desktop/src/renderer/app/registry';
import { soundBank } from '../../apps/desktop/src/renderer/audio/sound-files';
import { clipDuration, fadeTimes, levelAt, voiceParams } from '../../apps/desktop/src/renderer/audio/schedule';
import { ANIMATION_COMMANDS } from '../../apps/desktop/src/renderer/features/animation/workspace';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { useAnimationUi } from '../../apps/desktop/src/renderer/features/animation/uiState';
import { clearHistory, historyList, redo, undo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { useTransportStore } from '../../apps/desktop/src/renderer/stores/transportStore';
import { AnimationDocSchema, MAX_SOUNDS, newAnimationDoc, type AnimSound } from '../../apps/desktop/src/shared/animation/schema';
import { gainAt } from '../../apps/desktop/src/shared/animation/audio-gain';

const clip = { id: 'voice', at: 1, sound: 'test:voice', track: 2, offset: 0.5, duration: 2, rate: 1.5,
  gain: 0.8, fadeIn: 0.25, fadeOut: 0.5, pan: -0.25, position: { x: 1, y: 0, z: -2 } };
const variant = { file: 'test:voice/file', volume: 1, pitch: 1.2, weight: 1 };
const soundVariants = vi.fn(async () => [variant]);
const read = () => useProjectStore.getState().template!.animation!.doc;
const ui = useAnimationUi.getState;

function start(sounds: AnimSound[] = [clip]) {
  const doc = AnimationDocSchema.parse({ ...newAnimationDoc('A', 'B'), duration: 8,
    layers: [{ id: 'title', type: 'text', name: 'Title', text: 'Hello', props: {} }], sounds });
  useProjectStore.getState().reset({ template: sourceFromDoc(draftRef(), doc), name: null, handle: null });
  clearHistory();
  ui().setInside(null);
  ui().selectLayers(['title']);
  ui().selectSound('voice');
  useTransportStore.setState({ duration: 8, time: 2, playing: false });
  return doc;
}

beforeAll(async () => {
  await initI18n('en');
  for (const cmd of ANIMATION_COMMANDS) registerCommand(cmd);
});

beforeEach(() => {
  vi.stubGlobal('window', { allay: { resources: { soundVariants } } });
  vi.spyOn(soundBank, 'buffer').mockResolvedValue({ duration: 5 } as AudioBuffer);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  soundVariants.mockReset();
});

describe('T-ANIM-AUDIO-4 声音选区', () => {
  it('T-ANIM-AUDIO-7 在爆炸帧插入可编辑声音，拒绝重复写入，撤销恢复原工程', async () => {
    const doc = AnimationDocSchema.parse({ ...newAnimationDoc('A', 'B', { duration: 5 }), sounds: [], layers: [
      { id: 'blast', type: 'fx', kind: 'explosion', name: 'FX', from: 1.25, props: { x: -480, z: 640 } },
    ] });
    useProjectStore.getState().reset({ template: sourceFromDoc(draftRef(), doc), name: null, handle: null });
    clearHistory();
    ui().setInside(null);
    useTransportStore.setState({ duration: 5, time: 0, playing: false });
    const request = { layer: 'blast', sound: 'test:voice', track: 2, range: 10, gain: 1.5, unit: 160 };
    expect(await dispatch('animBakeExplosionSound', request)).toBe('sound-1');
    expect(read().sounds).toEqual([{ id: 'sound-1', at: 1.25, sound: 'test:voice', track: 2, gain: 0.75, pan: -0.6 }]);
    expect(ui().sound).toBe('sound-1');
    expect(useTransportStore.getState().time).toBe(1.25);
    expect(await dispatch('animBakeExplosionSound', request)).toBeNull();
    const gainKeys = [{ t: 0, v: 0.5 }, { t: 1, v: 1 }];
    expect(await dispatch('animUpdateSound', { id: 'sound-1', patch: { gainKeys } })).toBe(true);
    expect(read().sounds[0]?.gainKeys).toEqual(gainKeys);
    undo();
    expect(read().sounds[0]?.gainKeys).toBeUndefined();
    undo();
    expect(read()).toEqual(doc);
  });

  it('T-ANIM-AUDIO-6 手工音量键在复制与拆分时保持，切在斜坡上也不跳音，撤销恢复原曲线', async () => {
    const keys = [{ t: 0, v: 1 }, { t: 0.5, v: 1.5 }, { t: 1.5, v: 0.25 }, { t: 2, v: 0.8 }];
    const original = start([{ ...clip, gainKeys: keys }]);
    await dispatch('animDuplicateSelection');
    expect(read().sounds[1]?.gainKeys).toEqual(keys);
    undo();
    ui().selectSound('voice');
    useTransportStore.getState().setTime(2);
    expect(await dispatch('animSplitSelection')).toBe(true);
    const [left, right] = read().sounds;
    expect(left?.gainKeys?.at(-1)).toEqual({ t: 1, v: 0.875 });
    expect(right?.gainKeys?.[0]).toEqual({ t: 0, v: 0.875 });
    for (let i = 0; i <= 120; i++) {
      const t = i / 60;
      const part = t < 1 ? left! : right!;
      expect(gainAt(part.gainKeys, 1 + t - part.at)).toBeCloseTo(gainAt(keys, t), 10);
    }
    undo();
    expect(read()).toEqual(original);
  });

  it('点声音后不再处理之前的图层。复制紧跟原片段且一次撤销', async () => {
    const original = start();
    expect(ui().layers).toEqual([]);
    expect(ui().layer).toBeNull();
    for (const id of ['animTrimIn', 'animTrimOut', 'animGroupSelection']) await expect(dispatch(id)).rejects.toMatchObject({ code: 'disabled' });
    await dispatch('animDuplicateSelection');
    expect(read().layers).toEqual(original.layers);
    expect(read().sounds).toEqual([clip, { ...clip, id: 'sound-1', at: 3 }]);
    expect(ui().sound).toBe('sound-1');
    expect(historyList().entries.map((s) => s.labelKey)).toEqual([null, 'audioEdit.duplicate']);
    undo();
    expect(read()).toEqual(original);
    redo();
    expect(read().sounds).toHaveLength(2);
  });

  it('按播放头拆分保留两端淡化与声像，源入点包含变速和变体音高', async () => {
    const original = start();
    expect(await dispatch('animSplitSelection')).toBe(true);
    expect(read().layers).toEqual(original.layers);
    const [left, right] = read().sounds;
    expect(left).toMatchObject({ id: clip.id, duration: 1, fadeIn: 0.25, offset: 0.5, track: 2 });
    expect(left).not.toHaveProperty('fadeOut');
    expect(right).toMatchObject({ id: 'sound-1', at: 2, duration: 1, fadeOut: 0.5, rate: 1.5, pan: -0.25, position: clip.position, track: 2 });
    expect(right).not.toHaveProperty('fadeIn');
    expect(right!.offset).toBeCloseTo(2.3, 10);
    expect(ui().sound).toBe('sound-1');
    expect(historyList().entries.map((s) => s.labelKey)).toEqual([null, 'audioEdit.split']);
    const at = (s: AnimSound, t: number) => {
      const cue = { ...s, rate: s.rate ?? 1, pan: s.pan ?? 0, sound: clip.sound, variant };
      const elapsed = t - s.at;
      return [(s.offset ?? 0) + elapsed * voiceParams(cue).rate, levelAt(fadeTimes(cue, clipDuration(cue, 5)), elapsed)];
    };
    for (let frame = 0; frame <= 120; frame++) {
      const t = 1 + frame / 60;
      const a = at(clip, t);
      const b = at(t < 2 ? left! : right!, t);
      expect(b[0]).toBeCloseTo(a[0]!, 10);
      expect(b[1]).toBeCloseTo(a[1]!, 10);
    }
    undo();
    expect(read()).toEqual(original);
  });

  it('不越界、不在淡化中间重新起音，不改变其他同名音效的变体', async () => {
    const original = start();
    for (const time of [0, 1, 1.2, 2.75, 3, 4]) {
      useTransportStore.setState({ time });
      expect(await dispatch('animSplitSelection')).toBe(false);
    }
    useTransportStore.setState({ time: 2 });
    soundVariants.mockResolvedValue([variant, { ...variant, pitch: 1 }]);
    expect(await dispatch('animSplitSelection')).toBe(false);
    await dispatch('animDuplicateSelection');
    expect(read()).toEqual(original);
  });

  it('接在片尾放不下、同轨已占用或达到片段上限时不产生副本', async () => {
    for (const sounds of [[{ ...clip, at: 5 }], [clip, { ...clip, at: 3.5, id: 'other' }],
      Array.from({ length: MAX_SOUNDS }, (_, n) => n ? { ...clip, id: 'other-' + n, track: 1 } : clip)]) {
      const original = start(sounds);
      await dispatch('animDuplicateSelection');
      expect(read()).toEqual(original);
    }
  });

  it('淡化重叠时只允许在实际峰值拆分。没有指定片长就沿用自然结尾', async () => {
    start([{ ...clip, fadeIn: 2, fadeOut: 2 }]);
    expect(await dispatch('animSplitSelection')).toBe(true);
    expect(read().sounds).toMatchObject([{ duration: 1, fadeIn: 1 }, { duration: 1, fadeOut: 1 }]);
    start([{ id: clip.id, at: clip.at, sound: clip.sound, gain: clip.gain, muted: true }]);
    expect(await dispatch('animSplitSelection')).toBe(true);
    expect(read().sounds).toMatchObject([{ at: 1, duration: 1, muted: true }, { at: 2, offset: 1.2, muted: true }]);
    expect(read().sounds[1]).not.toHaveProperty('duration');
  });

  it('异步核对音源期间改选或工程已变化，旧选区不会写回', async () => {
    for (const selectOnly of [true, false]) {
      start();
      let finish!: (value: (typeof variant)[]) => void;
      soundVariants.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
      const splitting = dispatch('animSplitSelection');
      if (selectOnly) ui().selectLayers(['title']);
      else await dispatch('animUpdateDoc', { name: 'New title' });
      const updated = read();
      finish([variant]);
      expect(await splitting).toBe(false);
      expect(read()).toBe(updated);
    }
  });
});

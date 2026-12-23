import { beforeEach, describe, expect, it, vi } from 'vitest';
import { coverTime } from '../../apps/desktop/src/renderer/features/gallery/covers-key';
import { useTransportStore } from '../../apps/desktop/src/renderer/stores/transportStore';

// T-GAL-14：点选模板后自动播一遍，停在封面那一帧。装载用假的预览引擎，只看时间轴怎么动

const fake = vi.hoisted(() => ({ loaded: 0, selected: [] as string[], gate: null as Promise<void> | null }));
vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({
  previewEngine: {
    get loadedProjectRevision() {
      return fake.loaded;
    },
  },
}));
vi.mock('../../apps/desktop/src/renderer/features/templates/actions', async () => {
  const { useProjectStore } = await import('../../apps/desktop/src/renderer/stores/projectStore');
  const { usePreviewStore } = await import('../../apps/desktop/src/renderer/stores/previewStore');
  return {
    selectTemplate: async (id: string, version: string) => {
      await fake.gate;
      fake.selected.push(id);
      usePreviewStore.getState().setStatus({ kind: 'loading' });
      useProjectStore.setState((s) => ({ template: { ref: { id, version } } as unknown as typeof s.template, revision: s.revision + 1 }));
      return true;
    },
  };
});
const { pickTemplate } = await import('../../apps/desktop/src/renderer/features/templates/pick');
const { useProjectStore } = await import('../../apps/desktop/src/renderer/stores/projectStore');
const { usePreviewStore } = await import('../../apps/desktop/src/renderer/stores/previewStore');

const ready = (duration: number, cutTime: number | null) => {
  fake.loaded = useProjectStore.getState().revision;
  useTransportStore.getState().setTimeline(duration, cutTime);
  usePreviewStore.getState().setStatus({ kind: 'ready', warnings: [] });
};
const transport = () => useTransportStore.getState();

beforeEach(() => {
  fake.gate = null;
  fake.selected = [];
  fake.loaded = -1;
  useTransportStore.setState({ time: 0, playing: false, loop: true, duration: 2, cutTime: null, restAt: null });
  vi.stubGlobal('document', { documentElement: { dataset: {} } });
});

describe('T-GAL-14 点选模板', () => {
  it('封面那一刻：剪辑点；没有剪辑点取前 4 秒的中间', () => {
    expect(coverTime(1.1, 0.55)).toBeCloseTo(17 / 30);
    expect(coverTime(2, null)).toBeCloseTo(1);
    expect(coverTime(10, null)).toBeCloseTo(2);
  });

  it('装载好了才从头播；播完停在封面那一帧', async () => {
    useTransportStore.setState({ time: 1.5, playing: true });
    const picked = pickTemplate('a', '1.0.0', 'zh-CN');
    // 一点下去旧的就停
    expect(transport()).toMatchObject({ playing: false, time: 0 });
    await picked;
    expect(transport().playing).toBe(false);
    ready(1.1, 0.55);
    expect(transport()).toMatchObject({ playing: true, time: 0 });
    expect(transport().restAt).toBeCloseTo(17 / 30);
    // 用户自己按暂停、再播：不再停在封面帧
    transport().setPlaying(false);
    transport().setPlaying(true);
    expect(transport().restAt).toBeNull();
  });

  it('减少动效：不播，直接停在那一帧', async () => {
    vi.stubGlobal('document', { documentElement: { dataset: { reducedMotion: 'true' } } });
    await pickTemplate('a', '1.0.0', 'zh-CN');
    ready(1.1, 0.55);
    expect(transport().playing).toBe(false);
    expect(transport().time).toBeCloseTo(17 / 30);
  });

  it('连点五个：只播最后一个', async () => {
    const starts: string[] = [];
    const stop = useTransportStore.subscribe((s, p) => {
      if (s.playing && !p.playing) starts.push(useProjectStore.getState().template!.ref.id);
    });
    await Promise.all(['a', 'b', 'c', 'd', 'e'].map((id) => pickTemplate(id, '1.0.0', 'zh-CN')));
    ready(1, 0.5);
    usePreviewStore.getState().setStatus({ kind: 'loading' });
    ready(1, 0.5);
    stop();
    expect(starts).toEqual(['e']);
  });

  it('装载失败、装载期间用户自己拖了播放头：不播', async () => {
    await pickTemplate('a', '1.0.0', 'zh-CN');
    usePreviewStore.getState().setStatus({ kind: 'error', message: 'x' });
    ready(1, 0.5);
    expect(transport().playing).toBe(false);
    await pickTemplate('b', '1.0.0', 'zh-CN');
    transport().setTime(0.3);
    ready(1, 0.5);
    expect(transport()).toMatchObject({ playing: false, time: 0.3 });
  });
});

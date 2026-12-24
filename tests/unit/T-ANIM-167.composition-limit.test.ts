// T-ANIM-167 同一刻的整幅合成上限按画布算；满了以后加图层会找得到地方放，不是一律拒绝
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { dispatch, registerCommand } from '../../apps/desktop/src/renderer/app/registry';
import { localAnimationCommand } from '../../apps/desktop/src/renderer/app/localAnimation';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { useAnimationUi } from '../../apps/desktop/src/renderer/features/animation/uiState';
import { ANIMATION_COMMANDS } from '../../apps/desktop/src/renderer/features/animation/workspace';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { notify } from '../../apps/desktop/src/renderer/stores/noticeStore';
import { clearHistory, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { useTransportStore } from '../../apps/desktop/src/renderer/stores/transportStore';
import { AnimationDocSchema, COMPOSITION_PIXELS, compositionLimit, compositionPeak, compositionRoom, MAX_LIVE_COMPOSITIONS, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { AnimationAction } from '../../apps/desktop/src/shared/local-animation';
import { COMPOSITION_LIMITS } from '../../packages/engine/src/compositor';

vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: vi.fn(), requestRender: vi.fn(), setView: vi.fn(), viewChanged: vi.fn() } }));
vi.mock('../../apps/desktop/src/renderer/stores/noticeStore', () => ({ notify: vi.fn(), useNoticeStore: { getState: () => ({ show: vi.fn(), dismiss: vi.fn() }) } }));

const HD = { width: 1920, height: 1080, fps: 30 };
const LIMIT = compositionLimit(HD);
const model = 'b'.repeat(64);
const project = useProjectStore.getState;
const doc = () => project().template!.animation!.doc;
const layer = (id: string) => doc().layers.find((l) => l.id === id)!;
const actor = (id: string, fields: object = {}) => ({ id, name: id, type: 'player', skin: { source: 'default', model: 'wide' }, props: {}, ...fields });
const actors = (n: number, fields: object = {}) => Array.from({ length: n }, (_, i) => actor(`p${i}`, fields));
const world = (fields: object = {}) => ({ id: 'world', name: 'World', type: 'group', composite: true, scene3d: true, props: {}, ...fields });
const open = (layers: object[], output = HD) => {
  project().reset({ template: sourceFromDoc(draftRef(), AnimationDocSchema.parse({ ...newAnimationDoc('A', undefined, { blank: true, duration: 20 }), layers })), output, name: null, handle: null });
  clearHistory();
};
const notice = () => vi.mocked(notify).mock.lastCall?.[1] ?? '';

beforeAll(async () => {
  await initI18n('en');
  for (const command of [...ANIMATION_COMMANDS, localAnimationCommand]) registerCommand(command);
});
beforeEach(() => {
  useProjectStore.setState(useProjectStore.getInitialState(), true);
  useAnimationUi.setState(useAnimationUi.getInitialState(), true);
  vi.mocked(notify).mockClear();
  useTransportStore.setState(useTransportStore.getInitialState(), true);
});

test('T-ANIM-167 上限按画布算，和引擎的像素上限一致，最少还是原来的 8 份', () => {
  expect(COMPOSITION_PIXELS).toBe(COMPOSITION_LIMITS.maxPixels);
  expect([[1280, 720], [1920, 1080], [1080, 1920], [2560, 1440], [3840, 2160], [320, 180]].map(([width, height]) => compositionLimit({ width: width!, height: height! }))).toEqual([32, 14, 14, 8, 8, 32]);
  // 1080p 的 14 份正好放得进引擎的上限
  expect(LIMIT * 1920 * 1080 * 4).toBeLessThanOrEqual(COMPOSITION_LIMITS.maxPixels);
});

test('T-ANIM-167 空位只看满了的那几段', () => {
  const layers = [...actors(2, { from: 5, to: 8 }), actor('late', { from: 12 }), actor('x', { from: 14, to: 15 })];
  const filler = Array.from({ length: 8 }, (_, i) => actor(`h${i}`, { hidden: true }));
  const all = AnimationDocSchema.parse({ ...newAnimationDoc('A', undefined, { blank: true, duration: 20 }), layers: [...layers, ...filler] }).layers;
  expect(compositionPeak(all)).toBe(2);
  expect(compositionRoom(all, 1, 2)).toEqual([-Infinity, 5]);
  expect(compositionRoom(all, 6, 2)).toBeNull();
  expect(compositionRoom(all, 8, 2)).toEqual([8, 14]);
  expect(compositionRoom(all, 19, 2)).toEqual([15, Infinity]);
});

test('T-ANIM-167 没满时加模型照旧；整段都满时放进看得见的三维场景；没有场景才拒绝', async () => {
  open([...actors(9), world()]);
  const plain = (await dispatch('animAddModel', { model, name: 'Cup' })) as string;
  expect(layer(plain)).not.toHaveProperty('parent');
  expect(layer(plain)).not.toHaveProperty('to');

  open([...actors(LIMIT - 2), world({ id: 'old', to: 3 }), world({ name: 'Yard' })]);
  useTransportStore.setState({ time: 1 });
  const inside = (await dispatch('animAddModel', { model, name: 'Cup' })) as string;
  expect(layer(inside)).toMatchObject({ parent: 'world', type: 'model', model });
  expect(notice()).toContain('Yard');
  expect(compositionPeak(doc().layers)).toBe(LIMIT);

  open(actors(LIMIT));
  const before = doc();
  expect(await dispatch('animAddModel', { model, name: 'Cup' })).toBeNull();
  expect(notice()).toContain(String(LIMIT));
  expect(doc()).toBe(before);
  // 不占合成的照样能加
  expect(await dispatch('animAddLayer', { type: 'text' })).toEqual(expect.any(String));
});

test('T-ANIM-167 只有别的时刻满时，新图层只在有空位的这一段出现', async () => {
  open([...actors(LIMIT, { from: 6, to: 9.5 }), world({ to: 2 })]);
  useTransportStore.setState({ time: 1 });
  const early = (await dispatch('animAddModel', { model, name: 'Cup' })) as string;
  expect(layer(early)).toMatchObject({ to: 6 });
  expect(layer(early)).not.toHaveProperty('from');
  expect(layer(early)).not.toHaveProperty('parent');
  useTransportStore.setState({ time: 12 });
  const late = (await dispatch('animAddLayer', { type: 'player' })) as string;
  expect(layer(late)).toMatchObject({ from: 9.5 });
  expect(layer(late)).not.toHaveProperty('to');
});

test('T-ANIM-167 画布改大以后已经超过的动画仍能改、能减，不能再加', async () => {
  open(actors(LIMIT));
  project().setOutput({ width: 3840, height: 2160, fps: 30 });
  expect(await dispatch('animUpdateLayer', { layer: 'p0', fields: { name: 'First' } })).toBe(true);
  expect(layer('p0').name).toBe('First');
  expect(await dispatch('animAddLayer', { type: 'adjust' })).toBeNull();
  expect(notice()).toContain('8');
});

test('T-ANIM-167 本来就超过的动画里，加不占整幅合成的图层照常放，不缩短、不挪进场景、不提示', async () => {
  open([...actors(LIMIT - 1, { from: 2 }), world()]);
  project().setOutput({ width: 3840, height: 2160, fps: 30 });
  vi.mocked(notify).mockClear();
  // 0 秒有空位，3 秒是满的：两种都不挪
  for (const time of [0, 3]) {
    useTransportStore.setState({ time });
    for (const type of ['text', 'block', 'rect']) {
      useAnimationUi.getState().select({ layer: null, key: null });
      const id = (await dispatch('animAddLayer', { type })) as string;
      for (const key of ['from', 'to', 'parent']) expect(layer(id), `${type} ${time}`).not.toHaveProperty(key);
    }
  }
  expect(notify).not.toHaveBeenCalled();
});

test('T-ANIM-167 画布改大后放不下现有内容时立即提示，改小、放得下、打开工程时不提示', () => {
  open(actors(5));
  expect(notify).not.toHaveBeenCalled();
  project().setOutput({ width: 2560, height: 1440, fps: 30 });
  expect(notify).not.toHaveBeenCalled();
  project().setOutput({ width: 3840, height: 2160, fps: 30 });
  expect(notice()).toMatch(/about 3 .*up to 5/);
  vi.mocked(notify).mockClear();
  project().setOutput({ width: 3840, height: 2160, fps: 60 });
  project().setOutput(HD);
  expect(notify).not.toHaveBeenCalled();
});

test('T-ANIM-167 外部客户端：超过时报这个画布的上限和办法，放进场景的能加', async () => {
  open([...actors(LIMIT - 1), world()]);
  const connection = randomUUID();
  const raw = (action: object | string) => dispatch('local.animation', { connection, action }, { source: 'main' });
  const { target } = (await raw('describe')) as { target: string };
  await raw({ grant: target });
  const add = (extra: object) => raw(AnimationAction.parse({ name: 'edit_layers', args: { revision: project().revision, operations: [{ op: 'add', layer: actor('new', extra) }] } }));
  expect(await add({})).toMatchObject({ error: 'invalid', issues: [{ path: 'layers', message: expect.stringMatching(new RegExp(`at most ${LIMIT} .*3D scene`)) }] });
  expect(await add({ parent: 'world' })).toMatchObject({ ids: ['new'] });
  expect(await raw(AnimationAction.parse({ name: 'set_canvas', args: { revision: project().revision, width: 3840, height: 2160, fps: 30 } }))).toMatchObject({ notes: [expect.stringMatching(new RegExp(`up to ${LIMIT} .*about 3;`))] });
  await raw('revoke');
});

test('T-ANIM-167 文档格式的上限和画布无关：32 份能读，33 份不能', () => {
  const parse = (n: number) => AnimationDocSchema.safeParse({ ...newAnimationDoc('A', undefined, { blank: true, duration: 20 }), layers: actors(n) }).success;
  expect([parse(MAX_LIVE_COMPOSITIONS), parse(MAX_LIVE_COMPOSITIONS + 1)]).toEqual([true, false]);
});

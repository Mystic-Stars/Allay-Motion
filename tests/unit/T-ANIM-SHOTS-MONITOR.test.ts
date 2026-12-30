import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EngineHost } from '../../apps/desktop/src/renderer/engine-host/EngineHost';
import { addTrusted, useScriptTrust } from '../../apps/desktop/src/renderer/engine-host/anim-script';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { setPreviewQuality } from '../../apps/desktop/src/renderer/features/animation/proxyModels';
import { monitorParams, monitorPixels, MonitorStream, selectMonitor, toggleMonitor, useShotMonitor, type MonitorInput } from '../../apps/desktop/src/renderer/features/animation/shotMonitorState';
import { useStage } from '../../apps/desktop/src/renderer/features/animation/stageTools';
import { clearHistory, isDirty, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { useTransportStore } from '../../apps/desktop/src/renderer/stores/transportStore';
import { AnimationDocSchema, DOC_PARAM, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { exportShotRanges } from '../../apps/desktop/src/shared/animation/shots';

const camera = { type: 'perspective', fov: 40 };
const cuts = [{ t: 0, camera: 'main' }, { t: 1, camera: 'b' }];
const shots = { main: 'A', cameras: [{ id: 'b', name: 'B', camera: { ...camera, motion: { keys: [{ t: 0, fov: 35, x: 400 }] } } }], cuts };
const scene = { id: 's', name: 'Stage', type: 'group', scene3d: true, composite: true, camera, shots, props: {} };
const actor = { id: 'p', name: 'Player', type: 'player', parent: 's', props: {} };
const title = { id: 'name', name: 'Title', type: 'rect', props: {} };
const doc = AnimationDocSchema.parse({ ...newAnimationDoc('Storyboard'), layers: [scene, actor, title] });
const source = sourceFromDoc(draftRef(), doc);
const original = { [DOC_PARAM]: JSON.stringify(doc) };
const target = { scene: 's', camera: 'b' };
const input = (): MonitorInput => ({
  source, params: original, target, output: { width: 1920, height: 1080, fps: 24 }, proxy: null,
  stamp: 'local', structure: 0, locale: 'en', shader: undefined, hq: false,
});
const loaded = { duration: 2, cutTime: null, audioCues: [], warnings: [] };
const host = () => ({
  load: vi.fn<EngineHost['load']>(async () => loaded),
  setParams: vi.fn<EngineHost['setParams']>(async () => loaded),
  resize: vi.fn<EngineHost['resize']>(async () => undefined),
  render: vi.fn<EngineHost['render']>(async (t) => ({ t, ms: 1 })),
  dispose: vi.fn(),
});

afterEach(() => {
  selectMonitor(null);
  useProjectStore.setState(useProjectStore.getInitialState(), true);
  useTransportStore.setState(useTransportStore.getInitialState(), true);
  useScriptTrust.setState({ trusted: new Set() });
  clearHistory();
});

describe('T-ANIM-SHOTS-MONITOR 独立机位对照窗', () => {
  it('切换、关闭小窗不影响舞台、播放头、历史或导出，重新打开同一工程会复位', () => {
    const project = { template: source, name: null, handle: null };
    useProjectStore.getState().reset(project);
    clearHistory();
    const state = useProjectStore.getState();
    const transport = useTransportStore.getState();
    const stage = useStage.getState();
    const history = useProjectStore.temporal.getState();
    toggleMonitor('s', null);
    expect(useShotMonitor.getState().target).toEqual(target);
    selectMonitor({ scene: 's', camera: 'main' });
    expect(useShotMonitor.getState().target?.camera).toBe('main');
    toggleMonitor('s', null);
    expect(useShotMonitor.getState().target).toBeNull();
    toggleMonitor('s', 'b');
    expect(useShotMonitor.getState().target).toEqual({ scene: 's', camera: null });
    expect(useProjectStore.getState()).toBe(state);
    expect(useTransportStore.getState()).toBe(transport);
    expect(useStage.getState()).toBe(stage);
    expect(useProjectStore.temporal.getState()).toBe(history);
    expect(isDirty(state)).toBe(false);
    expect(JSON.parse(String(state.params[DOC_PARAM]))).toEqual(doc);
    expect(exportShotRanges(state.template!.animation!.doc).map((r) => r.name)).toEqual(['A', 'B']);
    state.reset(project);
    expect(useShotMonitor.getState().target).toBeNull();
  });

  it('删除选中的机位自动关闭，失效引用不能打开', () => {
    useProjectStore.getState().reset({ template: source, name: null, handle: null });
    selectMonitor({ scene: 's', camera: 'unknown' });
    expect(useShotMonitor.getState().target).toBeNull();
    toggleMonitor('s', null);
    const changed = AnimationDocSchema.parse({ ...doc, layers: [{ ...scene, shots: undefined }, actor, title] });
    useProjectStore.getState().setAnimationSource(sourceFromDoc(source.ref, changed));
    expect(useShotMonitor.getState().target).toBeNull();
    expect(() => monitorParams(changed, original, target, null)).toThrow(/unavailable/);
  });

  it('小窗只改临时机位并沿用分层隐藏与低模，真实文档保持原样', () => {
    const proxy = setPreviewQuality(doc, { hide: ['graphics'] }, ['p'], 'box', {});
    const shown = monitorParams(doc, original, target, proxy);
    const result = JSON.parse(String(shown[DOC_PARAM]));
    expect(result.layers[0].shots.cuts).toEqual([{ t: 0, camera: 'b' }]);
    expect(result.layers[1].editorProxyBox).toHaveLength(6);
    expect(result.layers[2].hidden).toBe(true);
    expect(monitorParams(doc, original, { scene: 's', camera: null }, null)).toBe(original);
    expect(JSON.stringify(doc)).toBe(original[DOC_PARAM]);
    expect(JSON.stringify(doc)).not.toContain('editorProxyBox');
  });

  it('播放中合并过期帧，切机位只推参数，分辨率和高质量子帧不改变工程设置', async () => {
    const worker = host();
    const ready = vi.fn();
    const error = vi.fn();
    const session = new MonitorStream(async () => worker, ready, error);
    const a = input();
    const b = { ...a, target: { scene: 's', camera: 'main' }, hq: true };
    let release!: () => void;
    const hold = new Promise<void>((resolve) => { release = resolve; });
    worker.render.mockImplementationOnce(async (t) => {
      await hold;
      return { t, ms: 1 };
    });
    session.request(a, 0);
    await vi.waitFor(() => expect(worker.render).toHaveBeenCalledTimes(1));
    session.seek(0.25);
    session.request(b, 0.5);
    session.seek(1.5);
    expect(worker.render).toHaveBeenCalledTimes(1);
    release();
    await vi.waitFor(() => expect(ready).toHaveBeenCalledTimes(1));
    expect(ready).toHaveBeenCalledWith({ target: b.target, time: 1.5, shaderIssue: false });
    expect(worker.render).toHaveBeenCalledTimes(2);
    expect(worker.render).toHaveBeenLastCalledWith(1.5, { subframes: 8, shutterAngle: 180 });
    expect(worker.resize).toHaveBeenCalledWith(512, 288);
    expect(worker.load).toHaveBeenCalledTimes(1);
    expect(worker.load.mock.calls[0]![0].output).toEqual(a.output);
    expect(worker.setParams).toHaveBeenCalledTimes(1);
    session.request({ ...b, hq: false }, 1.5);
    await vi.waitFor(() => expect(ready).toHaveBeenCalledTimes(2));
    expect(worker.setParams).toHaveBeenCalledTimes(1);
    expect(worker.render).toHaveBeenLastCalledWith(1.5, undefined);
    expect(monitorPixels({ width: 1080, height: 1920 })).toEqual({ width: 288, height: 512 });
    expect(monitorPixels({ width: 192, height: 108 })).toEqual({ width: 192, height: 108 });
    session.request({ ...b, stamp: 'changed' }, 1);
    await vi.waitFor(() => expect(worker.load).toHaveBeenCalledTimes(2));
    session.dispose();
    session.dispose();
    expect(worker.dispose).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
  });

  it('未授权脚本不会装载，授权后只交给 Worker，断开时释放资源', async () => {
    const code = "onFrame((t) => { layer('p').x = t * 200; });";
    const signed = { ...doc, script: { code } };
    const request = { ...input(), params: { [DOC_PARAM]: JSON.stringify(signed) }, source: sourceFromDoc(source.ref, signed) };
    const denied = host();
    const failed = vi.fn();
    new MonitorStream(async () => denied, vi.fn(), failed).request(request, 1);
    await vi.waitFor(() => expect(failed).toHaveBeenCalledWith(expect.objectContaining({ kind: 'waiting' })));
    expect(denied.load).not.toHaveBeenCalled();
    expect(denied.dispose).toHaveBeenCalledTimes(1);
    addTrusted(code);
    const allowed = host();
    const ready = vi.fn();
    const session = new MonitorStream(async () => allowed, ready, failed);
    session.request(request, 1);
    await vi.waitFor(() => expect(ready).toHaveBeenCalledTimes(1));
    expect(allowed.load.mock.calls[0]![0].script).toBeTypeOf('string');
    session.fail(new Error('stopped'));
    expect(allowed.dispose).toHaveBeenCalledTimes(1);
    session.seek(2);
    expect(allowed.render).toHaveBeenCalledTimes(1);
  });

  it('创建 Worker 期间关闭，不会重新显示旧机位或泄漏在途实例', async () => {
    const worker = host();
    const connect = vi.fn(async () => worker);
    const ready = vi.fn();
    const failed = vi.fn();
    const session = new MonitorStream(connect, ready, failed);
    session.request(input(), 0);
    await Promise.resolve();
    session.dispose();
    await vi.waitFor(() => expect(worker.dispose).toHaveBeenCalledTimes(1));
    expect(worker.load).not.toHaveBeenCalled();
    expect(ready).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
  });
});

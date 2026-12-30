import { create } from 'zustand';
import type { OutputSettings, ParamValues, ShaderSettings } from '@allay/template-sdk';
import { DOC_PARAM, MAIN_CAMERA, type AnimationDoc } from '../../../shared/animation/schema';
import { cameraIdAt, previewCamera, shotCamera, type ShotScene } from '../../../shared/animation/shots';
import { docDuration } from '../../../shared/animation/resolve';
import { scriptCodeOf, scriptForRender } from '../../engine-host/anim-script';
import type { EngineHost } from '../../engine-host/EngineHost';
import { loadShader } from '../../engine-host/shaders';
import { useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import type { TemplateSource } from '../../templates/catalog';
import { proxyDoc, type LayerProxy } from './layerProxy';
import { proxyPreviewDoc } from './proxyModels';

/** 小窗有自己的机位选择。null 表示按正式分镜取景，独立于主画布的单机位和换角度查看。 */
export interface MonitorTarget {
  scene: string;
  camera: string | null;
}

export const useShotMonitor = create<{ target: MonitorTarget | null }>(() => ({ target: null }));

export function monitorScene(doc: AnimationDoc | undefined, target: MonitorTarget): ShotScene | null {
  if (!doc || doc.cover) return null;
  const layer = doc.layers.find((l) => l.id === target.scene);
  if (layer?.type !== 'group' || !layer.shots || !layer.camera) return null;
  return target.camera === null || shotCamera(layer, target.camera) ? layer : null;
}

export function selectMonitor(target: MonitorTarget | null): void {
  if (target && !monitorScene(useProjectStore.getState().template?.animation?.doc, target)) return;
  const current = useShotMonitor.getState().target;
  if (target?.scene === current?.scene && target?.camera === current?.camera) return;
  useShotMonitor.setState({ target });
}

/** 主画布跟随分镜时，小窗从另一台机位开始。主画布固定机位时，小窗跟随分镜。 */
export function toggleMonitor(scene: string, solo: string | null): void {
  if (useShotMonitor.getState().target?.scene === scene) return selectMonitor(null);
  const doc = useProjectStore.getState().template?.animation?.doc;
  const layer = monitorScene(doc, { scene, camera: null });
  if (!doc || !layer?.shots) return;
  const active = cameraIdAt(layer, useTransportStore.getState().time, docDuration(doc));
  const other = active === MAIN_CAMERA ? layer.shots.cameras[0]!.id : MAIN_CAMERA;
  selectMonitor({ scene, camera: solo && solo !== active ? null : other });
}

// 特意不跟随大纲选择。编辑角色、收起分镜卡片时仍可用，换工程或删除机位时关闭。
useProjectStore.subscribe((next, before) => {
  const { target } = useShotMonitor.getState();
  if (target && (next.epoch !== before.epoch || next.template?.ref.id !== before.template?.ref.id || !monitorScene(next.template?.animation?.doc, target))) selectMonitor(null);
});

/** 只构造交给小窗预览 Worker 的参数。分层预览的隐藏标记和代理几何不能存进工程。 */
export function monitorParams(doc: AnimationDoc, params: ParamValues, target: MonitorTarget, proxy: LayerProxy | null): ParamValues {
  if (!monitorScene(doc, target)) throw new Error('Camera is unavailable');
  const filtered = proxyDoc(doc, proxy);
  const seen = target.camera === null ? filtered : previewCamera(filtered, target.scene, target.camera);
  const temporary = proxyPreviewDoc(seen, proxy);
  return temporary === doc ? params : { ...params, [DOC_PARAM]: JSON.stringify(temporary) };
}

export interface MonitorInput {
  target: MonitorTarget;
  source: TemplateSource;
  output: OutputSettings;
  structure: number;
  stamp: string;
  proxy: LayerProxy | null;
  params: ParamValues;
  shader: ShaderSettings | undefined;
  locale: string;
  hq: boolean;
}

/** 小窗只缩放显示缓冲，舞台坐标、输出尺寸、帧率和脚本时钟都和主画布相同。 */
export function monitorPixels({ width, height }: Pick<OutputSettings, 'width' | 'height'>) {
  const scale = Math.min(1, 512 / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

type Host = Pick<EngineHost, 'resize' | 'load' | 'setParams' | 'render' | 'dispose'>;
export interface MonitorFrame {
  target: MonitorTarget;
  time: number;
  shaderIssue: boolean;
}

/** 单个 Worker 串行处理装载、改参数和绘制。高负载时只保留最新播放头，绝不排队补放过期画面。 */
export class MonitorStream {
  private host: Host | null = null;
  private input: MonitorInput | null = null;
  private loaded: MonitorInput | null = null;
  private time = 0;
  private running = false;
  private stopped = false;

  constructor(
    private readonly connect: () => Promise<Host>,
    private readonly present: (frame: MonitorFrame) => void,
    private readonly error: (reason: unknown) => void,
  ) {}

  request(input: MonitorInput, time: number): void {
    if (this.stopped) return;
    this.input = input;
    this.seek(time);
  }

  seek(time: number): void {
    if (this.stopped || !this.input) return;
    this.time = time;
    if (!this.running) {
      this.running = true;
      // 同一轮更新只装载最终状态，挂载后立刻卸载也不会创建 Worker。
      queueMicrotask(() => void this.draw());
    }
  }

  private async apply(host: Host, next: MonitorInput) {
    const { source, output, target, proxy, params } = next;
    const prev = this.loaded;
    const doc = source.animation?.doc;
    if (!doc) throw new Error('Animation is unavailable');
    // 和静帧、导出使用相同的脚本授权检查。此处只准备源码，模板执行留在 Worker。
    const script = scriptForRender(source);
    if (prev && prev.structure === next.structure && prev.stamp === next.stamp && prev.locale === next.locale &&
      prev.shader === next.shader && prev.output === output && prev.source.code === source.code) {
      if (prev.params !== params || prev.target !== target || prev.proxy !== proxy || prev.source !== source) {
        const changed = scriptCodeOf(prev.source) !== scriptCodeOf(source);
        await host.setParams(monitorParams(doc, params, target, proxy), changed ? script.script ?? null : undefined);
      }
    } else {
      const pixels = monitorPixels(output);
      const shader = await loadShader(next.shader);
      if (this.stopped || this.input !== next) return;
      this.loaded = null;
      await host.resize(pixels.width, pixels.height);
      if (this.stopped || this.input !== next) return;
      const values = monitorParams(doc, params, target, proxy);
      await host.load({ manifest: source.manifest, code: source.code, ...script, params: values, output, locale: next.locale, resourceStamp: next.stamp, shader });
    }
    if (!this.stopped) this.loaded = next;
  }

  private async draw(): Promise<void> {
    try {
      if (this.stopped) return;
      const host = this.host ?? await this.connect();
      if (this.stopped) return host.dispose();
      this.host = host;
      while (!this.stopped && this.input) {
        const input = this.input;
        if (input !== this.loaded) await this.apply(host, input);
        if (this.stopped) return;
        if (this.input !== input) continue;
        const time = this.time;
        const stats = await host.render(time, input.hq ? { subframes: 8, shutterAngle: 180 } : undefined);
        if (this.stopped) return;
        if (this.input === input) {
          this.present({ target: input.target, time: stats.t, shaderIssue: !!stats.shaderIssue });
          if (this.time === time && this.input === input) return;
        }
      }
    } catch (error) {
      this.fail(error);
    } finally {
      this.running = false;
    }
  }

  fail(error: unknown): void {
    if (this.stopped) return;
    this.dispose();
    this.error(error);
  }

  dispose(): void {
    this.stopped = true;
    this.host?.dispose();
    this.host = null;
    this.input = this.loaded = null;
  }
}

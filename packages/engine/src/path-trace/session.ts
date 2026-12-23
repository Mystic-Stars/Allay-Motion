// 高质量渲染的一帧（docs/path-tracing.md）：先照常画一遍，把每个带灯光的合成抄成路径追踪的场景；
// 追踪完再画一遍，把那几个合成的颜色换成追踪的结果，深度、边缘亮边、微粒、泛光、调色照旧由引擎做。
// 这里不碰 WebGPU：真正追踪的 tracer.ts 按需装载，由 Worker 入口交给引擎。
import * as THREE from 'three';
import type { LightState } from '../lighting';
import type { LookState } from '../look';
import { buildTraceScene, disposeTraceScene, SKY_SIZE, type TraceScene } from './scene';

export type TraceFailure = 'no-gpu' | 'no-scene' | 'shader' | 'camera' | 'out-of-memory' | 'device-lost';
export class TraceError extends Error {
  constructor(
    readonly reason: TraceFailure,
    message: string,
  ) {
    super(message);
    this.name = 'TraceError';
  }
}

export type TraceStage = 'prepare' | 'trace' | 'denoise';
export type TraceProgress = (stage: TraceStage, done: number) => void;

export interface TraceJob {
  scene: TraceScene;
  /** 镜头看到的天空，预乘 alpha 的线性颜色，第一行是底部；没开天空时为 null */
  sky: Float32Array | null;
}
/** tracer.ts 的接口。结果是预乘 alpha 的线性颜色，第一行是底部 */
export interface PathTracer {
  trace(job: TraceJob, samples: number, seed: number, progress: TraceProgress): Promise<Float32Array>;
  dispose(): void;
}
export type OpenTracer = (weights: ArrayBuffer) => Promise<PathTracer>;

/** Compositor 画到一个带灯光的合成时交来的东西 */
export interface TraceSource {
  scene: THREE.Scene;
  camera: THREE.Camera;
  light: LightState;
  look: LookState | null;
  /** 输出像素 */
  width: number;
  height: number;
  /** 一个设计单位几个输出像素 */
  unit: number;
  readSky(look: LookState, width: number, height: number, around: boolean): Float32Array;
}

export class TraceSession {
  private readonly jobs = new Map<object, TraceJob>();
  private readonly pictures = new Map<object, THREE.DataTexture>();
  private failure: TraceError | null = null;

  /** 追踪好的画面；还没有时为 null */
  picture(key: object): THREE.Texture | null {
    return this.pictures.get(key) ?? null;
  }

  /** 光影包接管了这个合成 */
  shaded(): void {
    this.failure ??= new TraceError('shader', 'a shader pack draws this scene');
  }

  capture(key: object, s: TraceSource): void {
    if (this.jobs.has(key) || this.pictures.has(key)) return;
    if (!(s.camera instanceof THREE.PerspectiveCamera)) {
      this.failure ??= new TraceError('camera', 'path tracing needs a perspective camera');
      return;
    }
    const sky = s.look?.on && s.look.sky ? s.look : null;
    const around = sky ? s.readSky(sky, SKY_SIZE.width, SKY_SIZE.height, true) : null;
    const scene = buildTraceScene(s.scene, s.camera, s.light, s.look, around, s.width, s.height, s.unit);
    // 没有东西可追踪（全是文字、图片）的合成照常画
    if (scene.triangles === 0) disposeTraceScene(scene);
    else this.jobs.set(key, { scene, sky: sky ? s.readSky(sky, s.width, s.height, false) : null });
  }

  async run(tracer: () => Promise<PathTracer>, samples: number, seed: number, progress: TraceProgress): Promise<void> {
    if (this.failure) throw this.failure;
    if (this.jobs.size === 0) throw new TraceError('no-scene', 'nothing in this frame can be path traced');
    const open = await tracer();
    const total = this.jobs.size;
    let at = 0;
    for (const [key, job] of this.jobs) {
      const base = at++;
      const linear = await open.trace(job, samples, seed, (stage, done) => progress(stage, (base + done) / total));
      const { width, height } = job.scene.view;
      const half = new Uint16Array(linear.length);
      for (let i = 0; i < linear.length; i++) half[i] = THREE.DataUtils.toHalfFloat(Math.min(60000, linear[i]!));
      const t = new THREE.DataTexture(half, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
      t.needsUpdate = true;
      this.pictures.set(key, t);
      disposeTraceScene(job.scene);
      this.jobs.delete(key);
    }
  }

  dispose(): void {
    for (const job of this.jobs.values()) disposeTraceScene(job.scene);
    for (const t of this.pictures.values()) t.dispose();
    this.jobs.clear();
    this.pictures.clear();
  }
}

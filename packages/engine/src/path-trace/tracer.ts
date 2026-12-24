// 高质量渲染的路径追踪（docs/path-tracing.md）：three-gpu-pathtracer（WebGPU）累积采样，合上天空，再用 OIDN 降噪。
// 只在用到时装载，另开一个 WebGPU 设备，和引擎的 WebGL 不共用东西。
// 同一张显卡上同样的输入逐像素相同：种子由调用方给，采样预算固定，灯和贴图的编号固定（scene.ts）。
// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- 这些深层模块没有类型，声明要跟着这个文件走到引用它的工程里
/// <reference path="./vendor.d.ts" />
import { loadDenoiser, type Denoiser } from 'oidn-webgpu';
import { WebGPUPathTracer, type OIDNDenoiser } from 'three-gpu-pathtracer/webgpu';
import { PhysicalCamera } from 'three-gpu-pathtracer/src/objects/PhysicalCamera.js';
import { createAuxImageTarget } from 'three-gpu-pathtracer/src/webgpu/compute/targets.js';
import { UnpackAuxKernel } from 'three-gpu-pathtracer/src/webgpu/compute/UnpackAuxKernel.js';
import * as THREE from 'three/webgpu';
import { settleAlpha, SURE } from './alpha';
import { TraceError, type PathTracer, type TraceJob, type TraceProgress } from './session';

const MAX_BOUNCES = 6;
/** 一轮最多推进多少条光线。结果和它有关，所以只看画面大小，不按显卡快慢调 */
const FRAME_BUDGET = 2_100_000;
/** 每隔几轮看一次采了多少 */
const POLL = 4;

// WebGPU 规范里的位标志（类型库里没有这几个全局常量）：TEXTURE_BINDING | COPY_DST、COPY_DST | MAP_READ、READ
const TEXTURE_USAGE = 0x04 | 0x02;
const READBACK_USAGE = 0x08 | 0x01;
const MAP_READ = 0x01;

/** 库没有公开的几处：每次渲染的种子、降噪用的反照率和法线 */
interface Internals { _pathTracer: { globalSeed: number; auxTarget: THREE.Texture | null } }
/** three 没有公开的后端 */
interface Backend { device: GPUDevice; get(texture: THREE.Texture): { texture: GPUTexture } }

/** 只为让库累积辅助图：降噪由这里自己做，running 恒为真，库就不会来调它 */
class AuxOnly extends THREE.EventDispatcher {
  readonly useAuxiliaryBuffers = true;
  readonly texture = null;
  readonly complete = false;
  readonly running = true;
  init(): void {}
  update(): null { return null; }
  reset(): void {}
  dispose(): void {}
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function openTracer(weights: ArrayBuffer): Promise<PathTracer> {
  const gpu = (navigator as { gpu?: GPU }).gpu;
  const adapter = await gpu?.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter || adapter.info.isFallbackAdapter) throw new TraceError('no-gpu', 'WebGPU is not available on this graphics card');
  const { maxBufferSize, maxStorageBufferBindingSize } = adapter.limits;
  const renderer = new THREE.WebGPURenderer({
    canvas: new OffscreenCanvas(16, 16),
    alpha: true,
    antialias: false,
    powerPreference: 'high-performance',
    requiredLimits: { maxBufferSize, maxStorageBufferBindingSize },
  } as unknown as ConstructorParameters<typeof THREE.WebGPURenderer>[0]);
  try {
    await renderer.init();
  } catch (error) {
    throw new TraceError('no-gpu', `WebGPU failed to start: ${String(error)}`);
  }
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0x000000, 0);
  const backend = renderer.backend as unknown as Backend;
  const { device } = backend;

  let closed = false;
  let fail!: (error: Error) => void;
  const failed = new Promise<never>((_resolve, reject) => { fail = reject; });
  failed.catch(() => undefined);
  void device.lost.then((info) => { if (!closed) fail(new TraceError('device-lost', `graphics device lost: ${info.message}`)); });
  device.addEventListener('uncapturederror', (event) => {
    const { error } = event;
    fail(error instanceof GPUOutOfMemoryError ? new TraceError('out-of-memory', error.message) : new Error(`WebGPU: ${error.message.slice(0, 600)}`));
  });

  const tracer = new WebGPUPathTracer(renderer);
  Object.assign(tracer, { renderToCanvas: false, synchronizeRenderSize: false, dynamicLowRes: false, renderDelay: 0, minSamples: 0, fadeDuration: 0, adaptiveFrameBudget: false, stableNoise: false, maxBounces: MAX_BOUNCES, maxFogBounces: 0 });
  tracer.setDenoiser(new AuxOnly() as unknown as OIDNDenoiser);
  const inner = (tracer as unknown as Internals)._pathTracer;
  let stage = '';
  tracer.addEventListener('progress', (e) => { stage = e.stage; });
  const target = new THREE.RenderTarget(1, 1, { type: THREE.FloatType, depthBuffer: false });
  const unpack = new UnpackAuxKernel().setWorkgroupSize(8, 8, 1);
  const albedo = createAuxImageTarget('albedo');
  const normal = createAuxImageTarget('normal');
  let denoiser: Promise<Denoiser> | null = null;

  /** 从头累积到 samples，返回预乘 alpha 的线性颜色，第一行是顶部 */
  async function accumulate(job: TraceJob, samples: number, seed: number, progress: TraceProgress): Promise<Float32Array> {
    const { view, scene } = job.scene;
    const { width, height, camera: from } = view;
    const camera = new PhysicalCamera(from.fov, from.aspect, from.near, from.far);
    from.matrixWorld.decompose(camera.position, camera.quaternion, camera.scale);
    camera.zoom = from.zoom;
    camera.bokehSize = view.bokeh;
    if (view.bokeh > 0) camera.focusDistance = view.focus;
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();

    tracer.frameBudget = Math.min(FRAME_BUDGET, width * height);
    tracer.setSize(width, height);
    tracer.maxSamples = samples;
    stage = '';
    await tracer.setScene(scene, camera);
    // 着色器编译好之前 renderSample 什么也不画；采样数在那之前也不能读
    // 这里不报进度：编译卡死时宿主的看门狗会终止
    while (stage !== 'rendering') {
      if (closed) throw new Error('path tracer is closed');
      tracer.renderSample();
      await pause(16);
    }
    tracer.reset();
    inner.globalSeed = seed;
    for (let round = 1; ; round++) {
      tracer.renderSample();
      await device.queue.onSubmittedWorkDone();
      if (closed) throw new Error('path tracer is closed');
      if (round % POLL) continue;
      const { finished, min, avg } = await tracer.getSampleCountsAsync();
      progress('trace', Math.min(1, avg / samples));
      if (finished >= 1 || min >= samples) break;
    }
    tracer.renderTo(target, { output: 'accumulated' });
    const out = new Float32Array((await renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height)) as Float32Array);
    for (let i = 0; i < out.length; i += 4) {
      const a = Math.min(1, Math.max(0, out[i + 3]!));
      for (let k = 0; k < 3; k++) {
        const c = out[i + k]! * a;
        out[i + k] = Number.isFinite(c) ? c : 0;
      }
      out[i + 3] = a;
    }
    return out;
  }

  /** 降噪一遍；image 不透明，第一行是顶部 */
  async function denoise(image: Float32Array<ArrayBuffer>, width: number, height: number, progress: (done: number) => void): Promise<Float32Array> {
    const net = await (denoiser ??= loadDenoiser(weights, { device, aux: true, hdr: true }));
    const color = device.createTexture({ size: [width, height], format: 'rgba32float', usage: TEXTURE_USAGE });
    const staging = device.createBuffer({ size: width * height * 16, usage: READBACK_USAGE });
    try {
      device.queue.writeTexture({ texture: color }, image, { bytesPerRow: width * 16, rowsPerImage: height }, [width, height]);
      const of = (t: THREE.Texture) => ({ data: backend.get(t).texture, width, height });
      // 不用 animation-frame：窗口最小化时它会停
      const { output } = await net.denoise({ color: { data: color, width, height }, albedo: of(albedo), normal: of(normal) }, { scheduling: 'event-loop', progress: ({ index, count }) => progress((index + 1) / count) });
      const encoder = device.createCommandEncoder();
      encoder.copyBufferToBuffer(output.data, 0, staging, 0, staging.size);
      device.queue.submit([encoder.finish()]);
      await staging.mapAsync(MAP_READ);
      return new Float32Array(staging.getMappedRange().slice(0));
    } finally {
      color.destroy();
      staging.destroy();
    }
  }

  async function trace(job: TraceJob, samples: number, seed: number, progress: TraceProgress): Promise<Float32Array> {
    const { width, height } = job.scene.view;
    const image = await accumulate(job, samples, seed, progress);
    // 先垫上天空再降噪：虚化的边缘才干净。天空第一行是底部，这里是顶部
    let clear = false;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const rest = 1 - image[i + 3]!;
        if (job.sky && rest > 0) {
          const s = ((height - 1 - y) * width + x) * 4;
          for (let k = 0; k < 4; k++) image[i + k]! += job.sky[s + k]! * rest;
        }
        if (image[i + 3]! < 1 - SURE) clear = true;
      }
    const { auxTarget } = inner;
    if (!auxTarget) throw new Error('path tracer has no auxiliary images');
    albedo.setSize(width, height, 1);
    normal.setSize(width, height, 1);
    unpack.auxTarget = auxTarget;
    unpack.albedoTarget = albedo;
    unpack.normalTarget = normal;
    renderer.compute(unpack.kernel, unpack.getDispatchSize(width, height));

    const passes = clear ? 2 : 1;
    progress('denoise', 1);
    const color = await denoise(opaque(image, (i, k) => image[i + k]!), width, height, () => progress('denoise', 1));
    // 降噪只管颜色：透明度当成一张灰图再降一遍，盖满和全空的地方不改
    const alpha = passes === 2 ? settleAlpha(image, await denoise(opaque(image, (i) => image[i + 3]!), width, height, () => progress('denoise', 1)), width, height, job.scene.view.bokeh > 0) : null;
    const out = new Float32Array(image.length);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const o = ((height - 1 - y) * width + x) * 4;
        const a = alpha ? alpha[y * width + x]! : 1;
        // 完全透明的地方不留降噪剩下的一点颜色
        const keep = a > 1 / 512 ? 1 : 0;
        for (let k = 0; k < 3; k++) out[o + k] = Math.max(0, color[i + k]!) * keep;
        out[o + 3] = a * keep;
      }
    return out;
  }

  return {
    trace: (...args) => Promise.race([trace(...args), failed]),
    dispose() {
      closed = true;
      void denoiser?.then((net) => net.dispose(), () => undefined);
      tracer.dispose();
      unpack.dispose();
      albedo.dispose();
      normal.dispose();
      target.dispose();
      renderer.dispose();
      device.destroy();
    },
  };
}

function opaque(image: Float32Array, at: (i: number, k: number) => number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(image.length);
  for (let i = 0; i < out.length; i += 4) {
    for (let k = 0; k < 3; k++) out[i + k] = at(i, k);
    out[i + 3] = 1;
  }
  return out;
}

import * as THREE from 'three';
import { sameShaderProgram, shaderIssueOf, type LoadRequest, type RenderMode, type ShaderIssue, type ShaderProgram, type ShaderPackData, type ShaderScene, type ShaderSettings } from '@allay/template-sdk';
import { prepare, type Pack } from './programs';
import { RemoteShader } from './remote';
import { rehearse } from './rehearse';
import { ShaderRenderer, WARMUPS, type Sampling } from './render';
import { splitScene } from './scene';
import { closeTextures, decodeTextures, type TextureSources } from './textures';

/** 高质量导出：每个输出帧至少平均这么多个样本，抖动和噪点就看不出来了 */
const HIGH_SAMPLES = 16;
/** 高质量导出：有历史缓冲的包先画这么多遍 */
const HIGH_WARMUP = 48;

/** 工程可以覆盖天气；跟随图层时只从工程取群系和强度系数，不积累上一帧的湿度。 */
export function sceneClimate(project: ShaderScene['climate'], animation: ShaderScene['climate']): ShaderScene['climate'] {
  if (!project) return animation;
  if (project.weather !== 'animation') return project;
  return { biome: project.biome ?? animation?.biome, weather: animation?.weather ?? 'clear', strength: (animation?.strength ?? 0) * project.strength };
}

/** 试画让显卡重置时，浏览器会把主画面的上下文也一起丢掉，过一会儿自动恢复，Three 随后重新上传。要等它回来才能接着画 */
async function restored(renderer: THREE.WebGLRenderer) {
  const gl = renderer.getContext();
  // 丢失的通知是异步来的，先让它到
  await new Promise((resolve) => { setTimeout(resolve, 50); });
  for (let i = 0; i < 100 && gl.isContextLost(); i++) await new Promise((resolve) => { setTimeout(resolve, 100); });
  if (gl.isContextLost()) throw new Error('WebGL context lost');
}

/** 链接程序归 Worker 所有。场景和光照可独立替换，模板只收到公开设定的副本。 */
export class ShaderWorld {
  private pack?: Pack;
  private images: TextureSources = new Map();
  private settings?: ShaderSettings;
  private version?: number;
  private active?: ShaderRenderer;
  /** WebGL2 画不了的包交给独立的 OpenGL 进程。和 active 只会有一个 */
  private remote?: RemoteShader;
  /** 宿主给的通道，接到独立的 OpenGL 进程。那边的包由宿主按用户的选择给，这里报的只供核对。打不开时抛出原因 */
  openPort?: (program: ShaderProgram) => Promise<MessagePort>;
  private fps = 60;
  private strict = false;
  /** 历史缓冲里是哪个场景的画面。换输出帧或换场景时清空，历史从零开始 */
  private history?: THREE.Scene;
  private readonly lamp = new THREE.PointLight();
  private loadIssue?: ShaderIssue;
  issue?: ShaderIssue;
  /** 这一输出帧里光影确实画过世界物体。只画天空不算：几何程序还没被驱动编译 */
  drawn = false;
  scene?: ShaderScene;
  /** 这一帧里三维场景的合成已经画过天空，主画面没有方块时不再画一层 */
  private skyDrawn = false;

  /** 当前这个包装载时的提示（不影响装载，画面可能因此不同） */
  get warnings(): readonly string[] { return this.pack?.warnings ?? []; }
  resetScene() {
    this.active?.resetScene();
    this.remote?.resetScene();
    this.scene = undefined;
  }
  beginFrame() {
    this.history = undefined;
    this.skyDrawn = false;
    this.drawn = false;
    this.issue = this.settings?.enabled ? this.loadIssue : undefined;
  }
  /** 画面要等独立进程，帧管线走异步 */
  get remoted() { return !!this.remote && !!this.settings?.enabled; }
  get pending() { return this.remote?.pending ?? false; }
  private sampling: Omit<Required<Sampling>, 'glow'> = { samples: 1, sample: 0, more: false };
  /** 至少预热几遍 */
  private extra = 0;
  /** 开始画一个输出帧的第 index 个子帧，共 count 个 */
  beginPass(index = 0, count = 1, mode: RenderMode = 'realtime') {
    // 子帧本身也是样本，高质量时补到至少 HIGH_SAMPLES 个
    const samples = mode === 'high' ? Math.max(1, Math.ceil(HIGH_SAMPLES / count)) : 1;
    this.sampling = { samples, sample: index * samples, more: index < count - 1 };
    this.extra = mode === 'high' ? HIGH_WARMUP : 0;
    this.remote?.begin();
  }
  endPass() { this.remote?.finish(); }
  /** 失败时记下原因，不抛出：重画这一步时按普通方式画，导出则在那里报错 */
  async settle() {
    try { await this.remote?.settle(); } catch (error) {
      this.release();
      this.issue = this.loadIssue = { code: 'draw', detail: String(error).slice(0, 2048) };
    }
  }
  update(settings: ShaderSettings) {
    if (!sameShaderProgram(this.settings, settings)) throw new Error('Shader program changed');
    if (!settings.enabled && this.settings?.enabled) { this.active?.suspend(); this.remote?.suspend(); }
    this.settings = settings;
    if (settings.enabled && !this.pack) this.loadIssue ??= { code: 'missing' };
    this.beginFrame();
    return this.issue;
  }
  async load(shader: LoadRequest['shader'], renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, fps: number, strict: boolean) {
    this.fps = fps;
    this.strict = strict;
    if (shader && this.pack && sameShaderProgram(this.settings, shader.settings) &&
        (!shader.settings.enabled || this.version === shader.data?.mcVersion)) {
      this.update(shader.settings);
      return;
    }
    this.dispose();
    this.settings = shader?.settings;
    if (!shader?.settings.enabled) return;
    if (!shader.data) {
      this.issue = this.loadIssue = { code: 'missing' };
      return;
    }
    try {
      try {
        this.pack = prepare(shader.data, shader.settings.options, false, shader.settings.dimension);
        this.images = await decodeTextures(this.pack, shader.data);
        this.warmup = this.tryOut(shader.settings, shader.data.mcVersion, this.pack, this.images);
        this.resize(renderer, target);
      } catch (error) {
        this.release();
        await restored(renderer);
        if (!this.openPort) throw error;
        await this.connect(shader.data, shader.settings, renderer, target, error);
      }
      this.version = shader.data.mcVersion;
    } catch (error) {
      this.release();
      this.issue = this.loadIssue = shaderIssueOf(error) ?? { code: 'load', detail: String(error).slice(0, 2048) };
    }
  }
  private warmup?: number;
  private readonly tried = new Map<string, { failure?: unknown; warmup?: number }>();
  /** 同一套选项只试一次，成败都记着：重新装载工程和换尺寸不再多等 */
  private tryOut({ packId, options }: ShaderSettings, version: number, pack: Pack, images: TextureSources) {
    const key = JSON.stringify([packId, version, pack.dimension, Object.entries(options).sort()]);
    let result = this.tried.get(key);
    if (!result) {
      try { result = { warmup: rehearse(pack, images) }; } catch (failure) { result = { failure }; }
      this.tried.set(key, result);
    }
    if (result.failure) throw result.failure;
    return result.warmup;
  }
  /** reason 是 WebGL2 画不了的原因。这台电脑也开不了 OpenGL 进程时两个原因都要告诉用户 */
  private async connect(data: ShaderPackData, { packId, options, dimension }: ShaderSettings, renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, reason: unknown) {
    const pack = prepare(data, options, true, dimension);
    const images = await decodeTextures(pack, data);
    let remote: RemoteShader | undefined;
    try {
      const port = await this.openPort!({ packId, options, dimension }).catch((error: unknown) => {
        throw Object.assign(new Error('no native renderer'), { shaderIssue: { code: 'native', detail: `${error instanceof Error ? error.message : String(error)}\n${reason instanceof Error ? reason.message : String(reason)}`.slice(0, 2048) } satisfies ShaderIssue });
      });
      remote = new RemoteShader(renderer, port, target.width, target.height);
      await remote.load(images);
    } catch (error) {
      remote?.dispose();
      throw error;
    } finally { closeTextures(images); }
    this.pack = pack;
    this.remote = remote;
  }
  private resize(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget) {
    if (this.remote) {
      if (this.remote.width === target.width && this.remote.height === target.height) return;
      this.history = undefined;
      this.remote.resize(target.width, target.height);
      return;
    }
    if (this.active?.width === target.width && this.active.height === target.height) return;
    if (this.active) {
      // 三维场景的合成可以和主画面不一样大。程序照用，只换渲染目标
      this.history = undefined;
      this.active.resize(target.width, target.height);
      return;
    }
    this.active = new ShaderRenderer(renderer, this.pack!, target.width, target.height, this.images);
  }
  private ordinary(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, light: ShaderScene['light']) {
    if (!light?.level) return false;
    camera.updateWorldMatrix(true, false);
    this.lamp.position.fromArray(light.position).applyMatrix4(camera.matrixWorld);
    this.lamp.color.set(light.color ?? '#ffffff');
    this.lamp.intensity = light.level / 15;
    this.lamp.distance = light.level;
    this.lamp.decay = 0;
    scene.add(this.lamp);
    try { renderer.render(scene, camera); } finally { scene.remove(this.lamp); }
    return true;
  }
  render(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, scene: THREE.Scene, camera: THREE.Camera, t: number) {
    if (this.strict && this.loadIssue && this.settings?.enabled) throw Object.assign(new Error(this.loadIssue.code), { shaderIssue: this.loadIssue });
    const interval = this.settings?.interval ?? this.scene?.interval;
    if (interval && (t < interval.from || t > interval.to)) return false;
    const light = this.settings?.light ?? this.scene?.light;
    if (!this.settings?.enabled || !this.pack) return this.ordinary(renderer, scene, camera, light);
    return this.draw(renderer, target, scene, camera, t, light) ?? this.ordinary(renderer, scene, camera, light);
  }
  /** 时刻 t 的三维场景是不是交给光影画。是的话仍可能因为没有世界物体或出错而没画成（renderComposition 返回 false） */
  takesComposition(t: number): boolean {
    const interval = this.settings?.interval ?? this.scene?.interval;
    return this.settings?.enabled === true && !!this.pack && !(interval && (t < interval.from || t > interval.to));
  }
  /**
   * 画一个三维场景（带灯光的离屏合成）。返回 false 时由合成器照常画，画成时说明画没画光影自己的天空。
   * 太阳由光影的世界时间决定，场景里的点光源换成方块光。画完 target 里的深度是世界物体按原相机的深度：
   * 光影在自己的缓冲里画，最后只覆盖颜色。beforeOverlay 在画光影不管的东西之前调用。
   */
  renderComposition(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, scene: THREE.Scene, camera: THREE.Camera, t: number, points: readonly THREE.Vector4[], beforeOverlay?: () => void): false | 'sky' | 'noSky' {
    if (!this.takesComposition(t)) return false;
    if (!this.draw(renderer, target, scene, camera, t, undefined, points, beforeOverlay)) return false;
    const sky = this.settings?.sky === true;
    this.skyDrawn ||= sky;
    return sky ? 'sky' : 'noSky';
  }
  /** 没有可画的世界物体时返回 false；画失败时清空目标并返回 undefined */
  private draw(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, scene: THREE.Scene, camera: THREE.Camera, t: number, light: ShaderScene['light'], points: readonly THREE.Vector4[] = [], beforeOverlay?: () => void) {
    // 前面的画面还没回来：这一步反正要重画，后面的场景可能还要用到前面的结果
    if (this.pending) return true;
    const layers = splitScene(scene, camera);
    // 模板自己铺了底色或做了天空时不画
    const sky = this.settings?.sky === true && !scene.background && !layers.world.some((draw) => draw.info.layer.startsWith('sky'));
    // 方块还没出现或已经离开的时刻也要有天空，否则它会突然闪出来
    if (!layers.world.length && (!sky || this.skyDrawn)) return false;
    try {
      this.resize(renderer, target);
      renderer.setRenderTarget(target);
      layers.onlyWorld();
      renderer.render(scene, camera);
      const settings = { light, worldTime: this.settings?.worldTime ?? this.scene?.worldTime, climate: sceneClimate(this.settings?.climate, this.scene?.climate) };
      const fresh = this.history !== scene;
      const sampling = { ...this.sampling, glow: !sky };
      if (this.active) this.active.warmup = Math.max(this.warmup ?? 0, this.extra);
      if (this.remote) this.remote.warmup = Math.max(WARMUPS[3], this.extra);
      if (this.remote) {
        if (!this.remote.render(target, camera, layers.world, settings, t, this.fps, fresh, points, sky, sampling)) {
          this.history = scene;
          return true;
        }
      } else {
        this.active!.render(target, camera, layers.world, settings, t, this.fps, fresh, points, sky, sampling);
        this.history = scene;
      }
      this.drawn ||= layers.world.length > 0;
      if (layers.overlay.length) {
        layers.onlyOverlay();
        beforeOverlay?.();
        renderer.render(scene, camera);
      }
      return true;
    } catch (error) {
      if (this.remote) this.release();
      this.active?.dispose();
      this.active = undefined;
      this.issue = { code: 'draw', detail: String(error).slice(0, 2048) };
      if (this.strict) throw Object.assign(new Error('Shader draw failed'), { shaderIssue: this.issue });
      renderer.setRenderTarget(target);
      renderer.clear(true, true, false);
    } finally { layers.restore(); }
    return undefined;
  }
  private release() {
    this.active?.dispose();
    this.active = undefined;
    this.remote?.dispose();
    this.remote = undefined;
    closeTextures(this.images);
    this.pack = undefined;
    this.version = undefined;
  }
  dispose() {
    this.release();
    this.settings = undefined;
    this.loadIssue = this.issue = undefined;
    this.scene = undefined;
  }
}

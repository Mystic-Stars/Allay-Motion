import * as THREE from 'three';
import { sameShaderProgram, shaderIssueOf, type LoadRequest, type ShaderIssue, type ShaderScene, type ShaderSettings } from '@allay/template-sdk';
import { prepare, type Pack } from './programs';
import { ShaderRenderer } from './render';
import { splitScene } from './scene';
import { decodeTextures } from './targets';

/** 链接程序归 Worker 所有。场景和光照可独立替换，模板只收到公开设定的副本。 */
export class ShaderWorld {
  private pack?: Pack;
  private images = new Map<string, ImageBitmap>();
  private settings?: ShaderSettings;
  private version?: number;
  private active?: ShaderRenderer;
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
    this.scene = undefined;
  }
  beginFrame() {
    this.history = undefined;
    this.skyDrawn = false;
    this.drawn = false;
    this.issue = this.settings?.enabled ? this.loadIssue : undefined;
  }
  update(settings: ShaderSettings) {
    if (!sameShaderProgram(this.settings, settings)) throw new Error('Shader program changed');
    if (!settings.enabled && this.settings?.enabled) this.active?.suspend();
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
      this.version = shader.data.mcVersion;
      this.pack = prepare(shader.data, shader.settings.options);
      this.images = await decodeTextures(this.pack, shader.data);
      this.resize(renderer, target);
    } catch (error) {
      this.release();
      this.issue = this.loadIssue = shaderIssueOf(error) ?? { code: 'load', detail: String(error).slice(0, 2048) };
    }
  }
  private resize(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget) {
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
      this.active!.render(target, camera, layers.world, { light, worldTime: this.settings?.worldTime ?? this.scene?.worldTime }, t, this.fps, this.history !== scene, points, sky);
      this.history = scene;
      this.drawn ||= layers.world.length > 0;
      if (layers.overlay.length) {
        layers.onlyOverlay();
        beforeOverlay?.();
        renderer.render(scene, camera);
      }
      return true;
    } catch (error) {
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
    for (const bitmap of this.images.values()) bitmap.close();
    this.images.clear();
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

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
  private readonly lamp = new THREE.PointLight();
  private loadIssue?: ShaderIssue;
  issue?: ShaderIssue;
  scene?: ShaderScene;

  resetScene() {
    this.active?.resetScene();
    this.scene = undefined;
  }
  beginFrame() { this.issue = this.settings?.enabled ? this.loadIssue : undefined; }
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
    this.active?.dispose();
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
    const layers = splitScene(scene, camera);
    if (!layers.world.length) return false;
    try {
      this.resize(renderer, target);
      renderer.setRenderTarget(target);
      layers.onlyWorld();
      renderer.render(scene, camera);
      this.active!.render(target, camera, layers.world, { light, worldTime: this.settings.worldTime ?? this.scene?.worldTime }, t, this.fps);
      if (layers.overlay.length) {
        layers.onlyOverlay();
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
    return this.ordinary(renderer, scene, camera, light);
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

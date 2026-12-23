// 引擎一侧：把场景做成快照发给独立渲染进程，收回像素，再按引擎自己画的覆盖率合成。
// 渲染是异步的：第一次画到某一步时发出请求、返回 false，等 settle() 后同一步重画时直接用收到的结果。
import * as THREE from 'three';
import type { ShaderPackData, ShaderScene } from '@allay/template-sdk';
import { surfaceOf } from '../lighting';
import { Device, type GL, type Image } from './device';
import { Geometry } from './geometry';
import { hostReplySchema, type FrameRequest, type HostReply, type HostRequest } from '@allay/template-sdk';
import { mapOf, overlayOf, resolve, uvMatrix, type Sampling } from './render';
import type { Draw } from './scene';
import type { TextureSources } from './textures';

type Pending = { resolve(reply: HostReply): void; reject(error: Error): void };
const ATTRIBUTES = ['position', 'normal', 'uv', 'color', 'blockId'] as const;

// 模板脚本和引擎同在一个 Worker 里，能改内置对象的原型。装载模板之前先留下这些函数，端口也只放在私有字段里，
// 让它更难拿到端口或改掉消息。真正的边界在渲染进程那一侧（session.ts、verify.ts）。
const { apply } = Reflect;
const { postMessage, close, start } = MessagePort.prototype;
const { addEventListener } = EventTarget.prototype;

export class RemoteShader {
  readonly #port: MessagePort;
  private readonly waiting = new Map<number, Pending>();
  private readonly geometries = new Map<number, string>();
  private readonly ids = new WeakMap<THREE.BufferGeometry, { blockAt: Draw['info']['blockAt']; id: number }[]>();
  private lastId = 0;
  private readonly textures = new Map<number, number>();
  private seq = 0;
  /** 这一步里第几次画：离屏合成和主画面各算一次 */
  private slot = 0;
  private readonly results: Uint8Array[] = [];
  private readonly requests: Promise<void>[] = [];
  private closed?: Error;
  warmup?: number;
  /** 渲染进程用的显卡，诊断用 */
  device = '';
  private readonly dev: Device;
  private readonly gl: GL;
  private readonly program;
  private readonly screen: Geometry;
  private buffers?: { width: number; height: number; coverage: Image; result: Image };

  constructor(private readonly renderer: THREE.WebGLRenderer, port: MessagePort, public width: number, public height: number) {
    this.#port = port;
    this.gl = renderer.getContext() as GL;
    this.dev = new Device(this.gl);
    this.program = this.dev.link(resolve);
    this.screen = new Geometry(this.dev, { block: new Map(), item: new Map(), entity: new Map() });
    renderer.resetState();
    const listen = (type: string, listener: (event: MessageEvent<unknown>) => void) => { apply(addEventListener, port, [type, listener]); };
    listen('message', (event) => {
      const reply = hostReplySchema.safeParse(event.data);
      if (!reply.success) { this.fail(new Error('invalid reply from the shader process')); return; }
      const entry = this.waiting.get(reply.data.seq);
      this.waiting.delete(reply.data.seq);
      if (reply.data.type === 'error') entry?.reject(new Error(reply.data.message));
      else entry?.resolve(reply.data);
    });
    listen('messageerror', () => this.fail(new Error('unreadable reply from the shader process')));
    listen('close', () => this.fail(new Error('the shader process exited')));
    apply(start, port, []);
  }
  private fail(error: Error) {
    this.closed ??= error;
    for (const entry of this.waiting.values()) entry.reject(this.closed);
    this.waiting.clear();
  }
  #send(message: HostRequest) { apply(postMessage, this.#port, [message]); }
  private ask(message: Extract<HostRequest, { seq: number }>): Promise<HostReply> {
    return new Promise((resolve, reject) => {
      if (this.closed) { reject(this.closed); return; }
      this.waiting.set(message.seq, { resolve, reject });
      this.#send(message);
    });
  }
  async load(data: ShaderPackData, options: Record<string, string>, images: TextureSources) {
    const plain: Extract<HostRequest, { type: 'load' }>['images'] = [];
    for (const [key, source] of images) {
      if (source === 'lightmap') { plain.push([key, source]); continue; }
      const { pixels } = source;
      plain.push([key, { ...source, pixels: 'data' in pixels ? pixels : this.pixels(pixels, pixels.width, pixels.height) }]);
    }
    const reply = await this.ask({ type: 'load', seq: ++this.seq, data, options, images: plain, width: this.width, height: this.height });
    if (reply.type === 'ready') this.device = reply.renderer;
  }
  /** 直接从 WebGL 读回字节，不经过二维画布，半透明像素的颜色不会损失 */
  private pixels(source: TexImageSource, width: number, height: number) {
    const { gl } = this;
    const texture = gl.createTexture(), framebuffer = gl.createFramebuffer();
    const data = new Uint8Array(width * height * 4);
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    for (const name of [gl.UNPACK_FLIP_Y_WEBGL, gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, gl.UNPACK_ROW_LENGTH, gl.UNPACK_SKIP_ROWS, gl.UNPACK_SKIP_PIXELS]) gl.pixelStorei(name, 0);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.deleteFramebuffer(framebuffer);
    gl.deleteTexture(texture);
    this.renderer.resetState();
    return { width, height, data };
  }
  get pending() { return this.requests.length > 0; }
  /** 开始画（或重画）一步 */
  begin() { this.slot = 0; }
  /** 这一步画完了，丢掉用过的结果 */
  finish() { this.slot = 0; this.results.length = 0; }
  async settle() {
    try { await Promise.all(this.requests); } finally { this.requests.length = 0; }
  }
  resetScene() {
    this.geometries.clear();
    this.textures.clear();
    if (!this.closed) this.#send({ type: 'reset' });
  }
  suspend() {
    this.resetScene();
    if (!this.closed) this.#send({ type: 'suspend' });
    this.buffers = undefined;
    this.dev.release('targets');
  }
  resize(width: number, height: number) { this.width = width; this.height = height; }
  dispose() {
    this.fail(new Error('shader pack closed'));
    // 没等到的请求已经没人要了
    for (const request of this.requests) request.catch(() => undefined);
    apply(close, this.#port, []);
    this.dev.dispose();
  }

  /** 还没有结果时返回 false。target 里要先有引擎画好的覆盖率 */
  render(target: THREE.WebGLRenderTarget, camera: THREE.Camera, draws: Draw[], settings: ShaderScene, t: number, fps: number, fresh: boolean, points: readonly THREE.Vector4[], opaque: boolean, sampling: Required<Sampling>): boolean {
    const slot = this.slot++;
    const result = this.results[slot];
    if (result) { this.composite(target, result, opaque, sampling.glow); return true; }
    const request = this.snapshot(camera, draws, settings, t, fps, fresh, points, opaque, sampling);
    const reply = this.ask(request).then((r) => { if (r.type === 'pixels' && r.data.length === request.width * request.height * 4) this.results[slot] = r.data; else throw new Error('unexpected reply from the shader process'); });
    // 真正的错误由 settle() 抛出，这里只防止先到的拒绝没人接
    reply.catch(() => undefined);
    this.requests.push(reply);
    return false;
  }
  private composite(target: THREE.WebGLRenderTarget, pixels: Uint8Array, opaque: boolean, glow: boolean) {
    const { gl, dev, renderer, width, height } = this;
    if (this.buffers?.width !== width || this.buffers.height !== height) {
      dev.release('targets');
      this.buffers = { width, height, coverage: dev.image(width, height, 'RGBA16F'), result: dev.image(width, height, 'RGB10_A2') };
    }
    const { coverage, result } = this.buffers;
    try {
      renderer.setRenderTarget(target);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, coverage.handle);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height);
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
      for (const name of [gl.UNPACK_FLIP_Y_WEBGL, gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, gl.UNPACK_ROW_LENGTH, gl.UNPACK_SKIP_ROWS, gl.UNPACK_SKIP_PIXELS]) gl.pixelStorei(name, 0);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.bindTexture(gl.TEXTURE_2D, result.handle);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.UNSIGNED_INT_2_10_10_10_REV, new Uint32Array(pixels.buffer, pixels.byteOffset, width * height));
      gl.bindVertexArray(dev.vao);
      gl.viewport(0, 0, width, height);
      gl.colorMask(true, true, true, true);
      for (const name of [gl.SCISSOR_TEST, gl.BLEND, gl.CULL_FACE, gl.DEPTH_TEST]) gl.disable(name);
      gl.depthMask(false);
      dev.bind(this.program, { blended: false, opaque, linear: false, glow: glow ? 2 : 0 }, (name) => name === 'coverage' ? coverage : result);
      this.screen.screen(this.program);
      const code = gl.getError();
      if (code !== gl.NO_ERROR) throw new Error(`resolve: WebGL 0x${code.toString(16)}`);
    } finally {
      for (let i = 0; i < dev.bound; i++) gl.bindSampler(i, null);
      gl.bindVertexArray(null);
      renderer.resetState();
      renderer.setRenderTarget(target);
    }
  }

  private snapshot(camera: THREE.Camera, draws: Draw[], settings: ShaderScene, t: number, fps: number, fresh: boolean, points: readonly THREE.Vector4[], opaque: boolean, sampling: Required<Sampling>): FrameRequest {
    const geometries: FrameRequest['geometries'] = [], textures: FrameRequest['textures'] = [];
    const out: FrameRequest['draws'] = [];
    for (const { mesh, info } of draws) {
      const geometry = mesh.geometry as THREE.BufferGeometry;
      if (!geometry.getAttribute('position')) throw new Error('Unsupported vertex count');
      const id = this.geometryId(geometry, info);
      this.geometry(id, geometry, info, geometries);
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const instanced = mesh instanceof THREE.InstancedMesh ? mesh : undefined;
      if (instanced && !instanced.count) continue;
      const count = instanced?.count ?? 0;
      const opacity = geometry.getAttribute('instanceOpacity');
      const available = geometry.index?.count ?? geometry.getAttribute('position').count;
      const first = Math.min(available, Math.max(0, geometry.drawRange.start));
      out.push({
        mesh: mesh.id, geometry: id, grouped: Array.isArray(mesh.material), matrix: [...mesh.matrixWorld.elements],
        range: [first, Math.max(0, Math.min(available - first, geometry.drawRange.count))], layer: info.layer, block: info.id, transform: info.transform?.() ?? undefined,
        materials: list.map((material) => this.material(material, textures)),
        ...(instanced && { instances: { count, matrix: (instanced.instanceMatrix.array as Float32Array).slice(0, count * 16), color: instanced.instanceColor ? (instanced.instanceColor.array as Float32Array).slice(0, count * instanced.instanceColor.itemSize) : undefined, opacity: opacity ? (opacity.array as Float32Array).slice(0, count) : undefined } }),
      });
    }
    return {
      type: 'frame', seq: ++this.seq, width: this.width, height: this.height, camera: { projection: [...camera.projectionMatrix.elements], world: [...camera.matrixWorld.elements] },
      scene: { light: settings.light, worldTime: settings.worldTime }, t, fps, warmup: this.warmup, sampling, fresh, opaque, points: points.map((p) => p.toArray()), geometries, textures, draws: out,
    };
  }
  /** 同一份几何配上不同的方块对照表，在那边算两份 */
  private geometryId(geometry: THREE.BufferGeometry, { blockAt }: Draw['info']) {
    let table = this.ids.get(geometry);
    if (!table) this.ids.set(geometry, table = []);
    let entry = table.find((e) => e.blockAt === blockAt);
    if (!entry) table.push(entry = { blockAt, id: ++this.lastId });
    return entry.id;
  }
  private geometry(id: number, geometry: THREE.BufferGeometry, info: Draw['info'], out: FrameRequest['geometries']) {
    const { index } = geometry;
    const attributes = ATTRIBUTES.flatMap((name) => { const a = geometry.getAttribute(name); return a instanceof THREE.BufferAttribute ? [{ name, a }] : []; });
    const stamp = `${attributes.map(({ name, a }) => `${name}${a.version}:${a.array.length}`).join()}/${index?.version}:${index?.array.length}/${geometry.groups.length}`;
    if (this.geometries.get(id) === stamp) return;
    this.geometries.set(id, stamp);
    const ids = geometry.getAttribute('blockId');
    let blocks: FrameRequest['geometries'][number]['blocks'];
    if (ids && info.blockAt && info.centerAt) {
      const cells = new Set<number>();
      for (let i = 0; i < ids.count; i++) cells.add(ids.getX(i));
      const list = [...cells];
      blocks = { names: list.map((i) => info.blockAt!(i)), cells: Uint32Array.from(list), centers: Float32Array.from(list.flatMap((i) => info.centerAt!(i))) };
    }
    const available = index?.count ?? geometry.getAttribute('position').count;
    const box = geometry instanceof THREE.BoxGeometry ? geometry.parameters : undefined;
    out.push({
      id, attributes: attributes.map(({ name, a }) => ({ name, size: a.itemSize, version: a.version, array: a.array as Float32Array })),
      index: index ? index.array as Uint32Array : undefined, indexVersion: index?.version ?? 0,
      groups: geometry.groups.filter((g) => g.start >= 0 && g.start < available && g.count > 0).map(({ start, count, materialIndex }) => ({ start, count: Math.min(count, available - start), materialIndex })), faceShade: geometry.userData.faceShade instanceof Float32Array ? geometry.userData.faceShade : undefined,
      box: box && [box.width, box.height, box.depth], blocks,
    });
  }
  private material(material: THREE.Material, textures: FrameRequest['textures']): FrameRequest['draws'][number]['materials'][number] {
    const shader = material instanceof THREE.ShaderMaterial;
    const { color } = material as THREE.MeshBasicMaterial;
    const texture = mapOf(material);
    let map: number | undefined;
    if (texture) {
      const image = texture.image as { width: number; height: number; data?: ArrayBufferView } | undefined;
      if (image?.width && image.height) {
        map = texture.id;
        if (this.textures.get(texture.id) !== texture.version) {
          this.textures.set(texture.id, texture.version);
          const { width, height } = image;
          const data = image.data ? new Uint8Array(image.data.buffer, image.data.byteOffset, image.data.byteLength).slice() : this.pixels(image as TexImageSource, width, height).data;
          textures.push({ id: texture.id, version: texture.version, width, height, data, mips: texture.generateMipmaps, nearest: texture.magFilter === THREE.NearestFilter, wrap: [texture.wrapS, texture.wrapT] });
        }
      }
      if (texture.matrixAutoUpdate) texture.updateMatrix();
    }
    const render: unknown = material.userData.render;
    const tint: unknown = shader ? material.uniforms.tint?.value : undefined;
    return {
      id: material.id, shader, visible: material.visible, color: color instanceof THREE.Color ? color.toArray() : [1, 1, 1], opacity: material.opacity, transparent: material.transparent, alphaTest: material.alphaTest,
      side: material.side, render: typeof render === 'string' ? render : undefined, map, uv: [...uvMatrix(material).elements], surface: surfaceOf(material).toArray(),
      tint: tint instanceof THREE.Vector3 ? tint.toArray() : undefined, overlay: shader ? overlayOf(material) : undefined,
    };
  }
}

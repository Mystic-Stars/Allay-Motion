// 独立渲染进程的一侧：按快照重建 Three 的几何和材质，交给和 WebGL2 相同的 ShaderRenderer 去画。
// 一个引擎对应一个会话，各自的光影包、渲染目标互不相干，共用同一个 OpenGL 上下文。
import * as THREE from 'three';
import { surfaceOf } from '../lighting';
import type { NativeGL } from './device';
import { prepare, type Driver } from './programs';
import { hostRequestSchema, type FrameRequest, type HostPort } from '@allay/template-sdk';
import { ShaderRenderer } from './render';
import type { Draw, Layer } from './scene';
import type { TextureSources } from './textures';

interface Mesh { mesh: THREE.Mesh; instanced: boolean }

export class HostSession {
  private renderer?: ShaderRenderer;
  private readonly geometries = new Map<number, { geometry: THREE.BufferGeometry; blocks?: Pick<Layer, 'blockAt' | 'centerAt'> }>();
  private readonly textures = new Map<number, THREE.DataTexture>();
  private readonly materials = new Map<number, THREE.Material>();
  private readonly meshes = new Map<number, Mesh>();
  constructor(private readonly gl: NativeGL & Driver, private readonly port: HostPort) {}

  receive(raw: unknown) {
    const parsed = hostRequestSchema.safeParse(raw);
    const seq = parsed.success && 'seq' in parsed.data ? parsed.data.seq : seqOf(raw);
    try {
      if (!parsed.success) throw new Error(`invalid request: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
      const request = parsed.data;
      if (request.type === 'reset') this.reset();
      else if (request.type === 'suspend') { this.reset(); this.renderer?.suspend(); }
      else if (request.type === 'load') {
        this.dispose();
        const surface = { getContext: () => this.gl, resetState() { /* 没有别人用这个上下文 */ }, setRenderTarget() { /* 结果留在自己的缓冲里 */ } };
        this.renderer = new ShaderRenderer(surface, prepare(request.data, request.options, this.gl), request.width, request.height, new Map(request.images) as TextureSources);
        this.port.post({ type: 'ready', seq, renderer: this.gl.renderer.slice(0, 512) });
      } else {
        const data = this.frame(request);
        this.port.post({ type: 'pixels', seq, data }, [data.buffer]);
      }
    } catch (error) {
      this.port.post({ type: 'error', seq, message: String(error).slice(0, 4096) });
    }
  }
  private frame(request: FrameRequest) {
    const { renderer } = this;
    if (!renderer) throw new Error('no shader pack loaded');
    if (renderer.width !== request.width || renderer.height !== request.height) renderer.resize(request.width, request.height);
    for (const texture of request.textures) this.putTexture(texture);
    for (const geometry of request.geometries) this.putGeometry(geometry);
    const draws = request.draws.map((draw) => this.draw(draw));
    const camera = new THREE.Camera();
    camera.projectionMatrix.fromArray(request.camera.projection);
    camera.matrixWorld.fromArray(request.camera.world);
    if (request.warmup !== undefined) renderer.warmup = request.warmup;
    renderer.render(null, camera, draws, request.scene, request.t, request.fps, request.fresh, request.points.map((p) => new THREE.Vector4().fromArray(p)), request.opaque, request.sampling);
    const out = new Uint8Array(request.width * request.height * 4);
    renderer.read(out);
    return out;
  }
  private putTexture({ id, version, width, height, data, mips, nearest, wrap }: FrameRequest['textures'][number]) {
    if (data.length !== width * height * 4) throw new Error('invalid texture data');
    let texture = this.textures.get(id);
    if (!texture) {
      texture = new THREE.DataTexture(data, width, height);
      this.textures.set(id, texture);
    } else texture.image = { data, width, height } as typeof texture.image;
    texture.generateMipmaps = mips;
    texture.magFilter = nearest ? THREE.NearestFilter : THREE.LinearFilter;
    [texture.wrapS, texture.wrapT] = wrap as [THREE.Wrapping, THREE.Wrapping];
    texture.version = version;
  }
  private putGeometry(put: FrameRequest['geometries'][number]) {
    let entry = this.geometries.get(put.id);
    if (!entry) {
      const geometry = put.box ? new THREE.BoxGeometry(...put.box as [number, number, number]) : new THREE.BufferGeometry();
      for (const name of Object.keys(geometry.attributes)) geometry.deleteAttribute(name);
      this.geometries.set(put.id, entry = { geometry });
    }
    const { geometry } = entry;
    const count = put.attributes.find((a) => a.name === 'position');
    for (const { name, size, version, array } of put.attributes) {
      if (count && array.length / size !== count.array.length / count.size) throw new Error(`invalid attribute ${name}`);
      const attribute = new THREE.BufferAttribute(array, size);
      attribute.version = version;
      geometry.setAttribute(name, attribute);
    }
    // 下标越界会让驱动读到别处的内存
    const vertices = count ? count.array.length / count.size : 0;
    if (put.index) for (const i of put.index) if (i >= vertices) throw new Error('index out of range');
    const index = put.index ? new THREE.BufferAttribute(put.index, 1) : null;
    if (index) index.version = put.indexVersion;
    geometry.setIndex(index);
    geometry.groups = put.groups.map((g) => ({ ...g }));
    geometry.userData.faceShade = put.faceShade;
    geometry.boundingBox = null;
    if (put.blocks) {
      const { names, cells, centers } = put.blocks;
      const blocks = new Map<number, { name: string; at: [number, number, number] }>(names.map((name, i) => [cells[i]!, { name, at: [centers[i * 3]!, centers[i * 3 + 1]!, centers[i * 3 + 2]!] }]));
      // 顶点流按 blockAt 缓存，要一直是同一个函数
      entry.blocks = { blockAt: (i) => blocks.get(i)?.name ?? '', centerAt: (i) => blocks.get(i)?.at ?? [0, 0, 0] };
    }
  }
  private material(put: FrameRequest['draws'][number]['materials'][number]): THREE.Material {
    let material = this.materials.get(put.id);
    if (!material) {
      material = put.shader ? new THREE.ShaderMaterial({ uniforms: { map: { value: null }, uvOffset: { value: new THREE.Vector2() }, tint: { value: undefined }, overlay: { value: undefined } } }) : new THREE.MeshBasicMaterial();
      this.materials.set(put.id, material);
    }
    const { visible, opacity, transparent, alphaTest } = put;
    Object.assign(material, { visible, opacity, transparent, alphaTest, side: put.side });
    material.userData.render = put.render;
    surfaceOf(material).fromArray(put.surface);
    const map = put.map === undefined ? null : this.textures.get(put.map);
    if (map === undefined) throw new Error('unknown texture');
    if (material instanceof THREE.ShaderMaterial) {
      const { uniforms } = material;
      uniforms.map!.value = map;
      (uniforms.uvOffset!.value as THREE.Vector2).set(put.uv[6]!, put.uv[7]!);
      uniforms.tint!.value = put.tint && new THREE.Vector3().fromArray(put.tint);
      uniforms.overlay!.value = put.overlay && new THREE.Vector4().fromArray(put.overlay);
    } else if (material instanceof THREE.MeshBasicMaterial) {
      material.color.fromArray(put.color);
      material.map = map;
      if (map) { map.matrixAutoUpdate = false; map.matrix.fromArray(put.uv); }
    }
    return material;
  }
  private draw(put: FrameRequest['draws'][number]): Draw {
    const entry = this.geometries.get(put.geometry);
    if (!entry) throw new Error('unknown geometry');
    let { geometry } = entry;
    const { instances } = put;
    let cached = this.meshes.get(put.mesh);
    if (!cached || cached.instanced !== !!instances) {
      cached = { mesh: instances ? new THREE.InstancedMesh(geometry, undefined, 0) : new THREE.Mesh(geometry), instanced: !!instances };
      this.meshes.set(put.mesh, cached);
    }
    const { mesh } = cached;
    if (mesh instanceof THREE.InstancedMesh && instances) {
      const attribute = (old: THREE.InstancedBufferAttribute | null, array: Float32Array, size: number) => {
        if (array.length < instances.count * size) throw new Error('invalid instance data');
        const next = new THREE.InstancedBufferAttribute(array, size);
        next.version = (old?.version ?? 0) + 1;
        return next;
      };
      mesh.count = instances.count;
      mesh.instanceMatrix = attribute(mesh.instanceMatrix, instances.matrix, 16);
      mesh.instanceColor = instances.color ? attribute(mesh.instanceColor, instances.color, instances.color.length / instances.count) : null;
      if (instances.opacity) geometry.setAttribute('instanceOpacity', attribute(geometry.getAttribute('instanceOpacity') as THREE.InstancedBufferAttribute | undefined ?? null, instances.opacity, 1));
    }
    mesh.geometry = geometry;
    const materials = put.materials.map((m) => this.material(m));
    if (!materials.length) throw new Error('draw without material');
    mesh.material = put.grouped ? materials : materials[0]!;
    mesh.matrixWorld.fromArray(put.matrix);
    geometry = mesh.geometry as THREE.BufferGeometry;
    geometry.setDrawRange(put.range[0], put.range[1]);
    const { blocks } = entry;
    const info: Layer = {
      layer: put.layer, id: put.block,
      ...blocks,
      ...(put.transform && { transform: () => put.transform! }),
    };
    return { mesh, info };
  }
  private reset() {
    this.renderer?.resetScene();
    this.geometries.clear();
    this.textures.clear();
    this.materials.clear();
    this.meshes.clear();
  }
  dispose() {
    this.reset();
    this.renderer?.dispose();
    this.renderer = undefined;
  }
}
const seqOf = (raw: unknown) => raw && typeof raw === 'object' && 'seq' in raw && Number.isInteger(raw.seq) ? Math.max(0, raw.seq as number) : 0;

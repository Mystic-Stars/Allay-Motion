import * as THREE from 'three';
import type { Device, Linked } from './device';
import type { Draw } from './scene';
import type { Pack } from './programs';

export function mappedId(map: Map<string, number>, name = '') {
  const id = name.includes(':') ? name : `minecraft:${name}`;
  const [base, state] = id.split('[');
  if (!state) return map.get(id) ?? -1;
  const props = state.slice(0, -1).split(',').sort();
  const full = map.get(`${base}:${props.join(':')}`);
  if (full !== undefined) return full;
  for (const prop of props) {
    const match = map.get(`${base}:${prop}`);
    if (match !== undefined) return match;
  }
  return map.get(base!) ?? -1;
}

// 只给光影遍上传独立的顶点流。保留模板材质、回调和几何，尤其不把包源码写进模板对象。
// 缓冲都在 Device 的 scene 组里，resetScene() 后按键重新上传。
export class Geometry {
  private readonly buffers = new Map<string, { buffer: WebGLBuffer; version: number; length: number }>();
  private readonly enabled: number[] = [];
  private derived = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
  constructor(private readonly device: Device, private readonly ids: Pack['config']['ids']) { }
  /**
   * 忘掉旧场景的缓冲和派生几何。GL 对象由调用方随 scene 组一起释放。
   * 此时绑定的可能是 Three 的 VAO。自己的 VAO 随 scene 组销毁，直接忘掉已经开过的 attribute。
   */
  resetScene() {
    this.enabled.length = 0;
    this.buffers.clear();
    this.derived = new WeakMap();
  }
  private upload(id: string, target: number, data: Float32Array | Uint32Array, version: number) {
    const gl = this.device.gl;
    let entry = this.buffers.get(id);
    if (!entry) {
      entry = { buffer: this.device.buffer(), version: -1, length: 0 };
      this.buffers.set(id, entry);
    }
    gl.bindBuffer(target, entry.buffer);
    if (version < 0 || version !== entry.version || data.byteLength !== entry.length) {
      this.device.reserve(data.byteLength - entry.length);
      gl.bufferData(target, data, version < 0 ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
      entry.length = data.byteLength;
      entry.version = version;
    }
  }
  private stream(location: number, size: number, instanced = false) {
    const gl = this.device.gl;
    for (let i = 0; i < (size === 16 ? 4 : 1); i++) {
      const n = location + i;
      gl.enableVertexAttribArray(n);
      this.enabled.push(n);
      gl.vertexAttribPointer(n, Math.min(size, 4), gl.FLOAT, false, size * 4, i * 16);
      gl.vertexAttribDivisor(n, instanced ? 1 : 0);
    }
  }
  private reset() {
    const gl = this.device.gl;
    for (const loc of this.enabled) { gl.disableVertexAttribArray(loc); gl.vertexAttribDivisor(loc, 0); }
    this.enabled.length = 0;
  }
  screen(program: Linked) {
    this.reset();
    const gl = this.device.gl;
    const coords = new Float32Array([0, 0, 0, 2, 0, 0, 0, 2, 0]);
    for (const [name, loc] of program.attributes) {
      if (name === 'position' || name === 'uv') {
        this.upload('screen', gl.ARRAY_BUFFER, coords, 0);
        this.stream(loc, 3);
      } else gl.vertexAttrib4f(loc, 1, 1, 1, 1);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  draw(program: Linked, draw: Draw, material: THREE.Material, start: number, count: number) {
    this.reset();
    const { mesh, info } = draw;
    const gl = this.device.gl;
    const g = mesh.geometry as THREE.BufferGeometry;
    const pos = g.getAttribute('position');
    const instances = mesh instanceof THREE.InstancedMesh ? mesh.count : 1;
    if (!pos || !instances || pos.count > 4_000_000) throw new Error('Unsupported vertex count');
    const block = g.getAttribute('blockId');
    const transform = info.transform?.();
    const ids = info.layer === 'entities' ? this.ids.entity : info.layer === 'hand' ? this.ids.item : this.ids.block;
    const uv = g.getAttribute('uv');
    const color = g.getAttribute('color');
    const base = (material as THREE.MeshBasicMaterial).color;
    const id = `${g.id}/`;
    for (const [name, loc] of program.attributes) {
      if (name === 'instanceMatrix' && mesh instanceof THREE.InstancedMesh) {
        this.upload(`instances/${mesh.id}`, gl.ARRAY_BUFFER, mesh.instanceMatrix.array as Float32Array, mesh.instanceMatrix.version);
        this.stream(loc, 16, true);
        continue;
      }
      if ((name === 'amInstanceColor' || name === 'amInstanceOpacity') && mesh instanceof THREE.InstancedMesh) {
        const attr = name === 'amInstanceColor' ? mesh.instanceColor : g.getAttribute('instanceOpacity');
        if (!attr) { gl.vertexAttrib4f(loc, 1, 1, 1, 1); continue; }
        if (!(attr instanceof THREE.InstancedBufferAttribute) || !(attr.array instanceof Float32Array)) throw new Error(`Unsupported attribute ${name}`);
        this.upload(`${name}/${mesh.id}`, gl.ARRAY_BUFFER, attr.array, attr.version);
        this.stream(loc, attr.itemSize, true);
        continue;
      }
      // 方块光由转译后的顶点着色器按每个顶点到镜头灯的距离算（glsl.ts 的 amLightCoords），这里只给天空光。
      if (name === 'amLight') { gl.vertexAttrib2f(loc, 0, 240); continue; }
      if (name === 'amColor' && !color && !transform) { gl.vertexAttrib4f(loc, base?.r ?? 1, base?.g ?? 1, base?.b ?? 1, material.opacity); continue; }
      if (name === 'mc_Entity' && !block) { gl.vertexAttrib4f(loc, mappedId(ids, info.id), 0, 0, 1); continue; }
      if (name === 'at_tangent' || name === 'normal') {
        if (!g.hasAttribute('normal') || name === 'at_tangent') {
          let derived = this.derived.get(g);
          if (!derived) {
            derived = new THREE.BufferGeometry();
            derived.setIndex(g.index);
            derived.setAttribute('position', pos);
            if (uv) derived.setAttribute('uv', uv);
            if (g.hasAttribute('normal')) derived.setAttribute('normal', g.getAttribute('normal'));
            else derived.computeVertexNormals();
            if (g.index && uv) derived.computeTangents();
            this.derived.set(g, derived);
          }
          const attr = derived.getAttribute(name === 'normal' ? 'normal' : 'tangent');
          if (!attr) { gl.vertexAttrib4f(loc, 1, 0, 0, 1); continue; }
          this.upload(id + name, gl.ARRAY_BUFFER, attr.array as Float32Array, 0);
          this.stream(loc, attr.itemSize);
          continue;
        }
      }
      if (name === 'amColor' || name === 'mc_Entity' || name === 'mc_midTexCoord' || (name === 'position' && transform)) {
        const size = name === 'position' ? 3 : name === 'mc_midTexCoord' ? 2 : 4;
        const key = id + name + (name === 'amColor' ? material.id : '');
        const dynamic = name === 'amColor' || name === 'position';
        const cached = this.buffers.get(key);
        if (cached && !dynamic) gl.bindBuffer(gl.ARRAY_BUFFER, cached.buffer);
        else {
          const data = new Float32Array(pos.count * size);
          for (let i = 0; i < pos.count; i++) {
            const k = i * size;
            const cell = block?.getX(i) ?? 0;
            const j = cell * 8;
            if (name === 'amColor') {
              data[k] = (color?.getX(i) ?? 1) * (base?.r ?? 1);
              data[k + 1] = (color?.getY(i) ?? 1) * (base?.g ?? 1);
              data[k + 2] = (color?.getZ(i) ?? 1) * (base?.b ?? 1);
              data[k + 3] = material.opacity * (transform?.[j + 7] ?? 1);
            } else if (name === 'mc_Entity') data[k] = mappedId(ids, info.blockAt?.(cell));
            else if (name === 'position' && transform) {
              for (let a = 0; a < 3; a++) {
                const c = transform[j + 4 + a]!;
                data[k + a] = (pos.getComponent(i, a) - c) * transform[j + 3]! + c + transform[j + a]!;
              }
            } else if (uv) {
              const first = i - i % 4;
              const n = Math.min(4, pos.count - first);
              let u = 0, v = 0;
              for (let a = 0; a < n; a++) { u += uv.getX(first + a); v += uv.getY(first + a); }
              data[k] = u / n; data[k + 1] = v / n;
            }
          }
          this.upload(key, gl.ARRAY_BUFFER, data, dynamic ? -1 : 0);
        }
        this.stream(loc, size);
        continue;
      }
      const attr = g.getAttribute(name);
      if (!attr) { gl.vertexAttrib4f(loc, 0, 0, 0, 1); continue; }
      if (!(attr instanceof THREE.BufferAttribute) || !(attr.array instanceof Float32Array)) throw new Error(`Unsupported attribute ${name}`);
      this.upload(id + name, gl.ARRAY_BUFFER, attr.array, attr.version);
      this.stream(loc, attr.itemSize);
    }
    if (g.index) {
      const index = g.index.array;
      this.upload(id + 'indices', gl.ELEMENT_ARRAY_BUFFER, index instanceof Uint32Array ? index : new Uint32Array(index), g.index.version);
      gl.drawElementsInstanced(gl.TRIANGLES, count, gl.UNSIGNED_INT, start * 4, instances);
    } else gl.drawArraysInstanced(gl.TRIANGLES, start, count, instances);
  }
}

import * as THREE from 'three';
import { isNative, type Device, type Linked } from './device';
import type { Draw } from './scene';
import type { Pack } from './programs';
import type { PackView } from './frame';
import { blockLuminance } from '@allay/assets';
import { surfaceOf } from '../lighting';
import { LAMPS } from './glsl';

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

const toSrgb = (c: number) => c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
const blockLight = (id = '') => blockLuminance(id.includes(':') ? id : `minecraft:${id}`);
/** 顶点改过几次。大于 0 的是每帧重写的网格（碎块、弯肘），由位置算出来的东西要跟着重算 */
const movedOf = (g: THREE.BufferGeometry) => { const p = g.getAttribute('position'); return p instanceof THREE.BufferAttribute ? p.version : 0; };
const EMITS = new Set(['terrain', 'block', 'water']);
interface Emitter { cell: number; at: THREE.Vector3; level: number }

// 只给光影遍上传独立的顶点流。保留模板材质、回调和几何，尤其不把包源码写进模板对象。
// 缓冲都在 Device 的 scene 组里，resetScene() 后按键重新上传。
export class Geometry {
  private readonly buffers = new Map<string, { buffer: WebGLBuffer; version: number; length: number; stamp?: string }>();
  private readonly enabled: number[] = [];
  /** 同一份几何可以给几种方块用，所以还要按方块区分 */
  private emitters = new WeakMap<THREE.BufferGeometry, { id: string | undefined; blockAt: Draw['info']['blockAt']; list: Emitter[] }[]>();
  private palettes = new WeakMap<NonNullable<Draw['info']['blockAt']>, number>();
  private paletteCount = 0;
  /** 每画一帧加一。会动的顶点流一帧里只上传一次，预热各遍对着同一时刻 */
  private epoch = 0;
  /** 这次绘制绑上的流最短能供几个顶点、几个实例 */
  private room = { vertices: Infinity, instances: Infinity };
  /** 最近绑定的缓冲有多少字节 */
  private filled = 0;
  private derived = new WeakMap<THREE.BufferGeometry, { of: number; g: THREE.BufferGeometry }>();
  private readonly boxes = new WeakMap<THREE.BufferGeometry, { of: number; middle: [number, number, number] }>();
  constructor(private readonly device: Device, private readonly ids: Pack['config']['ids']) { }
  /**
   * 忘掉旧场景的缓冲和派生几何。GL 对象由调用方随 scene 组一起释放。
   * 此时绑定的可能是 Three 的 VAO。自己的 VAO 随 scene 组销毁，直接忘掉已经开过的 attribute。
   */
  resetScene() {
    this.enabled.length = 0;
    this.buffers.clear();
    this.derived = new WeakMap();
    this.emitters = new WeakMap();
  }
  beginFrame() { this.epoch++; }
  private emittersOf(draw: Draw): Emitter[] {
    const { mesh: { geometry }, info } = draw;
    let known = this.emitters.get(geometry);
    if (!known) this.emitters.set(geometry, known = []);
    const hit = known.find((e) => e.id === info.id && e.blockAt === info.blockAt);
    if (hit) return hit.list;
    const list: Emitter[] = [];
    const ids = geometry.getAttribute('blockId');
    if (ids && info.blockAt && info.centerAt) {
      const seen = new Set<number>();
      for (let i = 0; i < ids.count; i += 4) seen.add(ids.getX(i));
      for (const cell of seen) {
        const level = blockLight(info.blockAt(cell));
        if (level) list.push({ cell, at: new THREE.Vector3(...info.centerAt(cell)), level });
      }
    } else {
      const level = blockLight(info.id);
      if (level) list.push({ cell: 0, at: new THREE.Vector3(), level });
    }
    known.push({ id: info.id, blockAt: info.blockAt, list });
    return list;
  }
  /** 方块编号到方块名的对照表的序号。由它算出的顶点流不能只按几何缓存 */
  private paletteOf({ info }: Draw) {
    if (!info.blockAt) return 0;
    let n = this.palettes.get(info.blockAt);
    if (!n) this.palettes.set(info.blockAt, n = ++this.paletteCount);
    return n;
  }
  /**
   * 场景里发光的方块，换到 toView 的坐标。游戏按格子传播光照，这里只有几何，用“亮度减距离”近似，不算遮挡。
   * 超过上限时把相邻的合并成一盏，再留下最亮、离画面中心最近的。
   */
  lamps(draws: readonly Draw[], toView: THREE.Matrix4, center: THREE.Vector3, points: readonly THREE.Vector4[] = []): number[] {
    // 场景里的点光源：照多远就算几级，最多 15。光影包的方块光只有亮度，没有颜色
    let found: { at: THREE.Vector3; level: number }[] = points.map((p) => ({ at: new THREE.Vector3(p.x, p.y, p.z).applyMatrix4(toView), level: Math.min(15, p.w * toView.getMaxScaleOnAxis()) }));
    const m = new THREE.Matrix4();
    for (const draw of draws) {
      const { mesh, info } = draw;
      if (!EMITS.has(info.layer)) continue;
      const list = this.emittersOf(draw);
      if (!list.length) continue;
      const world = new THREE.Matrix4().multiplyMatrices(toView, mesh.matrixWorld);
      const data = info.transform?.();
      const opacity = mesh.geometry.getAttribute('instanceOpacity');
      for (const { cell, at, level } of list) {
        if (mesh instanceof THREE.InstancedMesh) {
          for (let i = 0; i < mesh.count; i++) {
            mesh.getMatrixAt(i, m);
            const visible = opacity?.getX(i) ?? 1;
            if (visible > 0 && m.determinant()) found.push({ at: at.clone().applyMatrix4(m).applyMatrix4(world), level: level * visible });
          }
          continue;
        }
        // 碎块散开以后，光从整团的中间发出来
        const p = movedOf(mesh.geometry as THREE.BufferGeometry) > 0 ? new THREE.Vector3(...this.middle(mesh.geometry as THREE.BufferGeometry)) : at.clone();
        let visible = 1;
        if (data) {
          const j = cell * 8;
          p.set(p.x + data[j]!, p.y + data[j + 1]!, p.z + data[j + 2]!);
          visible = data[j + 7]! * Math.min(1, data[j + 3]!);
        }
        if (visible > 0) found.push({ at: p.applyMatrix4(world), level: level * visible });
      }
    }
    for (let grid = 1; grid <= 8 && (found.length > LAMPS || grid === 1); grid *= 2) {
      const cells = new Map<string, { sum: THREE.Vector3; n: number; level: number }>();
      for (const { at, level } of found) {
        const key = [at.x, at.y, at.z].map((v) => Math.round(v / (grid === 1 ? 0.25 : grid))).join();
        const cell = cells.get(key);
        if (cell) { cell.sum.add(at); cell.n++; cell.level = Math.max(cell.level, level); }
        else cells.set(key, { sum: at.clone(), n: 1, level });
      }
      found = [...cells.values()].map(({ sum, n, level }) => ({ at: sum.divideScalar(n), level }));
    }
    found.sort((a, b) => b.level - a.level || a.at.distanceToSquared(center) - b.at.distanceToSquared(center));
    const out = new Array<number>(LAMPS * 4).fill(0);
    found.slice(0, LAMPS).forEach(({ at, level }, i) => { out.splice(i * 4, 4, at.x, at.y, at.z, level); });
    return out;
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
    if (target === gl.ARRAY_BUFFER) this.filled = entry.length;
  }
  private stream(location: number, size: number, instanced = false) {
    const gl = this.device.gl;
    const kind = instanced ? 'instances' : 'vertices';
    this.room[kind] = Math.min(this.room[kind], Math.floor(this.filled / (size * 4)));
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
    this.room = { vertices: Infinity, instances: Infinity };
  }
  /** 补上缺少的法线和切线 */
  private tangents(g: THREE.BufferGeometry) {
    const known = this.derived.get(g);
    const of = movedOf(g);
    // 顶点数变了要重算，长度对不上会读出界
    if (known?.of === of && known.g.getAttribute('position').count === g.getAttribute('position').count) return known.g;
    const uv = g.getAttribute('uv');
    const derived = new THREE.BufferGeometry();
    // 切线要有索引才能算；碎块没有，补一份逐个顶点的
    derived.setIndex(g.index ?? (of > 0 ? Array.from({ length: g.getAttribute('position').count }, (_, i) => i) : null));
    derived.setAttribute('position', g.getAttribute('position'));
    if (uv) derived.setAttribute('uv', uv);
    if (g.hasAttribute('normal')) derived.setAttribute('normal', g.getAttribute('normal'));
    else derived.computeVertexNormals();
    if (derived.index && uv) {
      derived.computeTangents();
      // 贴图坐标没有面积的面（物品薄片的侧边）算出来是零，包里归一化会变成 NaN：随便给一个和法线垂直的
      const tangent = derived.getAttribute('tangent');
      const n = new THREE.Vector3(), t = new THREE.Vector3();
      for (let i = 0; i < tangent.count; i++) {
        if (t.fromBufferAttribute(tangent, i).lengthSq() > 0.25) continue;
        n.fromBufferAttribute(derived.getAttribute('normal'), i);
        t.set(Math.abs(n.x) < 0.7 ? 1 : 0, Math.abs(n.x) < 0.7 ? 0 : 1, 0).cross(n).normalize();
        tangent.setXYZW(i, t.x, t.y, t.z, 1);
      }
    }
    this.derived.set(g, { of, g: derived });
    return derived;
  }
  /** 单个方块的中心。模型可以比整格小（按钮、半砖），这时取包围盒中心所在的那一格 */
  middle(g: THREE.BufferGeometry): [number, number, number] {
    const of = movedOf(g);
    if (of === 0) {
      if (!g.boundingBox) g.computeBoundingBox();
      return g.boundingBox!.getCenter(new THREE.Vector3()).toArray();
    }
    const known = this.boxes.get(g);
    if (known?.of === of) return known.middle;
    const middle = new THREE.Box3().setFromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute).getCenter(new THREE.Vector3()).toArray();
    this.boxes.set(g, { of, middle });
    return middle;
  }
  /**
   * 体素光照按“世界坐标取整”把方块放进格子，要求方块中心落在 .5 上。模板里的方块可以摆在任意位置，
   * 这里算出镜头坐标要挪多少（不到半格）才能让多数方块对齐。挪的只是包看到的世界坐标，画面不动。
   */
  alignment(draws: readonly Draw[], { scale, eye }: PackView, camera: THREE.Vector3): THREE.Vector3 {
    const votes = new Map<string, { n: number; delta: THREE.Vector3 }>();
    const p = new THREE.Vector3(), m = new THREE.Matrix4();
    const vote = () => {
      const delta = new THREE.Vector3();
      p.multiplyScalar(scale).sub(eye).add(camera);
      for (let a = 0; a < 3; a++) {
        const d = 0.5 - (p.getComponent(a) - Math.floor(p.getComponent(a)));
        delta.setComponent(a, d);
      }
      const key = delta.toArray().map((v) => THREE.MathUtils.euclideanModulo(Math.round(v * 16), 16)).join();
      const entry = votes.get(key);
      if (entry) entry.n++;
      else votes.set(key, { n: 1, delta });
    };
    for (const { mesh, info } of draws) {
      // 碎块到处飞，跟着它对齐世界会每帧晃
      if (!EMITS.has(info.layer) || movedOf(mesh.geometry as THREE.BufferGeometry) > 0) continue;
      const middle = this.middle(mesh.geometry as THREE.BufferGeometry);
      if (mesh instanceof THREE.InstancedMesh) {
        for (let i = 0; i < Math.min(mesh.count, 256); i++) { mesh.getMatrixAt(i, m); p.fromArray(middle).applyMatrix4(m).applyMatrix4(mesh.matrixWorld); vote(); }
      } else { p.fromArray(info.centerAt?.(0) ?? middle).applyMatrix4(mesh.matrixWorld); vote(); }
    }
    let best: { n: number; delta: THREE.Vector3 } | undefined;
    for (const entry of votes.values()) if (!best || entry.n > best.n) best = entry;
    return best?.delta ?? new THREE.Vector3();
  }
  /** 全屏一遍画四个角的矩形，顶点顺序照 Iris。不能换成一个大三角形：有的包按 `step(0.5, texcoord)` 把四角挪到缓冲的一块里 */
  screen(program: Linked) {
    this.reset();
    const gl = this.device.gl;
    const coords = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]);
    for (const [name, loc] of program.attributes) {
      if (name === 'position' || name === 'uv') {
        this.upload('screen', gl.ARRAY_BUFFER, coords, 0);
        this.stream(loc, 3);
      } else gl.vertexAttrib4f(loc, 1, 1, 1, 1);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  /** shaded：保留引擎烘进顶点色的各面明暗。包自己算光照时要去掉，否则暗两次（Iris 的 oldLighting=false）。 */
  draw(program: Linked, draw: Draw, material: THREE.Material, start: number, count: number, shaded: boolean) {
    this.reset();
    const { mesh, info } = draw;
    const gl = this.device.gl;
    const g = mesh.geometry as THREE.BufferGeometry;
    const pos = g.getAttribute('position');
    const instances = mesh instanceof THREE.InstancedMesh ? mesh.count : 1;
    if (!pos || !instances || pos.count > 4_000_000) throw new Error('Unsupported vertex count');
    const block = g.getAttribute('blockId');
    const transform = info.transform?.();
    // 游戏里只有方块的顶点带 mc_Entity，实体和手持物品读到的是 0，编号走 entityId、heldItemId。填了编号，包会把玩家认成同号的方块
    const blockId = (name: string | undefined) => info.layer === 'entities' || info.layer === 'hand' ? 0 : mappedId(this.ids.block, name);
    const uv = g.getAttribute('uv');
    const color = g.getAttribute('color');
    const base = (material as THREE.MeshBasicMaterial).color;
    const id = `${g.id}/`;
    const emits = EMITS.has(info.layer);
    const shades: unknown = shaded ? undefined : g.userData.faceShade;
    const unshade = shades instanceof Float32Array && !!color ? shades : undefined;
    // 玩家和生物的染色本来就是 sRGB
    const dye: unknown = material instanceof THREE.ShaderMaterial ? material.uniforms.tint?.value : undefined;
    const tint = dye instanceof THREE.Vector3 ? dye.toArray() : [toSrgb(base?.r ?? 1), toSrgb(base?.g ?? 1), toSrgb(base?.b ?? 1)] as const;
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
      // 别的光源照来的方块光由转译后的顶点着色器按距离算（glsl.ts 的 amLightCoords），这里给方块自己的亮度和天空光。
      if (name === 'amLight' && !(emits && block)) { gl.vertexAttrib2f(loc, Math.max(emits ? blockLight(info.id) : 0, Math.min(1, surfaceOf(material).y) * 15) * 16, 240); continue; }
      if (name === 'amColor' && !color && !transform) { gl.vertexAttrib4f(loc, tint[0], tint[1], tint[2], material.opacity); continue; }
      if (name === 'mc_Entity' && !block) { gl.vertexAttrib4f(loc, blockId(info.id), 0, 0, 1); continue; }
      if (name === 'at_tangent' || name === 'normal') {
        if (!g.hasAttribute('normal') || name === 'at_tangent') {
          const attr = this.tangents(g).getAttribute(name === 'normal' ? 'normal' : 'tangent');
          if (!attr) { gl.vertexAttrib4f(loc, 1, 0, 0, 1); continue; }
          this.upload(id + name, gl.ARRAY_BUFFER, attr.array as Float32Array, movedOf(g));
          this.stream(loc, attr.itemSize);
          continue;
        }
      }
      if (name === 'amColor' || name === 'mc_Entity' || name === 'amLight' || name === 'mc_midTexCoord' || name === 'at_midBlock' || (name === 'position' && transform)) {
        const size = name === 'position' ? 3 : name === 'mc_midTexCoord' || name === 'amLight' ? 2 : 4;
        const key = id + name + (name === 'amColor' ? `${material.id}${unshade ? '/flat' : ''}` : name === 'amLight' || name === 'mc_Entity' ? `/${info.layer}/${this.paletteOf(draw)}` : '');
        const stamp = name === 'amColor' || name === 'position'
          ? transform ? `epoch ${this.epoch}` : `${color instanceof THREE.BufferAttribute ? color.version : 0} ${tint.join()} ${material.opacity}` : name === 'at_midBlock' ? `moved ${movedOf(g)}` : '';
        const cached = this.buffers.get(key);
        if (cached && cached.stamp === stamp && cached.length === pos.count * size * 4) {
          gl.bindBuffer(gl.ARRAY_BUFFER, cached.buffer);
          this.filled = cached.length;
        }
        else {
          const data = new Float32Array(pos.count * size);
          const middle = name === 'at_midBlock' ? this.middle(g) : undefined;
          for (let i = 0; i < pos.count; i++) {
            const k = i * size;
            const cell = block?.getX(i) ?? 0;
            const j = cell * 8;
            if (name === 'amColor') {
              // 顶点色和材质色是线性值，包把 gl_Color 当 sRGB 用
              const r = toSrgb(color?.getX(i) ?? 1), g = toSrgb(color?.getY(i) ?? 1), b = toSrgb(color?.getZ(i) ?? 1);
              const k1 = 1 / (unshade?.[i] ?? 1);
              data[k] = r * k1 * tint[0];
              data[k + 1] = g * k1 * tint[1];
              data[k + 2] = b * k1 * tint[2];
              data[k + 3] = material.opacity * (transform?.[j + 7] ?? 1);
            } else if (name === 'amLight') {
              data[k] = blockLight(info.blockAt?.(cell)) * 16;
              data[k + 1] = 240;
            } else if (name === 'at_midBlock') {
              const center = info.centerAt?.(cell) ?? middle!;
              for (let a = 0; a < 3; a++) data[k + a] = (center[a]! - pos.getComponent(i, a)) * 64;
              data[k + 3] = blockLight(info.blockAt?.(cell) ?? info.id);
            } else if (name === 'mc_Entity') data[k] = blockId(info.blockAt?.(cell));
            else if (name === 'position' && transform) {
              for (let a = 0; a < 3; a++) {
                const c = transform[j + 4 + a]!;
                data[k + a] = (pos.getComponent(i, a) - c) * transform[j + 3]! + c + transform[j + a]!;
              }
            } else if (uv) {
              // 有索引的四个顶点一个面，没有的三个一个三角形
              const face = g.index ? 4 : 3;
              const first = i - i % face;
              const n = Math.min(face, pos.count - first);
              let u = 0, v = 0;
              for (let a = 0; a < n; a++) { u += uv.getX(first + a); v += uv.getY(first + a); }
              data[k] = u / n; data[k + 1] = v / n;
            }
          }
          this.upload(key, gl.ARRAY_BUFFER, data, stamp ? -1 : 0);
          this.buffers.get(key)!.stamp = stamp;
        }
        this.stream(loc, size);
        continue;
      }
      const attr = g.getAttribute(name);
      const integer = program.integers.get(loc);
      if (integer) { if (integer === 'i') gl.vertexAttribI4i(loc, 0, 0, 0, 1); else gl.vertexAttribI4ui(loc, 0, 0, 0, 1); continue; }
      if (!attr) { gl.vertexAttrib4f(loc, 0, 0, 0, 1); continue; }
      if (!(attr instanceof THREE.BufferAttribute) || !(attr.array instanceof Float32Array)) throw new Error(`Unsupported attribute ${name}`);
      this.upload(id + name, gl.ARRAY_BUFFER, attr.array, attr.version);
      this.stream(loc, attr.itemSize);
    }
    const available = g.index?.count ?? pos.count;
    if (![start, count].every((n) => Number.isInteger(n) && n >= 0) || start + count > available || pos.count > this.room.vertices || instances > this.room.instances) throw new Error('draw out of range');
    const mode = program.patches && isNative(gl) ? 0x000e : gl.TRIANGLES;
    if (mode !== gl.TRIANGLES && isNative(gl)) gl.patchVertices(3);
    if (g.index) {
      const index = g.index.array;
      this.upload(id + 'indices', gl.ELEMENT_ARRAY_BUFFER, index instanceof Uint32Array ? index : new Uint32Array(index), g.index.version);
      gl.drawElementsInstanced(mode, count, gl.UNSIGNED_INT, start * 4, instances);
    } else gl.drawArraysInstanced(mode, start, count, instances);
  }
}

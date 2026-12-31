// 把带灯光的合成写成 SpectralGI 能读的场景和录制（docs/spectral-gi.md 第 3 节）。
// 几何、贴图、染色都来自 buildTraceScene，和应用里的高质量渲染是同一份；这里只换成它的格式。换不过去的东西记进 notes，不悄悄丢掉。
import * as THREE from 'three';
import type { LightState } from '../lighting';
import { buildTraceScene, disposeTraceScene, environment, isTraced, SKY_SIZE, sunOf } from './scene';
import { TraceError, type TraceSource } from './session';
import { CAMERA_FLOATS, encodeFocus, encodeScene, encodeTrack, FrameEncoder, gzip, MAX_QUADS, QUAD_BYTES, type SpectralSection, type TrackKey } from './spectral-format';

/** 换不过去、或者只是近似的东西 */
export type SpectralNote =
  | 'untraced' // 文字、图片、粒子、模板自己的材质：没有导出
  | 'background' // 没开天空：背景会显示环境光的颜色，不透明
  | 'fog'
  | 'reflection' // 反光地面、水面
  | 'translucent' // 半透明：当成一层滤色片
  | 'gloss' // 盔甲、物品的反光
  | 'glint' // 附魔光效
  | 'point-light' // 点光源换成了会发光的面，衰减不同
  | 'spot-light'
  | 'area-light'
  | 'fill-light' // 太阳以外的平行光
  | 'sun-color' // 太阳的颜色由高度角决定，和场景里的不一样
  | 'sun-below' // 太阳在地平线以下，没有导出
  | 'too-bright' // 发光超过格式能写的上限
  | 'light-changes' // 灯光随时间变：天空和亮度按第一帧
  | 'lens-shift'
  | 'texture-size'; // 贴图缩小过

export interface SpectralOptions {
  /** 一格是几个设计单位：SpectralGI 里一格是一米 */
  unitsPerBlock: number;
}
export interface SpectralExport {
  /** 文件名 → 内容。一个时刻只有 base.sgscene；一段区间是整个录制目录 */
  files: Map<string, Uint8Array<ArrayBuffer>>;
  notes: SpectralNote[];
  quads: number;
  /** 它的线性画面除以这个数，就是引擎的亮度 */
  radianceScale: number;
  /** 第一帧的对焦距离和光圈直径（格）；不虚化时为 null */
  lens: { focus: number; aperture: number } | null;
}

const ATLAS_WIDTH = 4096;
/** 一个单位的 v 固定是这么多行，图集往下长的时候写过的坐标不用改 */
const ATLAS_ROWS = 1024;
const ATLAS_MAX = 16384;
/** 分区 y 加上它，就按“实体”对待：不参加地形专有的水面、接缝处理 */
const ENTITY_Y = 8192;
/** 正午太阳直射的照度（它写死的），和每一份大气留下的比例 */
const SUN = [13.5, 12.6, 11.4] as const;
const EXTINCTION = [0.12, 0.19, 0.33] as const;
/** 亮度倍数的上限；没有太阳时用固定的倍数 */
const MAX_SCALE = 16;
const PLAIN_SCALE = 4;
/** 发光面的亮度以四分之一为一档 */
const MAX_EMISSION = 63.75;
const MAX_UNIFORM = 8191;
/** 点光源的替身：最小的边长（格） */
const LAMP_SIZE = 0.12;
/** 算作灯自己那一格的范围（格） */
const LAMP_BLOCK = 0.75;

const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const srgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const byte = (c: number) => Math.round(255 * srgb(Math.min(1, Math.max(0, c))));
const luminance = (c: ArrayLike<number>) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;

/** 太阳在高度角的正弦为 y 时，垂直于光线的照度（Kasten–Young 大气质量） */
export function solarIrradiance(y: number): [number, number, number] {
  const c = Math.min(1, Math.max(0, y));
  const zenith = (Math.acos(c) * 180) / Math.PI;
  const mass = 1 / (c + 0.50572 * Math.max(96.07995 - zenith, 0.1) ** -1.6364);
  const [r, g, b] = SUN.map((e, i) => e * Math.exp(-EXTINCTION[i]! * Math.max(0, mass - 1)));
  return [r!, g!, b!];
}

interface Picture { id: number; width: number; height: number; data: Uint8Array }
/** 一块贴图放进图集时要做的改动 */
interface TileStyle {
  /** 不透明度低于它（0–255）的像素不画 */
  cut: number;
  opacity: number;
  /** 半透明：保留不透明度，不变成有或没有 */
  soft: boolean;
  /** 发光面：颜色压暗到几分之一，亮度从发光倍数补回来 */
  dim: number;
  emissive: boolean;
}
interface Tile { x: number; y: number; width: number; height: number; cols: number; rows: number }
interface Span { min: number; max: number; mean: number }

class Atlas {
  private readonly pictures = new Map<string, Picture[]>();
  private readonly tiles = new Map<string, Tile>();
  private readonly emissive: Tile[] = [];
  private readonly spans = new Map<string, Span>();
  private data = new Uint8Array(ATLAS_WIDTH * ATLAS_ROWS * 4);
  private count = 0;
  private x = 0;
  private y = 0;
  private shelf = 0;
  /** 有没有要靠材质图才能写对的发光面 */
  masked = false;

  constructor(private readonly note: (n: SpectralNote) => void) {}

  /** 同样的像素只留一份：每一帧的贴图都是新抄的 */
  picture(map: THREE.Texture | null): Picture {
    const image = (map?.image ?? { width: 1, height: 1, data: new Uint8Array(4).fill(255) }) as { width: number; height: number; data: Uint8Array };
    let hash = 0x811c9dc5;
    for (const v of image.data) hash = Math.imul(hash ^ v, 0x01000193);
    const key = `${image.width}x${image.height}|${hash}`;
    const list = this.pictures.get(key) ?? [];
    this.pictures.set(key, list);
    let found = list.find((p) => p.data.every((v, i) => v === image.data[i]));
    if (!found) list.push((found = { id: this.count++, width: image.width, height: image.height, data: image.data.slice() }));
    return found;
  }

  tile(p: Picture, cols: number, rows: number, s: TileStyle): Tile {
    const key = [p.id, cols, rows, s.cut, s.opacity, s.soft, s.dim, s.emissive].join('|');
    const old = this.tiles.get(key);
    if (old) return old;
    const shrink = (size: number) => Math.max(1, Math.ceil(size / (ATLAS_WIDTH - 2)));
    const [fx, fy] = [shrink(p.width * cols), shrink(p.height * rows)];
    if (fx > 1 || fy > 1) this.note('texture-size');
    const width = Math.max(1, Math.floor((p.width * cols) / fx));
    const height = Math.max(1, Math.floor((p.height * rows) / fy));
    // 四周各留一个像素，抄对面那一边的，取样落在边上时不会取到邻居
    if (this.x + width + 2 > ATLAS_WIDTH) {
      this.y += this.shelf;
      this.x = this.shelf = 0;
    }
    const tile: Tile = { x: this.x + 1, y: this.y + 1, width, height, cols, rows };
    this.x += width + 2;
    this.shelf = Math.max(this.shelf, height + 2);
    this.grow(this.y + this.shelf);
    for (let j = -1; j <= height; j++)
      for (let i = -1; i <= width; i++) {
        const sx = Math.floor((((i + width) % width) * p.width * cols) / width) % p.width;
        const sy = Math.floor((((j + height) % height) * p.height * rows) / height) % p.height;
        const from = (sy * p.width + sx) * 4;
        const to = ((tile.y + j) * ATLAS_WIDTH + tile.x + i) * 4;
        for (let k = 0; k < 3; k++) this.data[to + k] = s.dim === 1 ? p.data[from + k]! : byte(lin(p.data[from + k]! / 255) / s.dim);
        const alpha = p.data[from + 3]!;
        this.data[to + 3] = alpha < s.cut ? 0 : s.soft ? Math.round(alpha * s.opacity) : 255;
      }
    this.tiles.set(key, tile);
    if (s.emissive) this.emissive.push(tile);
    return tile;
  }

  private grow(rows: number): void {
    const have = this.data.length / (ATLAS_WIDTH * 4);
    if (rows <= have) return;
    if (rows > ATLAS_MAX) throw new RangeError('the textures of this scene do not fit in one atlas');
    const next = new Uint8Array(ATLAS_WIDTH * 4 * Math.min(ATLAS_MAX, Math.max(rows, have * 2)));
    next.set(this.data);
    this.data = next;
  }

  /** 一块矩形（图集像素）里不透明度的范围和平均亮度 */
  span(u0: number, v0: number, u1: number, v1: number): Span {
    const x0 = Math.floor(u0 + 1e-3);
    const y0 = Math.floor(v0 + 1e-3);
    const x1 = Math.max(x0 + 1, Math.ceil(u1 - 1e-3));
    const y1 = Math.max(y0 + 1, Math.ceil(v1 - 1e-3));
    const key = `${x0},${y0},${x1},${y1}`;
    let s = this.spans.get(key);
    if (!s) {
      s = { min: 255, max: 0, mean: 0 };
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const at = (y * ATLAS_WIDTH + x) * 4;
          const alpha = this.data[at + 3]!;
          s.min = Math.min(s.min, alpha);
          s.max = Math.max(s.max, alpha);
          if (alpha) s.mean += luminance([lin(this.data[at]! / 255), lin(this.data[at + 1]! / 255), lin(this.data[at + 2]! / 255)]);
        }
      s.mean /= (x1 - x0) * (y1 - y0);
      this.spans.set(key, s);
    }
    return s;
  }

  finish(): { atlas: { width: number; height: number; data: Uint8Array }; maps: { spec: Uint8Array; normal: Uint8Array } | null } {
    const height = Math.max(ATLAS_ROWS, this.y + this.shelf);
    const data = this.data.slice(0, ATLAS_WIDTH * height * 4);
    if (!this.masked) return { atlas: { width: ATLAS_WIDTH, height, data }, maps: null };
    // 镂空的发光面：哪些像素发光写在 LabPBR 的发光通道里。其余的值和它没有材质图时用的一样
    const spec = new Uint8Array(data.length);
    const normal = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i += 4) {
      spec[i] = 40;
      spec[i + 1] = 10;
      normal[i] = normal[i + 1] = 128;
      normal[i + 2] = normal[i + 3] = 255;
    }
    for (const t of this.emissive)
      for (let y = t.y - 1; y <= t.y + t.height; y++)
        for (let x = t.x - 1; x <= t.x + t.width; x++) {
          const at = (y * ATLAS_WIDTH + x) * 4 + 3;
          if (data[at]) spec[at] = 254;
        }
    return { atlas: { width: ATLAS_WIDTH, height, data }, maps: { spec, normal } };
  }
}

interface Corner { at: THREE.Vector3; u: number; v: number; rgb: readonly [number, number, number] }
type Quad = readonly [Corner, Corner, Corner, Corner];

/** 一刻的面，按 16 格一个分区放 */
class Sections {
  private readonly bags = new Map<string, { key: [number, number, number]; data: Uint8Array; view: DataView; count: number }>();
  count = 0;

  add(q: Quad, material: number): void {
    const cell = (k: 0 | 1 | 2) => Math.floor(q.reduce((sum, c) => sum + c.at.getComponent(k), 0) / 64);
    const key: [number, number, number] = [cell(0), cell(1), cell(2)];
    const id = key.join();
    let bag = this.bags.get(id);
    if (!bag) {
      const data = new Uint8Array(QUAD_BYTES * 16);
      this.bags.set(id, (bag = { key, data, view: new DataView(data.buffer), count: 0 }));
    }
    if (bag.count === MAX_QUADS) throw new RangeError('too many faces in one section');
    if ((bag.count + 1) * QUAD_BYTES > bag.data.length) {
      const data = new Uint8Array(bag.data.length * 2);
      data.set(bag.data);
      bag.data = data;
      bag.view = new DataView(data.buffer);
    }
    const from = bag.count++ * QUAD_BYTES;
    q.forEach((c, i) => {
      const at = from + i * 24;
      for (const k of [0, 1, 2] as const) bag.view.setFloat32(at + k * 4, c.at.getComponent(k) - key[k] * 16, true);
      bag.view.setFloat32(at + 12, c.u, true);
      bag.view.setFloat32(at + 16, c.v, true);
      bag.data.set([...c.rgb, 255], at + 20);
    });
    bag.view.setUint32(from + 96, material, true);
    this.count++;
  }

  list(): Map<string, SpectralSection> {
    return new Map([...this.bags].map(([id, b]) => [id, { key: [b.key[0], b.key[1] + ENTITY_Y, b.key[2]] as const, quads: b.data.slice(0, b.count * QUAD_BYTES) }]));
  }
}

const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

interface Lamp { at: THREE.Vector3; color: [number, number, number]; power: number; faces: { quad: Quad; mean: number; area: number }[] }

/** 场景换成 SpectralGI 的录制：每一刻调一次 capture，最后 finish */
export class SpectralRecorder {
  private readonly notes = new Set<SpectralNote>();
  private readonly atlas = new Atlas((n) => this.notes.add(n));
  private readonly encoder = new FrameEncoder();
  private readonly frames: Uint8Array<ArrayBuffer>[] = [];
  private readonly track: TrackKey[] = [];
  private readonly focus: { seconds: number; distance: number }[] = [];
  private previous: Map<string, SpectralSection> | null = null;
  private base: { width: number; height: number; camera: Float32Array; sky: { width: number; height: number; data: Float32Array }; sections: SpectralSection[]; start: number; light: string; scale: number; daylight: number; quads: number; lens: SpectralExport['lens'] } | null = null;

  constructor(private readonly options: SpectralOptions) {
    if (!(options.unitsPerBlock > 0) || !Number.isFinite(options.unitsPerBlock)) throw new RangeError('invalid block size');
  }

  capture(s: TraceSource, seconds: number): void {
    const { camera, light, look } = s;
    if (!(camera instanceof THREE.PerspectiveCamera)) throw new TraceError('camera', 'SpectralGI needs a perspective camera');
    const unit = this.options.unitsPerBlock;
    const sun = this.sunlight(light);
    if (!this.base) {
      this.base = {
        width: s.width, height: s.height, start: seconds, light: sun.key, scale: sun.scale, daylight: sun.daylight,
        camera: new Float32Array(CAMERA_FLOATS), sky: this.sky(s, sun), sections: [], quads: 0, lens: null,
      };
    } else if (this.base.light !== sun.key) this.notes.add('light-changes');
    const { scale, daylight } = this.base;
    const time = seconds - this.base.start;

    // 天空只有第一帧用得上，建场景时给一张空的
    const blank = new THREE.DataTexture(new Uint16Array(4), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType);
    const traced = buildTraceScene(s.scene, camera, light, look, blank, s.width, s.height, s.unit);
    const sections = new Sections();
    try {
      if (traced.triangles === 0) throw new TraceError('no-scene', 'nothing in this frame can be path traced');
      const lamps = this.lamps(light, scale);
      traced.scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const mesh = o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
        // 镜子和水面是另铺的，没有顶点颜色
        if (mesh.geometry.hasAttribute('color')) this.mesh(mesh, sections, scale, lamps);
        else this.notes.add('reflection');
      });
      for (const lamp of lamps) this.lamp(lamp, sections);
      const { view } = traced;
      if (view.focus > 0) this.focus.push({ seconds: time, distance: view.focus / unit });
      // three 的 bokehSize 是毫米，光圈直径 = bokehSize / 1000 个场景单位
      if (!this.previous && view.focus > 0) this.base.lens = { focus: view.focus / unit, aperture: view.bokeh / 1000 / unit };
    } finally {
      disposeTraceScene(traced);
      blank.dispose();
    }
    this.look(s);

    const block = this.camera(camera, s.width / s.height, time, sun.direction, daylight, scale);
    const now = sections.list();
    const changes: SpectralSection[] = [];
    if (this.previous) {
      for (const [id, v] of now) {
        const old = this.previous.get(id);
        if (!old || !same(old.quads, v.quads)) changes.push(v);
      }
      for (const [id, v] of this.previous) if (!now.has(id)) changes.push({ key: v.key, quads: new Uint8Array(0) });
    } else Object.assign(this.base, { sections: [...now.values()], camera: block, quads: sections.count });
    this.previous = now;
    this.frames.push(...this.encoder.frame({ seconds: time, camera: block, exposure: 1 / scale, changes }));
  }

  async finish(): Promise<SpectralExport> {
    const b = this.base;
    if (!b || !this.previous) throw new TraceError('no-scene', 'nothing was captured');
    const files = new Map<string, Uint8Array<ArrayBuffer>>();
    files.set('base.sgscene', await gzip(encodeScene({
      camera: b.camera, exposure: 1 / b.scale, width: b.width, height: b.height, atlasRows: ATLAS_ROWS, sky: b.sky, sections: b.sections, ...this.atlas.finish(),
    })));
    if (this.track.length > 1) {
      files.set('frames.bin.gz', await gzip(this.frames));
      const text = new TextEncoder();
      files.set('track.txt', text.encode(encodeTrack(this.track)));
      if (this.focus.length) files.set('focus.txt', text.encode(encodeFocus(this.focus)));
    }
    return { files, notes: [...this.notes].sort(), quads: b.quads, radianceScale: b.scale, lens: b.lens };
  }

  /** 它的太阳亮度是定死的：整个场景的光按同一个倍数放大，和太阳保持原来的比例 */
  private sunlight(light: LightState): { direction: THREE.Vector3 | null; scale: number; daylight: number; key: string } {
    const i = sunOf(light);
    const key = JSON.stringify([light.ambient.toArray(), i < 0 ? null : light.dirColor[i]!.toArray()]);
    const none = { direction: null, scale: PLAIN_SCALE, daylight: 1, key };
    if (i < 0) return none;
    const color = light.dirColor[i]!.toArray();
    const ours = luminance(color) * Math.PI;
    if (!(ours > 1e-4)) return none;
    const direction = light.dir[i]!.clone().normalize();
    if (direction.y <= 0) {
      this.notes.add('sun-below');
      return none;
    }
    const theirs = solarIrradiance(direction.y);
    const full = luminance(theirs);
    if (theirs.some((v, k) => Math.abs(v / full - (color[k]! * Math.PI) / ours) > 0.1)) this.notes.add('sun-color');
    const scale = full / ours;
    return { direction, scale: Math.min(MAX_SCALE, scale), daylight: Math.min(1, MAX_SCALE / scale), key };
  }

  private sky(s: TraceSource, sun: { scale: number; daylight: number }): { width: number; height: number; data: Float32Array } {
    // 它把环境贴图再乘这个数
    const gain = sun.scale / (0.03 + 0.94 * sun.daylight);
    const look = s.look?.on && s.look.sky ? s.look : null;
    if (!look) {
      this.notes.add('background');
      const [width, height] = [64, 32];
      const ambient = s.light.ambient.toArray();
      return { width, height, data: Float32Array.from({ length: width * height * 3 }, (_, i) => ambient[i % 3]! * gain) };
    }
    const { width, height } = SKY_SIZE;
    const texture = environment(s.readSky(look, width, height, true), s.light, false);
    const from = texture.image.data as Uint16Array;
    const data = new Float32Array(width * height * 3);
    // 我们的第一行朝下、第 0 列朝 −x；它的第一行朝上、第 0 列朝 +x
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const at = ((height - 1 - y) * width + ((x + width / 2) % width)) * 4;
        for (let k = 0; k < 3; k++) data[(y * width + x) * 3 + k] = THREE.DataUtils.fromHalfFloat(from[at + k]!) * gain;
      }
    texture.dispose();
    return { width, height, data };
  }

  private look({ scene, camera, light, look }: TraceSource): void {
    if (look?.on && look.fog > 0) this.notes.add('fog');
    if (light.areaCount) this.notes.add('area-light');
    const sun = sunOf(light);
    for (let i = 0; i < light.dirCount; i++) if (i !== sun) this.notes.add('fill-light');
    scene.traverseVisible((o) => {
      if (!o.layers.test(camera.layers)) return;
      if (o instanceof THREE.Mesh ? !isTraced(o) : o instanceof THREE.Points || o instanceof THREE.Line || o instanceof THREE.Sprite) this.notes.add('untraced');
    });
  }

  private camera(camera: THREE.PerspectiveCamera, aspect: number, time: number, sun: THREE.Vector3 | null, daylight: number, scale: number): Float32Array {
    if (camera.view?.enabled || camera.filmOffset) this.notes.add('lens-shift');
    const m = camera.matrixWorld;
    const eye = new THREE.Vector3().setFromMatrixPosition(m).divideScalar(this.options.unitsPerBlock);
    const [right, up, back] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    m.extractBasis(right, up, back);
    for (const v of [right, up, back]) v.normalize();
    const forward = back.negate();
    const tan = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom;
    const block = new Float32Array(CAMERA_FLOATS);
    block.set([...eye.toArray(), ...forward.toArray(), ...right.toArray(), ...up.toArray(), tan, aspect]);
    block.set((sun ?? new THREE.Vector3(0, -1, 0)).toArray(), 14);
    block[17] = daylight;
    block[18] = time;
    block[23] = 192;
    block[27] = 1 / scale;
    block[29] = 1;
    this.track.push(trackKey(time, eye, forward, right, (Math.atan(tan) * 360) / Math.PI, this.track.at(-1)));
    return block;
  }

  /** 点光源：没有对应的灯，换成发光的面。power 是（亮度 × 朝向镜头的面积），在范围的四分之一处和引擎的亮度一致 */
  private lamps(light: LightState, scale: number): Lamp[] {
    const out: Lamp[] = [];
    for (let i = 0; i < light.pointCount; i++) {
      const p = light.point[i]!;
      const color = light.pointColor[i]!.toArray();
      const peak = Math.max(...color);
      if (!(peak > 1e-4) || !(p.w > 0)) continue;
      if (light.cone[i]!.w > -1.5) {
        this.notes.add('spot-light');
        continue;
      }
      this.notes.add('point-light');
      const reach = p.w / this.options.unitsPerBlock / 4;
      const falloff = (1 - 1 / 16) ** 2;
      out.push({ at: new THREE.Vector3(p.x, p.y, p.z).divideScalar(this.options.unitsPerBlock), color: [color[0] / peak, color[1] / peak, color[2] / peak], power: scale * Math.PI * peak * falloff * reach * reach, faces: [] });
    }
    return out;
  }

  private lamp({ at, color, power, faces }: Lamp, out: Sections): void {
    // 灯在方块里面：让方块自己发光。凸的物体从远处看，平均面积是表面积的四分之一
    const strength = faces.reduce((sum, f) => sum + (f.area / 4) * f.mean, 0);
    if (strength > 0) {
      const material = this.emitter((power * luminance(color)) / strength);
      for (const f of faces) out.add(f.quad, material);
      return;
    }
    for (const f of faces) out.add(f.quad, 0);
    const size = Math.max(LAMP_SIZE, Math.sqrt(power / 1.5 / MAX_UNIFORM));
    const radiance = Math.max(1, Math.min(MAX_UNIFORM, Math.round(power / 1.5 / (size * size))));
    const rgb = [byte(color[0]), byte(color[1]), byte(color[2])] as const;
    for (let axis = 0; axis < 3; axis++)
      for (const side of [1, -1]) {
        const corner = (u: number, v: number): Corner => {
          const p = new THREE.Vector3().setComponent(axis, side).setComponent((axis + 1) % 3, u * side).setComponent((axis + 2) % 3, v);
          return { at: p.multiplyScalar(size / 2).add(at), u: 0, v: 0, rgb };
        };
        out.add([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], ((radiance << 19) | (1 << 18) | 5) >>> 0);
      }
  }

  private emitter(scale: number): number {
    if (scale > MAX_EMISSION) this.notes.add('too-bright');
    return 5 | (Math.max(1, Math.min(255, Math.round(scale * 4))) << 8);
  }

  private mesh(mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>, out: Sections, scale: number, lamps: Lamp[]): void {
    const { geometry: g, material: m } = mesh;
    const [position, uv, color] = [g.getAttribute('position'), g.getAttribute('uv'), g.getAttribute('color')];
    const index = g.index!;
    const quads = pairs(index, (a, b) => {
      for (const attribute of [position, uv, color]) for (let k = 0; k < attribute.itemSize; k++) if (attribute.getComponent(a, k) !== attribute.getComponent(b, k)) return false;
      return true;
    });
    if (m.metalness > 0) this.notes.add('gloss');
    if (m.transparent) this.notes.add('translucent');
    const glows = m.emissiveIntensity > 0 && m.emissive.getHex() !== 0;
    // 附魔光效是叠在贴图上的另一张发光贴图，一个面写不下两张
    if (glows && m.emissiveMap !== m.map) this.notes.add('glint');
    const level = glows && m.emissiveMap === m.map ? m.emissiveIntensity * scale : 0;
    // 自己发光、不受光的（眼睛）：把颜色压暗，反射的光就看不出来
    const unlit = level > 0 && m.color.getHex() === 0;
    const dim = unlit ? 2 ** Math.max(0, Math.min(3, Math.floor(Math.log2(MAX_EMISSION / level)))) : 1;
    const tint = (level > 0 ? m.emissive : m.color).toArray() as [number, number, number];

    // 贴图坐标可能超出 0–1（重复铺）：图集里不能重复，照最大的那个面铺成一块
    const spans = quads.map((q) => [0, 1].map((k) => {
      const list = q.map((v) => uv.getComponent(v, k));
      const from = Math.floor(Math.min(...list) + 1e-4);
      return { from, size: Math.max(1, Math.ceil(Math.max(...list) - from - 1e-4)) };
    }));
    const most = (k: number) => spans.reduce((n, s) => Math.max(n, s[k]!.size), 1);
    const [cols, rows] = [most(0), most(1)];
    const soft = m.transparent && level === 0;
    const tile = this.atlas.tile(this.atlas.picture(m.map), cols, rows, {
      cut: Math.max((m.alphaTest / m.opacity) * 255, unlit || (level > 0 && m.transparent) ? 128 : 0), opacity: soft ? m.opacity : 1, soft, dim, emissive: level > 0,
    });

    const matrices = mesh instanceof THREE.InstancedMesh
      ? Array.from({ length: mesh.count }, (_, i) => { const x = new THREE.Matrix4(); mesh.getMatrixAt(i, x); return x.premultiply(mesh.matrixWorld); })
      : [null];
    quads.forEach((q, n) => {
      const flat = q.map((v) => {
        const x = tile.x + ((uv.getX(v) - spans[n]![0]!.from) / cols) * tile.width;
        const y = tile.y + ((uv.getY(v) - spans[n]![1]!.from) / rows) * tile.height;
        return { x, y, rgb: [byte(tint[0] * color.getX(v)), byte(tint[1] * color.getY(v)), byte(tint[2] * color.getZ(v))] as const };
      });
      // 发光的颜色里已经乘过顶点颜色
      if (level > 0) for (const c of flat) c.rgb = [byte(tint[0]), byte(tint[1]), byte(tint[2])];
      const [xs, ys] = [flat.map((c) => c.x), flat.map((c) => c.y)];
      const span = this.atlas.span(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
      if (span.max === 0) return;
      let material = 0;
      if (level > 0) {
        material = this.emitter(level * dim);
        if (span.min === 0) {
          material = (material | (3 << 16)) >>> 0;
          this.atlas.masked = true;
        }
      } else if (span.min < 255) material = soft ? 7 : 4;
      for (const matrix of matrices) {
        const corners = q.map((v, i): Corner => {
          const at = new THREE.Vector3().fromBufferAttribute(position, v);
          if (matrix) at.applyMatrix4(matrix);
          return { at: at.divideScalar(this.options.unitsPerBlock), u: flat[i]!.x / ATLAS_WIDTH, v: flat[i]!.y / ATLAS_ROWS, rgb: flat[i]!.rgb };
        });
        const quad = (matrix && matrix.determinant() < 0 ? [corners[0], corners[3], corners[2], corners[1]] : corners) as unknown as Quad;
        const lamp = material === 0 ? lamps.find((l) => around(quad, l.at)) : undefined;
        if (lamp) lamp.faces.push({ quad, area: areaOf(quad), mean: span.mean * luminance(quad[0].rgb.map((c) => lin(c / 255))) });
        else out.add(quad, material);
      }
    });
  }
}

/** 这个面包着灯：整个在灯那一格里，并且背对着灯 */
function around(q: Quad, lamp: THREE.Vector3): boolean {
  if (!q.every((c) => [0, 1, 2].every((k) => Math.abs(c.at.getComponent(k) - lamp.getComponent(k)) <= LAMP_BLOCK))) return false;
  const normal = new THREE.Vector3().subVectors(q[1].at, q[0].at).cross(new THREE.Vector3().subVectors(q[2].at, q[0].at));
  return normal.dot(new THREE.Vector3().subVectors(q[0].at, lamp)) > 0;
}

const areaOf = ([a, b, c, d]: Quad): number => {
  const half = (p: Corner, q: Corner, r: Corner) => new THREE.Vector3().subVectors(q.at, p.at).cross(new THREE.Vector3().subVectors(r.at, p.at)).length() / 2;
  return half(a, b, c) + half(a, c, d);
};

/** 相邻两个三角形能拼成四边形就拼，拼不成的末尾重复一个角。结果是顶点编号 */
function pairs(index: THREE.BufferAttribute, equal: (a: number, b: number) => boolean): number[][] {
  const out: number[][] = [];
  const triangle = (i: number) => [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
  for (let i = 0; i + 2 < index.count; i += 3) {
    const a = triangle(i);
    const b = i + 5 < index.count ? triangle(i + 3) : null;
    let quad: number[] | null = null;
    for (let r = 0; b && r < 9 && !quad; r++) {
      const [p, q, s] = [a[Math.floor(r / 3)]!, a[(Math.floor(r / 3) + 1) % 3]!, a[(Math.floor(r / 3) + 2) % 3]!];
      if (equal(b[r % 3]!, p) && equal(b[(r + 1) % 3]!, s)) quad = [p, q, s, b[(r + 2) % 3]!];
    }
    if (quad) i += 3;
    out.push(quad ?? [a[0]!, a[1]!, a[2]!, a[2]!]);
  }
  return out;
}

const degrees = (v: number) => (v * 180) / Math.PI;
/** 离上一个角最近的那一圈：中间按直线走，不能从 179° 绕回 −179° */
const near = (v: number, last: number | undefined) => (last === undefined ? v : v + 360 * Math.round((last - v) / 360));

function trackKey(seconds: number, eye: THREE.Vector3, f: THREE.Vector3, right: THREE.Vector3, fov: number, last: TrackKey | undefined): TrackKey {
  const yaw = Math.atan2(-f.x, f.z);
  const pitch = Math.atan2(-f.y, Math.hypot(f.x, f.z));
  const roll = Math.atan2(
    right.x * -Math.sin(yaw) * Math.sin(pitch) + right.y * Math.cos(pitch) + right.z * Math.cos(yaw) * Math.sin(pitch),
    -right.x * Math.cos(yaw) - right.z * Math.sin(yaw),
  );
  return { seconds, x: eye.x, y: eye.y, z: eye.z, fov, pitch: degrees(pitch), yaw: near(degrees(yaw), last?.yaw), roll: near(degrees(roll), last?.roll) };
}

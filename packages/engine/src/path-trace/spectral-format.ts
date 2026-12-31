// SpectralGI 的场景文件和录制目录（docs/spectral-gi.md 第 2 节）。照它的格式定义独立写的，没有抄它的代码。
// 只管字节：写、读回和校验。场景怎么换算在 spectral-scene.ts。
// 文件头是大端（Java 的 DataOutputStream），面的内容是小端。

const SCENE_MAGIC = 0x4e534753;
const SCENE_VERSION = 3;
const FRAMES_MAGIC = 0xffc05347;
/** 镜头块有几个浮点数 */
export const CAMERA_FLOATS = 32;
/** 一个面：四个顶点（位置、贴图坐标、颜色，各 24 字节）加一个材质字 */
export const QUAD_BYTES = 100;
/** 一个分区最多几个面 */
export const MAX_QUADS = 1 << 20;
const MAX_SECTIONS = 1 << 24;
const MAX_IMAGE = 32768;
const MAX_SKY = 16384;

export interface SpectralSection {
  key: readonly [number, number, number];
  /** 长度是 QUAD_BYTES 的整数倍；空的表示删掉这个分区（只在录制里有意义） */
  quads: Uint8Array;
}
export interface SpectralFrame {
  camera: Float32Array;
  exposure: number;
}
export interface SpectralScene extends SpectralFrame {
  width: number;
  height: number;
  /** 一个单位的 v 是几行；0 是整张图集 */
  atlasRows: number;
  /** 环境贴图，RGB，第一行朝上 */
  sky: { width: number; height: number; data: Float32Array } | null;
  atlas: { width: number; height: number; data: Uint8Array };
  /** LabPBR 的两张图，要么都有要么都没有，尺寸同图集 */
  maps: { spec: Uint8Array; normal: Uint8Array } | null;
  sections: SpectralSection[];
}
export interface SpectralRecordFrame extends SpectralFrame {
  seconds: number;
  /** 和上一帧不同的分区 */
  changes: SpectralSection[];
}

class Writer {
  readonly parts: Uint8Array<ArrayBuffer>[] = [];
  private view = new DataView(new ArrayBuffer(4096));
  private at = 0;

  private room(n: number): number {
    if (this.at + n > this.view.byteLength) this.flush();
    const at = this.at;
    this.at += n;
    return at;
  }
  private flush(): void {
    if (this.at) this.parts.push(new Uint8Array(this.view.buffer.slice(0, this.at)));
    this.at = 0;
  }
  int(v: number): void { this.view.setInt32(this.room(4), v); }
  float(v: number): void { this.view.setFloat32(this.room(4), v); }
  double(v: number): void { this.view.setFloat64(this.room(8), v); }
  /** 抄一份：调用方的缓冲之后可能再用 */
  bytes(b: Uint8Array): void {
    this.flush();
    if (b.length) this.parts.push(new Uint8Array(b));
  }
  done(): Uint8Array<ArrayBuffer>[] {
    this.flush();
    return this.parts;
  }
}

const bad = (what: string): never => { throw new RangeError(`invalid SpectralGI data: ${what}`); };
const finite = (list: ArrayLike<number>, what: string): void => {
  for (let i = 0; i < list.length; i++) if (!Number.isFinite(list[i])) bad(what);
};
function checkFrame(f: SpectralFrame): void {
  if (f.camera.length !== CAMERA_FLOATS) bad('camera length');
  finite(f.camera, 'camera');
  if (!Number.isFinite(f.exposure) || f.exposure < 0) bad('exposure');
}
function checkSize(width: number, height: number, limit: number, what: string): void {
  if (![width, height].every((v) => Number.isInteger(v) && v > 0 && v <= limit)) bad(what);
}
function checkSection({ key, quads }: SpectralSection): void {
  if (!key.every((v) => Number.isInteger(v) && Math.abs(v) < 2 ** 31)) bad('section key');
  if (quads.length % QUAD_BYTES !== 0 || quads.length / QUAD_BYTES > MAX_QUADS) bad('section size');
}
function writeSection(w: Writer, s: SpectralSection): void {
  checkSection(s);
  for (const v of s.key) w.int(v);
  w.int(s.quads.length / QUAD_BYTES);
  w.int(s.quads.length);
  w.bytes(s.quads);
}
function checkUnique(sections: readonly SpectralSection[]): void {
  if (new Set(sections.map((s) => s.key.join())).size !== sections.length) bad('duplicate section');
}

/** `.sgscene` 压缩前的内容 */
export function encodeScene(s: SpectralScene): Uint8Array<ArrayBuffer>[] {
  checkFrame(s);
  checkSize(s.width, s.height, MAX_IMAGE, 'image size');
  checkSize(s.atlas.width, s.atlas.height, MAX_IMAGE, 'atlas size');
  const pixels = s.atlas.width * s.atlas.height * 4;
  if (s.atlas.data.length !== pixels) bad('atlas length');
  if (!Number.isInteger(s.atlasRows) || s.atlasRows < 0 || s.atlasRows > s.atlas.height) bad('atlas rows');
  if (s.maps && (s.maps.spec.length !== pixels || s.maps.normal.length !== pixels)) bad('material maps');
  checkUnique(s.sections);
  const w = new Writer();
  w.int(SCENE_MAGIC);
  w.int(SCENE_VERSION);
  // 原点 x、z：我们的坐标不大，不用浮动原点
  w.double(0);
  w.double(0);
  w.float(s.exposure);
  w.int(s.width);
  w.int(s.height);
  for (const v of s.camera) w.float(v);
  w.int(0); // 镜头在空气里
  w.int(s.atlasRows);
  w.int(s.sky?.width ?? 0);
  w.int(s.sky?.height ?? 0);
  if (s.sky) {
    checkSize(s.sky.width, s.sky.height, MAX_SKY, 'sky size');
    if (s.sky.data.length !== s.sky.width * s.sky.height * 3) bad('sky length');
    finite(s.sky.data, 'sky');
    for (const v of s.sky.data) w.float(v);
  }
  w.int(s.atlas.width);
  w.int(s.atlas.height);
  w.int(pixels);
  w.bytes(s.atlas.data);
  for (const map of [s.maps?.spec, s.maps?.normal]) {
    w.int(map ? s.atlas.width : 0);
    w.int(map ? s.atlas.height : 0);
    w.int(map ? map.length : -1);
    if (map) w.bytes(map);
  }
  w.int(s.sections.length);
  for (const section of s.sections) {
    if (!section.quads.length) bad('empty section');
    writeSection(w, section);
  }
  return w.done();
}

/** `frames.bin.gz` 压缩前的内容，一帧一帧地交出来 */
export class FrameEncoder {
  private last = -1;

  frame(f: SpectralRecordFrame): Uint8Array<ArrayBuffer>[] {
    checkFrame(f);
    if (!Number.isFinite(f.seconds) || f.seconds < 0 || f.seconds < this.last) bad('frame time');
    checkUnique(f.changes);
    const w = new Writer();
    if (this.last < 0) w.int(FRAMES_MAGIC | 0);
    this.last = f.seconds;
    w.float(f.seconds);
    w.int(f.camera.length);
    for (const v of f.camera) w.float(v);
    w.double(0);
    w.double(0);
    w.float(f.exposure);
    w.int(f.changes.length);
    for (const s of f.changes) writeSection(w, s);
    return w.done();
  }
}

class Reader {
  private readonly view: DataView;
  at = 0;
  constructor(private readonly data: Uint8Array) {
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }
  get end(): boolean { return this.at === this.data.length; }
  private take(n: number): number {
    if (n < 0 || this.at + n > this.data.length) bad('truncated');
    const at = this.at;
    this.at += n;
    return at;
  }
  int(): number { return this.view.getInt32(this.take(4)); }
  float(): number { return this.view.getFloat32(this.take(4)); }
  double(): number { return this.view.getFloat64(this.take(8)); }
  floats(n: number): Float32Array {
    const from = this.take(n * 4);
    return Float32Array.from({ length: n }, (_, i) => this.view.getFloat32(from + i * 4));
  }
  bytes(n: number): Uint8Array {
    const from = this.take(n);
    return this.data.slice(from, from + n);
  }
}

function readSection(r: Reader): SpectralSection {
  const key = [r.int(), r.int(), r.int()] as const;
  const count = r.int();
  if (count < 0 || count > MAX_QUADS) bad('section size');
  if (r.int() !== count * QUAD_BYTES) bad('section length');
  const section = { key, quads: r.bytes(count * QUAD_BYTES) };
  for (const q of readQuads(section.quads)) for (const v of q.corners) finite([...v.at, v.u, v.v], 'vertex');
  return section;
}
function readSections(r: Reader): SpectralSection[] {
  const n = r.int();
  if (n < 0 || n > MAX_SECTIONS) bad('section count');
  const out: SpectralSection[] = [];
  for (let i = 0; i < n; i++) out.push(readSection(r));
  checkUnique(out);
  return out;
}
function readImage(r: Reader): { width: number; height: number; data: Uint8Array | null } {
  const [width, height, length] = [r.int(), r.int(), r.int()];
  if (length < 0) return width === 0 && height === 0 ? { width, height, data: null } : bad('image size');
  checkSize(width, height, MAX_IMAGE, 'image size');
  if (length !== width * height * 4) bad('image length');
  return { width, height, data: r.bytes(length) };
}

/** 读回自己写的场景，按格式定义逐项核对。只认第 3 版 */
export function decodeScene(data: Uint8Array): SpectralScene {
  const r = new Reader(data);
  if (r.int() !== SCENE_MAGIC) bad('magic');
  if (r.int() !== SCENE_VERSION) bad('version');
  if (r.double() !== 0 || r.double() !== 0) bad('origin');
  const exposure = r.float();
  const [width, height] = [r.int(), r.int()];
  checkSize(width, height, MAX_IMAGE, 'image size');
  const camera = r.floats(CAMERA_FLOATS);
  checkFrame({ camera, exposure });
  if (r.int() !== 0) bad('camera medium');
  const atlasRows = r.int();
  const [sw, sh] = [r.int(), r.int()];
  let sky: SpectralScene['sky'] = null;
  if (sw || sh) {
    checkSize(sw, sh, MAX_SKY, 'sky size');
    sky = { width: sw, height: sh, data: r.floats(sw * sh * 3) };
    finite(sky.data, 'sky');
  }
  const atlas = readImage(r);
  const spec = readImage(r);
  const normal = readImage(r);
  if (!atlas.data) return bad('missing atlas');
  if (atlasRows < 0 || atlasRows > atlas.height) bad('atlas rows');
  if (!spec.data !== !normal.data) bad('material maps');
  for (const m of [spec, normal]) if (m.data && (m.width !== atlas.width || m.height !== atlas.height)) bad('material maps');
  const sections = readSections(r);
  if (!r.end) bad('trailing bytes');
  return {
    camera, exposure, width, height, atlasRows, sky, sections,
    atlas: { width: atlas.width, height: atlas.height, data: atlas.data },
    maps: spec.data && normal.data ? { spec: spec.data, normal: normal.data } : null,
  };
}

export function decodeFrames(data: Uint8Array): SpectralRecordFrame[] {
  const r = new Reader(data);
  if (r.int() !== (FRAMES_MAGIC | 0)) bad('magic');
  const out: SpectralRecordFrame[] = [];
  while (!r.end) {
    const seconds = r.float();
    if (!Number.isFinite(seconds) || seconds < (out.at(-1)?.seconds ?? 0)) bad('frame time');
    if (r.int() !== CAMERA_FLOATS) bad('camera length');
    const camera = r.floats(CAMERA_FLOATS);
    if (r.double() !== 0 || r.double() !== 0) bad('origin');
    const exposure = r.float();
    checkFrame({ camera, exposure });
    out.push({ seconds, camera, exposure, changes: readSections(r) });
  }
  return out;
}

export interface SpectralQuad {
  corners: { at: [number, number, number]; u: number; v: number; rgba: [number, number, number, number] }[];
  material: number;
}
/** 分区里的面；位置是分区内的坐标 */
export function readQuads(quads: Uint8Array): SpectralQuad[] {
  const view = new DataView(quads.buffer, quads.byteOffset, quads.byteLength);
  const f = (at: number) => view.getFloat32(at, true);
  return Array.from({ length: quads.length / QUAD_BYTES }, (_, i) => ({
    corners: [0, 1, 2, 3].map((k) => {
      const at = i * QUAD_BYTES + k * 24;
      return { at: [f(at), f(at + 4), f(at + 8)], u: f(at + 12), v: f(at + 16), rgba: [quads[at + 20]!, quads[at + 21]!, quads[at + 22]!, quads[at + 23]!] };
    }),
    material: view.getUint32(i * QUAD_BYTES + 96, true),
  }));
}

/** 镜头轨的一个点：方块坐标；yaw 0 朝 +z、90 朝 −x，pitch 向下为正，fov 是上下的视角，都是度 */
export interface TrackKey { seconds: number; x: number; y: number; z: number; yaw: number; pitch: number; fov: number; roll: number }

const number = (v: number): string => {
  if (!Number.isFinite(v)) bad('track value');
  // 不用科学计数法，也不留 -0
  const s = v.toFixed(6).replace(/\.?0+$/, '');
  return s === '-0' ? '0' : s;
};
/** `track.txt`。逐帧取的点，中间按直线走 */
export function encodeTrack(keys: readonly TrackKey[]): string {
  if (!keys.length) bad('empty track');
  let last = -1;
  const lines = keys.map((k) => {
    if (!(k.seconds > last) || k.seconds < 0) bad('track time');
    if (!(k.fov > 0 && k.fov < 180)) bad('track fov');
    last = k.seconds;
    return [k.seconds, k.x, k.y, k.z, k.yaw, k.pitch, k.fov, k.roll].map(number).join(' ');
  });
  return ['curve linear', ...lines, ''].join('\n');
}
/** `focus.txt`：对焦距离（方块，沿镜头方向） */
export function encodeFocus(keys: readonly { seconds: number; distance: number }[]): string {
  return keys.map((k) => (k.distance > 0 ? `${number(k.seconds)} ${number(k.distance)}\n` : bad('focus distance'))).join('');
}

export async function gzip(parts: readonly Uint8Array<ArrayBuffer>[]): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([...parts]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

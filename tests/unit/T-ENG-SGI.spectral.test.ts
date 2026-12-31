// T-ENG-SGI：导出成 SpectralGI 的场景和录制（docs/spectral-gi.md）。只核对写出的文件合不合它的格式定义、内容对不对得上场景，
// 不运行它的程序。贴图、方块、灯光都是这里拼出来的。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { bakeBlockStates, type ReadJson } from '../../packages/assets/src/index';
import { LightState, registerLit, setSurface } from '../../packages/engine/src/lighting';
import { LookState } from '../../packages/engine/src/look';
import { createPlayerHandle } from '../../packages/engine/src/player-model';
import { buildStructureObject, planStructureMesh } from '../../packages/engine/src/structure-mesh';
import { decodeFrames, decodeScene, encodeScene, encodeTrack, FrameEncoder, QUAD_BYTES, readQuads, type SpectralQuad, type SpectralScene } from '../../packages/engine/src/path-trace/spectral-format';
import { solarIrradiance, SpectralRecorder, type SpectralExport } from '../../packages/engine/src/path-trace/spectral-scene';
import { SourceReader, TraceError, type TraceSource } from '../../packages/engine/src/path-trace/session';
import type { SetupContext } from '../../packages/template-sdk/src/index';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];
type Mesh = InstanceType<typeof THREE.Mesh>;
type Object3D = InstanceType<typeof THREE.Object3D>;

/** 一格 80 个设计单位 */
const UNIT = 80;
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

function texture(width: number, height: number, pixel: (x: number, y: number) => [number, number, number, number]) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(pixel(x, y), (y * width + x) * 4);
  const t = new THREE.DataTexture(data, width, height);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = t.minFilter = THREE.NearestFilter;
  return t;
}
const plain = (r: number, g: number, b: number) => texture(2, 2, () => [r, g, b, 255]);

function box(size: number, map: ReturnType<typeof plain>, options: object = {}): Mesh {
  return new THREE.Mesh(new THREE.BoxGeometry(size, size, size), registerLit(new THREE.MeshBasicMaterial({ map, ...options })));
}

interface Setup { objects?: Object3D[]; light?: (l: LightState) => void; look?: (l: LookState) => void; camera?: (c: InstanceType<typeof THREE.PerspectiveCamera>) => void }
function source({ objects = [], light: lit, look: looks, camera: move }: Setup): TraceSource {
  const scene = new THREE.Scene();
  scene.add(...objects);
  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 1, 100_000);
  camera.position.set(0, 400, 1600);
  camera.lookAt(0, 0, 0);
  move?.(camera);
  camera.updateMatrixWorld();
  const light = new LightState();
  light.on = true;
  light.ambient.set(0.2, 0.3, 0.4);
  light.dirCount = 1;
  light.dir[0]!.set(0.3, 0.8, 0.5).normalize();
  light.dirColor[0]!.set(1, 1, 1);
  lit?.(light);
  const look = looks ? new LookState() : null;
  if (look) look.on = true;
  if (look) looks!(look);
  return { scene, camera, light, look, width: 320, height: 180, unit: 1, readSky: () => { throw new Error('no sky here'); } };
}
const shoot = (...frames: Setup[]): Promise<SpectralExport> => {
  const r = new SpectralRecorder({ unitsPerBlock: UNIT });
  frames.forEach((f, i) => r.capture(source(f), 2 + i / 24));
  return r.finish();
};
const open = (e: SpectralExport): SpectralScene => decodeScene(gunzipSync(e.files.get('base.sgscene')!));

interface WorldQuad extends SpectralQuad { points: InstanceType<typeof THREE.Vector3>[] }
/** 所有的面，位置换回方块坐标 */
const worldQuads = (s: SpectralScene): WorldQuad[] => s.sections.flatMap(({ key, quads }) => readQuads(quads).map((q) => ({
  ...q, points: q.corners.map((c) => new THREE.Vector3(c.at[0] + key[0] * 16, c.at[1] + (key[1] - 8192) * 16, c.at[2] + key[2] * 16)),
})));
/** 一个面在 (s, t) 处取到的贴图颜色（和它的取法一样：最近的像素，第一行是 v = 0） */
function texel(s: SpectralScene, q: SpectralQuad, a: number, b: number): number[] {
  const at = (k: 'u' | 'v') => { const [p, u, , v] = q.corners; return p![k] + (u![k] - p![k]) * a + (v![k] - p![k]) * b; };
  const i = (Math.floor(at('v') * s.atlasRows) * s.atlas.width + Math.floor(at('u') * s.atlas.width)) * 4;
  return [...s.atlas.data.subarray(i, i + 4)];
}
const normalOf = ([a, b, c]: InstanceType<typeof THREE.Vector3>[]) => b!.clone().sub(a!).cross(c!.clone().sub(a!)).normalize();

describe('T-ENG-SGI-1 场景文件的字节', () => {
  const quad = new Uint8Array(QUAD_BYTES);
  const small = (): SpectralScene => ({
    camera: Float32Array.from({ length: 32 }, (_, i) => i / 4), exposure: 0.5, width: 320, height: 180, atlasRows: 2,
    sky: { width: 2, height: 1, data: Float32Array.of(1, 2, 3, 4, 5, 6) }, atlas: { width: 1, height: 2, data: Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8) }, maps: null,
    sections: [{ key: [-1, 8192, 3], quads: quad }],
  });
  const bytes = (s: SpectralScene) => new Uint8Array(Buffer.concat(encodeScene(s)));

  it('各项在格式规定的位置，文件头是大端', () => {
    const b = bytes(small());
    const v = new DataView(b.buffer);
    expect(String.fromCharCode(...b.subarray(0, 4))).toBe('NSGS');
    expect(v.getInt32(4)).toBe(3);
    expect(v.getFloat32(24)).toBe(0.5);
    expect([v.getInt32(28), v.getInt32(32)]).toEqual([320, 180]);
    expect(v.getFloat32(36 + 4 * 31)).toBe(31 / 4);
    expect([164, 168, 172, 176].map((at) => v.getInt32(at))).toEqual([0, 2, 2, 1]);
    // 天空 24 字节，图集 12 + 8 字节，两张没有的材质图各 12 字节
    expect([204, 208, 212].map((at) => v.getInt32(at))).toEqual([1, 2, 8]);
    expect([224, 228, 232, 236, 240, 244].map((at) => v.getInt32(at))).toEqual([0, 0, -1, 0, 0, -1]);
    expect([248, 252, 256, 260, 264, 268].map((at) => v.getInt32(at))).toEqual([1, -1, 8192, 3, 1, 100]);
    expect(b.length).toBe(272 + 100);
  });

  it('读回来一样；多一个字节、少一个字节、坏的数都不认', () => {
    const s = small();
    const b = bytes(s);
    expect(decodeScene(b)).toEqual(s);
    expect(() => decodeScene(b.subarray(0, -1))).toThrow('truncated');
    expect(() => decodeScene(Uint8Array.from([...b, 0]))).toThrow('trailing');
    expect(() => decodeScene(Uint8Array.from([0, ...b.subarray(1)]))).toThrow('magic');
    expect(() => encodeScene({ ...s, camera: s.camera.map((v, i) => (i === 3 ? NaN : v)) })).toThrow('camera');
    expect(() => encodeScene({ ...s, atlasRows: 3 })).toThrow('atlas rows');
    expect(() => encodeScene({ ...s, sections: [{ key: [0, 0, 0], quads: quad.subarray(1) }] })).toThrow('section size');
    expect(() => encodeScene({ ...s, sections: [s.sections[0]!, s.sections[0]!] })).toThrow('duplicate');
  });

  it('录制：只在开头写一次标记，时间不能倒着走，空的分区表示删掉', () => {
    const camera = small().camera;
    const e = new FrameEncoder();
    const changes = [{ key: [0, 8192, 0] as const, quads: new Uint8Array(0) }];
    const all = new Uint8Array(Buffer.concat([...e.frame({ seconds: 0, camera, exposure: 1, changes: [] }), ...e.frame({ seconds: 0.5, camera, exposure: 1, changes })]));
    expect(new DataView(all.buffer).getUint32(0)).toBe(0xffc05347);
    expect(decodeFrames(all).map((f) => [f.seconds, f.changes])).toEqual([[0, []], [0.5, changes]]);
    expect(() => e.frame({ seconds: 0.4, camera, exposure: 1, changes: [] })).toThrow('frame time');
  });
});

describe('T-ENG-SGI-2 几何和贴图', () => {
  it('方块：六个四边形，朝外，位置换成格；贴图第一行、第一列对得上', async () => {
    const map = texture(2, 2, (x, y) => [x * 255, y * 255, 0, 255]);
    const cube = box(UNIT, map);
    cube.position.set(UNIT * 40, -UNIT * 20, 0);
    const e = await shoot({ objects: [cube] });
    const s = open(e);
    const quads = worldQuads(s);
    expect(e.quads).toBe(6);
    expect(quads).toHaveLength(6);
    const center = new THREE.Vector3(40, -20, 0);
    for (const q of quads) {
      expect(q.material).toBe(0);
      const middle = q.points.reduce((a, b) => a.add(b), new THREE.Vector3()).divideScalar(4).sub(center);
      expect(middle.length()).toBeCloseTo(0.5, 4);
      expect(normalOf(q.points).dot(middle)).toBeCloseTo(0.5, 4);
      // 引擎的贴图坐标：每个角取到的颜色就是它自己的 u、v
      for (const [a, b] of [[0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]] as const) {
        const g = cube.geometry.getAttribute('uv');
        const at = q.points[0]!.clone().lerp(q.points[1]!, a).add(q.points[3]!.clone().sub(q.points[0]!).multiplyScalar(b)).sub(center).multiplyScalar(UNIT);
        const hit = uvAt(cube, at, normalOf(q.points), g);
        expect(texel(s, q, a, b).slice(0, 2)).toEqual([hit[0] > 0.5 ? 255 : 0, hit[1] > 0.5 ? 255 : 0]);
      }
    }
    for (const { quads: raw } of s.sections) for (const q of readQuads(raw)) for (const c of q.corners) for (const v of c.at) expect(v >= -8 && v <= 24).toBe(true);
  });

  it('重复铺的贴图展开，负的坐标也对；镜像、实例的面仍朝外', async () => {
    const map = texture(2, 1, (x) => [x * 200, 10, 20, 255]);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(UNIT * 3, UNIT), registerLit(new THREE.MeshBasicMaterial({ map })));
    const uv = plane.geometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 3 - 1);
    const s = open(await shoot({ objects: [plane] }));
    const [q] = worldQuads(s);
    const left = q!.points.map((p) => p.x);
    const along = [0, 1, 2, 3, 4, 5].map((k) => {
      const a = (k + 0.5) / 6;
      const flip = left[1]! === left[0]!;
      const f = (flip ? left[3]! : left[1]!) > left[0]! ? a : 1 - a;
      return texel(s, q!, flip ? 0.5 : f, flip ? f : 0.5)[0];
    });
    expect(along).toEqual([0, 200, 0, 200, 0, 200]);

    const mirrored = box(UNIT, plain(9, 9, 9));
    mirrored.scale.x = -1;
    const many = new THREE.InstancedMesh(new THREE.BoxGeometry(UNIT, UNIT, UNIT), registerLit(new THREE.MeshBasicMaterial({ map: plain(5, 5, 5) })), 2);
    many.setMatrixAt(0, new THREE.Matrix4().makeTranslation(UNIT * 5, 0, 0));
    many.setMatrixAt(1, new THREE.Matrix4().makeScale(-1, 1, 1).setPosition(-UNIT * 5, 0, 0));
    const all = worldQuads(open(await shoot({ objects: [mirrored, many] })));
    expect(all).toHaveLength(18);
    for (const x of [0, 5, -5]) {
      const near = all.filter((f) => f.points.every((p) => Math.abs(p.x - x) < 1));
      expect(near).toHaveLength(6);
      for (const f of near) expect(normalOf(f.points).dot(f.points[0]!.clone().add(f.points[2]!).divideScalar(2).sub(new THREE.Vector3(x, 0, 0)))).toBeCloseTo(0.5, 4);
    }
  });

  it('染色进顶点颜色；镂空的面、滤色片、发光面各用各的材质；整个透明的面不写', async () => {
    const holes = texture(2, 2, (x) => [255, 255, 255, x ? 255 : 0]);
    const glow = box(UNIT, plain(188, 188, 188));
    setSurface(glow, { emission: 2 });
    const eyes = new THREE.Mesh(new THREE.PlaneGeometry(UNIT, UNIT), registerLit(new THREE.MeshBasicMaterial({ map: holes, transparent: true }), { kind: 'unlit' }));
    const tinted = box(UNIT, plain(255, 255, 255), { color: 0x804020 });
    const cut = box(UNIT, holes, { alphaTest: 0.5 });
    const glass = box(UNIT, plain(255, 0, 0), { transparent: true, opacity: 0.5 });
    glass.material = registerLit(Object.assign(glass.material as InstanceType<typeof THREE.MeshBasicMaterial>, { userData: { render: 'translucent' } }));
    const gone = box(UNIT, texture(1, 1, () => [0, 0, 0, 0]), { alphaTest: 0.5 });
    [glow, eyes, tinted, cut, glass, gone].forEach((o, i) => o.position.set(i * UNIT * 3, 0, 0));
    const e = await shoot({ objects: [glow, eyes, tinted, cut, glass, gone] });
    const s = open(e);
    const at = (i: number) => worldQuads(s).filter((q) => q.points.every((p) => Math.abs(p.x - i * 3) < 1));
    const scale = e.radianceScale;

    expect(at(0)).toHaveLength(6);
    for (const q of at(0)) {
      expect(q.material & 0xff).toBe(5);
      expect(q.material >>> 16).toBe(0);
      expect(((q.material >> 8) & 255) / 4).toBeCloseTo(2 * scale, 0);
    }
    // 眼睛那一层没有写镂空的门槛，透明的地方也不能画出来。颜色压暗、倍数放大，乘起来是原来的亮度
    const [eye] = at(1);
    expect(eye!.material & 0x700ff).toBe(0x30005);
    const lit = lin(Math.max(...[0.25, 0.75].map((a) => texel(s, eye!, a, 0.5)[0]!)) / 255) * (((eye!.material >> 8) & 255) / 4);
    expect(Math.abs(lit / scale - 1)).toBeLessThan(0.05);
    expect(s.maps).not.toBeNull();
    const marked = s.maps!.spec.filter((_, i) => i % 4 === 3 && s.maps!.spec[i] === 254).length;
    expect(marked).toBeGreaterThan(0);

    expect(at(2)[0]!.corners[0]!.rgba).toEqual([0x80, 0x40, 0x20, 255]);
    expect(new Set(at(3).map((q) => q.material))).toEqual(new Set([4]));
    expect(new Set(at(4).map((q) => q.material))).toEqual(new Set([7]));
    expect(texel(s, at(4)[0]!, 0.5, 0.5)).toEqual([255, 0, 0, 128]);
    expect(at(5)).toHaveLength(0);
    expect(e.notes).toContain('translucent');
  });

  it('结构和玩家：走引擎自己的几何，面数、外框和引擎一致', async () => {
    const cube = (t: string) => ({ textures: { t }, elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: Object.fromEntries(['up', 'down', 'north', 'south', 'east', 'west'].map((f) => [f, { texture: '#t', cullface: f }])) }] });
    const files: Record<string, unknown> = { 'assets/test/blockstates/stone.json': { variants: { '': { model: 'test:block/stone' } } }, 'assets/test/models/block/stone.json': cube('test:block/stone') };
    const read: ReadJson = async (p) => files[p] ?? null;
    const palette = ['minecraft:air', 'test:stone'];
    const plan = planStructureMesh({ size: [3, 2, 3], palette, blocks: new Uint16Array(18).fill(1) }, (await bakeBlockStates(palette, read)).blocks, { renderOf: () => 'opaque' });
    const built = buildStructureObject(plan, new Map([['test:block/stone', plain(120, 120, 120)]])).object;
    built.scale.setScalar(UNIT);
    const player = (await createPlayerHandle({ texture: async () => texture(64, 64, () => [90, 60, 30, 255]) }, null, {}, () => undefined))!;
    player.setPose({});
    const size = new THREE.Box3().setFromObject(player.object).getSize(new THREE.Vector3());
    player.object.scale.multiplyScalar((UNIT * 1.8) / size.y);
    player.object.position.set(0, UNIT * 10, 0);
    const wrap = new THREE.Group();
    wrap.add(built);
    const s = open(await shoot({ objects: [wrap, player.object] }));
    const quads = worldQuads(s);
    const structure = quads.filter((q) => q.points.every((p) => p.y < 6));
    const body = quads.filter((q) => q.points.every((p) => p.y >= 6));
    expect(structure).toHaveLength(plan.triangles / 2);
    const bounds = (list: WorldQuad[]) => new THREE.Box3().setFromPoints(list.flatMap((q) => q.points));
    const expected = new THREE.Box3().setFromObject(built);
    expect(bounds(structure).min.distanceTo(expected.min.divideScalar(UNIT))).toBeLessThan(0.01);
    expect(bounds(structure).max.distanceTo(expected.max.divideScalar(UNIT))).toBeLessThan(0.01);
    // 身体六个部件，各六个面，里外两层最多 72 个
    expect(body.length).toBeGreaterThanOrEqual(36);
    expect(body.length).toBeLessThanOrEqual(72);
    // 每个面都是真的四边形，没有拆成两个三角形
    for (const q of quads) expect(q.points[2]!.distanceTo(q.points[3]!)).toBeGreaterThan(1e-3);
  });
});

/** 引擎的方块在某一点的贴图坐标 */
function uvAt(mesh: Mesh, at: InstanceType<typeof THREE.Vector3>, normal: InstanceType<typeof THREE.Vector3>, uv: { getX(i: number): number; getY(i: number): number }): [number, number] {
  const ray = new THREE.Raycaster(at.clone().addScaledVector(normal, 10), normal.clone().negate());
  const flat = new THREE.Mesh(mesh.geometry, new THREE.MeshBasicMaterial());
  const hit = ray.intersectObject(flat)[0]!;
  expect(uv.getX(hit.face!.a)).toBeDefined();
  return [hit.uv!.x, hit.uv!.y];
}

describe('T-ENG-SGI-3 灯光和天空', () => {
  it('太阳和天空保持场景里的比例：两边除以同一个倍数等于引擎的亮度', async () => {
    const e = await shoot({ objects: [box(UNIT, plain(200, 200, 200))], light: (l) => { l.dirColor[0]!.set(2, 1.9, 1.75); } });
    const s = open(e);
    const [y, daylight] = [s.camera[15]!, s.camera[17]!];
    expect([...s.camera.slice(14, 17)].map((v) => +v.toFixed(4))).toEqual(new THREE.Vector3(0.3, 0.8, 0.5).normalize().toArray().map((v) => +v.toFixed(4)));
    const sun = solarIrradiance(y).map((v) => (v * daylight) / e.radianceScale / Math.PI);
    expect(sun[1]).toBeCloseTo(1.9, 1);
    const sky = [0, 1, 2].map((k) => (s.sky!.data[k]! * s.camera[29]! * (0.03 + 0.94 * daylight)) / e.radianceScale);
    [0.2, 0.3, 0.4].forEach((v, k) => expect(sky[k]).toBeCloseTo(v, 4));
    expect(s.exposure * e.radianceScale).toBeCloseTo(1, 5);
    expect(e.notes).toEqual(['background']);
  });

  it('太阳很弱时倍数有上限，用日光量补；没有太阳、太阳在地平线以下都不留直射光', async () => {
    const dimLight = await shoot({ objects: [box(UNIT, plain(9, 9, 9))], light: (l) => { l.dirColor[0]!.set(0.05, 0.05, 0.05); } });
    const s = open(dimLight);
    expect(dimLight.radianceScale).toBe(16);
    expect((solarIrradiance(s.camera[15]!)[1] * s.camera[17]!) / 16 / Math.PI).toBeCloseTo(0.05, 2);
    for (const light of [(l: LightState) => { l.dirCount = 0; }, (l: LightState) => { l.dir[0]!.set(0, -1, 0); }]) {
      const none = open(await shoot({ objects: [box(UNIT, plain(9, 9, 9))], light }));
      expect(none.camera[15]).toBe(-1);
      expect(none.camera[24]).toBe(0);
    }
  });

  it('天空贴图：第一行朝上，第 0 列朝 +x，往右转向 +z；不含太阳', async () => {
    const src = source({ objects: [box(UNIT, plain(9, 9, 9))], look: (l) => { l.sky = true; }, light: (l) => l.ambient.set(1, 1, 1) });
    // 引擎的天空：第一行朝下。红记 x、绿记 y、蓝记 z（都挪到 0–2）
    src.readSky = (_l, w, h) => {
      const out = new Float32Array(w * h * 4);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const th = ((j + 0.5) / h - 0.5) * Math.PI;
        const ph = ((i + 0.5) / w - 0.5) * 2 * Math.PI;
        out.set([1 + Math.cos(ph) * Math.cos(th), 1 + Math.sin(th), 1 + Math.sin(ph) * Math.cos(th), 1], (j * w + i) * 4);
      }
      return out;
    };
    const r = new SpectralRecorder({ unitsPerBlock: UNIT });
    r.capture(src, 0);
    const e = await r.finish();
    const s = open(e);
    const { width, height, data } = s.sky!;
    const gain = e.radianceScale / (0.03 + 0.94 * s.camera[17]!);
    let peak = 0;
    for (const v of data) peak = Math.max(peak, v);
    expect(peak / gain).toBeLessThan(2.05);
    for (const d of [[1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1], [0.6, 0.5, -0.6], [0, 0.99, 0.1], [0, -0.99, 0.1]] as const) {
      const v = new THREE.Vector3(...d).normalize();
      // 照它查天空的办法：u = atan2(z, x) / 2π，v = acos(y) / π
      const u = Math.atan2(v.z, v.x) / (2 * Math.PI);
      const x = Math.floor((u - Math.floor(u)) * width) % width;
      const y = Math.min(height - 1, Math.floor((Math.acos(v.y) / Math.PI) * height));
      v.toArray().forEach((c, k) => expect(data[(y * width + x) * 3 + k]! / gain).toBeCloseTo(1 + c, 1));
    }
  }, 60_000);

  it('点光源换成发光的小方块，在范围的四分之一处照度和引擎一致；灯在方块里时让那个方块发光', async () => {
    const lamp = (l: LightState) => { l.pointCount = 1; l.point[0]!.set(0, 0, 0, UNIT * 8); l.pointColor[0]!.set(1, 0.5, 0.25); };
    const far = box(UNIT, plain(100, 100, 100));
    far.position.set(UNIT * 6, 0, 0);
    const e = await shoot({ objects: [far], light: lamp });
    const cube = worldQuads(open(e)).filter((q) => q.points.every((p) => p.length() < 1));
    expect(cube).toHaveLength(6);
    const m = cube[0]!.material;
    expect([m & 0xff, (m >>> 18) & 1]).toEqual([5, 1]);
    for (const q of cube) expect(normalOf(q.points).dot(q.points[0]!)).toBeGreaterThan(0);
    const side = cube[0]!.points[0]!.distanceTo(cube[0]!.points[1]!);
    // 凸的物体平均的正对面积是表面积的四分之一；2 格远
    const irradiance = ((m >>> 19) * 1.5 * side * side) / 4 / e.radianceScale;
    expect(irradiance / (Math.PI * (1 - 1 / 16) ** 2)).toBeCloseTo(1, 1);
    expect(lin(cube[0]!.corners[0]!.rgba[1] / 255)).toBeCloseTo(0.5, 2);

    const inside = await shoot({ objects: [box(UNIT, plain(255, 255, 255)), far], light: lamp });
    const glowing = worldQuads(open(inside)).filter((q) => (q.material & 0xff) === 5);
    expect(glowing).toHaveLength(6);
    expect(glowing.every((q) => ((q.material >>> 18) & 1) === 0 && q.points.every((p) => Math.abs(p.length() - Math.sqrt(0.75)) < 1e-4))).toBe(true);
    expect(inside.notes).toContain('point-light');
  });

  it('换不过去的都有说明', async () => {
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.MeshBasicMaterial());
    const e = await shoot({
      objects: [box(UNIT, plain(9, 9, 9)), sign],
      look: (l) => { l.fog = 0.5; },
      light: (l) => {
        l.dirCount = 2;
        l.dirColor[0]!.set(1, 0.2, 0.1);
        l.dirColor[1]!.set(1, 1, 1);
        l.areaCount = 1;
        l.pointCount = 1;
        l.pointColor[0]!.set(1, 1, 1);
        l.cone[0]!.set(0, -1, 0, 0.8);
      },
    });
    expect(e.notes).toEqual(['area-light', 'background', 'fill-light', 'fog', 'spot-light', 'sun-color', 'untraced']);
  });
});

describe('T-ENG-SGI-4 镜头和一段区间', () => {
  it('镜头块：位置、朝向、视角；镜头轨的角度算回同一组朝向，转过一圈不往回绕', async () => {
    const angles = [170, 178, 186, 194];
    const frames = angles.map((yaw): Setup => ({
      objects: [box(UNIT, plain(9, 9, 9))],
      camera: (c) => { c.position.set(UNIT * 2, UNIT * 3, UNIT * 4); c.rotation.set(-0.3, (yaw * Math.PI) / 180, 0.2, 'YXZ'); c.zoom = 2; },
    }));
    const e = await shoot(...frames);
    const s = open(e);
    const c = s.camera;
    expect([...c.slice(0, 3)].map((v) => +v.toFixed(5))).toEqual([2, 3, 4]);
    const [f, r, u] = [3, 6, 9].map((i) => new THREE.Vector3().fromArray(c, i));
    expect(r!.clone().cross(f!).dot(u!)).toBeCloseTo(1, 5);
    expect(c[12]).toBeCloseTo(Math.tan(Math.PI / 9) / 2, 5);
    expect(c[13]).toBeCloseTo(16 / 9, 5);

    const lines = new TextDecoder().decode(e.files.get('track.txt')).trim().split('\n');
    expect(lines.shift()).toBe('curve linear');
    const keys = lines.map((l) => l.split(' ').map(Number));
    expect(keys).toHaveLength(4);
    const D = Math.PI / 180;
    const [, , , , yaw, pitch, fov, roll] = keys[0]!.map((v, i) => (i >= 4 ? v * D : v)) as [number, number, number, number, number, number, number, number];
    const [sy, cy, sp, cp, sr, cr] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch), Math.sin(roll), Math.cos(roll)];
    const close = (a: number[], b: InstanceType<typeof THREE.Vector3>) => a.forEach((v, k) => expect(v).toBeCloseTo(b.getComponent(k), 4));
    close([-sy * cp, -sp, cy * cp], f!);
    close([-cy * cr - sy * sp * sr, cp * sr, -sy * cr + cy * sp * sr], r!);
    close([cy * sr - sy * sp * cr, cp * cr, sy * sr + cy * sp * cr], u!);
    expect(Math.tan(fov / 2)).toBeCloseTo(c[12]!, 4);
    for (let i = 1; i < 4; i++) expect(Math.abs(keys[i]![4]! - keys[i - 1]![4]!)).toBeCloseTo(8, 3);
  });

  it('只写变了的分区：动的方块在变，不动的只在第一帧；消失的写成空的；贴图后来才出现也在图集里', async () => {
    const still = box(UNIT, plain(9, 9, 9));
    still.position.set(-UNIT * 40, UNIT * 8, UNIT * 8);
    const at = (x: number, map = plain(50, 60, 70)) => { const m = box(UNIT, map); m.position.set(x * UNIT, 8 * UNIT, 8 * UNIT); return m; };
    const e = await shoot({ objects: [still.clone(), at(4)] }, { objects: [still.clone(), at(5)] }, { objects: [still.clone(), at(5)] }, { objects: [still.clone(), at(40, plain(200, 10, 10))] }, { objects: [still.clone()] });
    const s = open(e);
    const frames = decodeFrames(gunzipSync(e.files.get('frames.bin.gz')!));
    expect(frames.map((f) => +f.seconds.toFixed(4))).toEqual([0, 1, 2, 3, 4].map((i) => +(i / 24).toFixed(4)));
    const count = (f: (typeof frames)[number]) => f.changes.map((c) => c.quads.length / QUAD_BYTES);
    expect(s.sections).toHaveLength(2);
    expect(frames.map(count)).toEqual([[], [6], [], [6, 0], [0]]);
    const late = frames[3]!.changes.find((c) => c.quads.length)!;
    expect(texel(s, readQuads(late.quads)[0]!, 0.5, 0.5)).toEqual([200, 10, 10, 255]);
    // 每一帧的镜头块和曝光都在
    for (const f of frames) expect(f.exposure).toBe(s.exposure);
  });

  it('同样的场景写两次逐字节相同；只有一个时刻时只有场景文件', async () => {
    const make = () => shoot({ objects: [box(UNIT, texture(4, 4, (x, y) => [x * 60, y * 60, 7, 255]))] });
    const [a, b] = await Promise.all([make(), make()]);
    expect([...a.files.keys()]).toEqual(['base.sgscene']);
    expect(Buffer.from(a.files.get('base.sgscene')!).equals(Buffer.from(b.files.get('base.sgscene')!))).toBe(true);
  });

  it('景深：对焦距离换成格；灯光变了、正交镜头、空场景都说得出来', async () => {
    const focused: Setup = { objects: [box(UNIT, plain(9, 9, 9))], look: (l) => { l.aperture = 2; l.focus = UNIT * 12; } };
    const e = await shoot(focused, { ...focused, light: (l) => l.ambient.set(1, 1, 1) });
    expect(e.lens!.focus).toBeCloseTo(12, 5);
    expect(e.lens!.aperture).toBeGreaterThan(0);
    expect(new TextDecoder().decode(e.files.get('focus.txt'))).toBe('0 12\n0.041667 12\n');
    expect(e.notes).toContain('light-changes');
    const r = new SpectralRecorder({ unitsPerBlock: UNIT });
    expect(() => r.capture({ ...source(focused), camera: new THREE.OrthographicCamera() }, 0)).toThrow(TraceError);
    await expect(new SpectralRecorder({ unitsPerBlock: UNIT }).finish()).rejects.toThrow('nothing was captured');
    expect(() => new SpectralRecorder({ unitsPerBlock: 0 })).toThrow(RangeError);
    expect(() => encodeTrack([{ seconds: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 180 }])).toThrow('fov');
  });

  it('引擎取场景的一侧：只留第一个有东西可追踪的合成，重来时清掉', () => {
    const reader = new SourceReader();
    const text = source({ objects: [new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial())] });
    const [first, second] = [source({ objects: [box(1, plain(1, 1, 1))] }), source({ objects: [box(1, plain(1, 1, 1))] })];
    reader.capture({}, text);
    expect(() => reader.result()).toThrow(TraceError);
    reader.capture({}, first);
    reader.capture({}, second);
    expect(reader.result()).toBe(first);
    reader.reset();
    reader.shaded();
    expect(() => reader.result()).toThrow('shader pack');
  });
});

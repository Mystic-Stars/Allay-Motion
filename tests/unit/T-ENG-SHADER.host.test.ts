import { describe, expect, it } from 'vitest';
import { HostSession } from '../../packages/engine/src/shaders/session';
import { pixelBytes } from '../../packages/engine/src/shaders/verify';
import { hostPackSchema, type FrameRequest, type HostReply } from '../../packages/template-sdk/src';
import { prepare } from '../../packages/engine/src/shaders/programs';
import { nativeFixture } from '../fixtures/native-pack';

type Put = FrameRequest['geometries'][number];
type Draw = FrameRequest['draws'][number];
const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const geometry = (): Put => ({
  id: 1, indexVersion: 0, groups: [], index: new Uint16Array([0, 1, 2, 0, 2, 3]),
  attributes: [{ name: 'position', size: 3, version: 0, array: new Float32Array(12) }, { name: 'uv', size: 2, version: 0, array: new Float32Array(8) }],
});
const draw = (): Draw => ({
  mesh: 1, geometry: 1, grouped: false, matrix: identity, range: [0, 6], layer: 'terrain',
  materials: [{ id: 1, shader: false, visible: true, color: [1, 1, 1], opacity: 1, transparent: false, alphaTest: 0, side: 0, uv: [1, 0, 0, 0, 1, 0, 0, 0, 1], surface: [1, 0] }],
});
const frame = (geometries: unknown[] = [geometry()], draws: unknown[] = [draw()], textures: unknown[] = []) => ({
  type: 'frame', seq: 7, width: 64, height: 64, camera: { projection: identity, world: identity }, scene: {}, t: 0, fps: 60, sampling: { samples: 1, sample: 0, more: false, glow: false }, fresh: true, opaque: false, points: [], geometries, draws, textures,
});
const RAW = { target: 0x806f, internal: 'RGBA8', width: 2, height: 2, depth: 2, format: 0x1908, type: 0x1401, data: new Uint8Array(32) };
const load = (pixels: unknown, more = {}) => ({ type: 'load', seq: 7, width: 64, height: 64, images: [['texture.composite.colortex5', { blur: false, clamp: true, pixels }]], ...more });

const PACK = { data: nativeFixture().data, options: {} };
/** 把消息直接交给会话，返回错误说明和碰过的 GL 成员 */
function send(message: unknown) {
  const touched: string[] = [];
  const replies: HostReply[] = [];
  const gl = new Proxy({}, { get: (_, name) => { touched.push(String(name)); return () => 0; }, has: (_, name) => { touched.push(String(name)); return true; } });
  const session = new HostSession(gl as ConstructorParameters<typeof HostSession>[0], { post: (reply) => replies.push(reply) }, PACK);
  session.receive(message);
  expect(replies).toHaveLength(1);
  const [reply] = replies;
  return { reason: reply!.type === 'error' ? reply!.message : reply!.type, touched };
}
const refused = (message: unknown, reason: RegExp) => {
  const result = send(message);
  expect(result.reason).toMatch(reason);
  expect(result.touched).toEqual([]);
};
const instances = (count: number, matrix: number, color?: number, opacity?: number) => ({
  ...draw(), instances: { count, matrix: new Float32Array(matrix), ...(color !== undefined && { color: new Float32Array(color) }), ...(opacity !== undefined && { opacity: new Float32Array(opacity) }) },
});

describe('T-ENG-SHADER-HOST 独立渲染进程不信任收到的消息，核对不过就不碰 OpenGL', () => {
  it('正常的消息过得了核对，只差没有装载包', () => {
    refused(frame(), /no shader pack loaded/);
    refused(frame([geometry()], [instances(2, 32, 6, 2)]), /no shader pack loaded/);
  });
  it('包自带的贴图：长度由尺寸和格式算，格式组合只认表里的', () => {
    refused(load({ ...RAW, data: new Uint8Array(31) }), /invalid texture data/);
    refused(load({ ...RAW, data: new Uint8Array(33) }), /invalid texture data/);
    refused(load({ ...RAW, type: 0x1406 }), /invalid texture data/);
    refused(load({ width: 4, height: 4, data: new Uint8Array(63) }), /invalid texture data/);
    refused(load({ ...RAW, format: 0x1907 }), /unsupported pixel format/);
    refused(load({ ...RAW, type: 0x8368, format: 0x8d99 }), /unsupported pixel format/);
    refused(load({ ...RAW, type: 0x1406, format: 0x8d99, internal: 'RGBA32UI', data: new Uint8Array(128) }), /unsupported pixel format/);
    refused(load({ ...RAW, format: 0x8d99 }), /unsupported texture format/);
    refused(load({ ...RAW, internal: 'DEPTH' }), /unsupported texture format/);
    refused(load({ ...RAW, target: 0x8513 }), /invalid texture target/);
    refused(load({ ...RAW, target: 0x0de1 }), /invalid texture size/);
    refused(load({ ...RAW, width: -1 }), /invalid request/);
    refused(load({ ...RAW, data: new Uint8Array(new SharedArrayBuffer(32)) }), /shared memory/);
  });
  it('光影包只能由主进程给：带源码、选项或包 id 的消息整条拒绝', () => {
    for (const more of [{ data: PACK.data }, { options: {} }, { options: { MODE: '2' } }, { data: PACK.data, options: {} }, { packId: 'a'.repeat(64) }, { pack: PACK }]) refused(load(RAW, more), /invalid request/);
    refused({ ...frame(), options: { MODE: '2' } }, /invalid request/);
  });
  it('选项只认包自己声明的名字和可选值，别的进不了源码', () => {
    for (const options of [{ 'X\n#error': '1' }, { MODE: '2\n#error injected' }, { MODE: '2 // [1 2]' }, { MODE: '2;' }, { MODE: '' }, { MODE: 2 }]) expect(hostPackSchema.safeParse({ data: PACK.data, options }).success).toBe(false);
    const { data } = nativeFixture();
    data.files['composite.fsh'] = data.files['composite.fsh']!.replace('\n', '\n#define MODE 1 // [1 2]\n#define FIXED 1\nconst float LEVEL = 0.5; // [0.5 1.0]\n').replace('1.0);\n}', 'LEVEL * float(MODE + FIXED));\n}');
    const text = (options: Record<string, string>) => prepare(data, options, true).programs.get('composite')!.fragment;
    const usual = text({});
    expect(text({ MODE: '2' })).not.toBe(usual);
    expect(text({ LEVEL: '1.0' })).not.toBe(usual);
    // 格式合法但不在列表里的值、没有声明成选项的名字，都当没给
    for (const [name, value] of [['MODE', '3'], ['MODE', 'discard'], ['LEVEL', '7.0'], ['FIXED', '9'], ['total', 'evil'], ['main', 'evil']] as const) expect(text({ [name]: value })).toBe(usual);
  });
  it('材质贴图和几何：短数据、越界或负的下标、对不上的属性', () => {
    const texture = { id: 1, version: 0, width: 4, height: 4, data: new Uint8Array(63), mips: false, nearest: true, wrap: [1000, 1000] };
    refused(frame([geometry()], [draw()], [texture]), /invalid texture data/);
    const change = (patch: Partial<Record<keyof Put, unknown>>) => frame([{ ...geometry(), ...patch }]);
    refused(change({ index: new Uint32Array([0, 1, 4]) }), /index out of range/);
    refused(change({ attributes: [] }), /without position/);
    refused(change({ attributes: [geometry().attributes[0], { name: 'uv', size: 2, version: 0, array: new Float32Array(6) }] }), /invalid attribute uv/);
    refused(change({ attributes: [{ name: 'position', size: 3, version: 0, array: new Float32Array(11) }] }), /invalid attribute position/);
    refused(change({ attributes: [...geometry().attributes, { name: 'tangent', size: 4, version: 0, array: new Float32Array(16) }] }), /invalid request/);
    refused(change({ groups: [{ start: 3, count: 4, materialIndex: 0 }] }), /group out of range/);
    for (const group of [{ start: -1, count: 3 }, { start: 0.5, count: 3 }, { start: 0, count: -3 }]) refused(change({ groups: [group] }), /invalid request/);
    refused(change({ faceShade: new Float32Array(3) }), /invalid face shade/);
    refused(change({ blocks: { names: ['a'], cells: new Uint32Array(1), centers: new Float32Array(2) } }), /invalid block table/);
  });
  it('绘制范围和实例数据', () => {
    refused(frame([geometry()], [{ ...draw(), range: [-1, 3] }]), /invalid request/);
    refused(frame([geometry()], [{ ...draw(), range: [7, 3] }]), /draw range out of bounds/);
    refused(frame([], [draw()]), /unknown geometry/);
    refused(frame([geometry()], [{ ...draw(), materials: [{ ...draw().materials[0], map: 5 }] }]), /unknown texture/);
    refused(frame([geometry()], [instances(2, 31)]), /instance data: matrix/);
    refused(frame([geometry()], [instances(2, 32, 7)]), /instance data: color/);
    refused(frame([geometry()], [instances(2, 32, 2)]), /instance data: color/);
    refused(frame([geometry()], [instances(2, 32, 6, 1)]), /instance data: opacity/);
    // 不透明度挂在几何上：借别的网格的短数据
    refused(frame([geometry()], [{ ...instances(1, 16, undefined, 1), mesh: 2 }, instances(2, 32)]), /instance data: opacity/);
    refused(frame([geometry()], [{ ...draw(), transform: new Float32Array(8) }]), /no shader pack loaded/);
    const cells = { ...geometry(), attributes: [...geometry().attributes, { name: 'blockId', size: 1, version: 0, array: new Float32Array([0, 0, 1, 1]) }] };
    refused(frame([cells], [{ ...draw(), transform: new Float32Array(8) }]), /invalid transform data/);
  });
  it('总量有上限', () => {
    // 同一块内存重复引用也按份数算
    const data = new Uint8Array(8192 * 4096 * 4);
    const texture = (id: number) => ({ id, version: 0, width: 8192, height: 4096, data, mips: false, nearest: true, wrap: [1000, 1000] });
    refused(frame([geometry()], [draw()], [1, 2, 3, 4, 5].map(texture)), /frame data limit/);
    refused(load(RAW, { images: Array.from({ length: 5 }, (_, i) => [`customTexture.t${i}`, { blur: false, clamp: true, pixels: { width: 8192, height: 4096, data } }]) }), /texture data limit/);
  });
  it('每行按对齐方式补齐，10 位格式每像素 4 字节', () => {
    expect(pixelBytes(0x1903, 0x1401, 3, 2)).toBe(6);
    expect(pixelBytes(0x1903, 0x1401, 3, 2, 1, 4)).toBe(8);
    expect(pixelBytes(0x1908, 0x140b, 2, 2, 2)).toBe(64);
    expect(pixelBytes(0x1908, 0x8368, 5, 3, 1, 4)).toBe(60);
  });
});

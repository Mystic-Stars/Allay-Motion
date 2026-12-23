import { expect, test } from '@playwright/test';
import { HostSession } from '../../packages/engine/src/shaders/session';
import { nativeGL } from './native-bridge';
import type { FrameRequest, HostReply } from '../../packages/template-sdk/src/index';
import { conventionsFixture, entityFixture, nativeFixture, shadowClearFixture, shadowReuseFixture } from '../fixtures/native-pack';

// 在 Node 里直接开原生 OpenGL 4.6，走和独立进程相同的消息。只有 64 位 Windows 有这个后端。
test.skip(process.platform !== 'win32' || process.arch !== 'x64', '原生 OpenGL 后端只在 64 位 Windows 上有');

const SIZE = 64;
const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
// 正交相机，画面范围 ±1，近 0.1 远 10，站在 z = 5
const projection = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -2 / 9.9, 0, 0, 0, -10.1 / 9.9, 1];
const world = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 5, 1];
function frame(seq: number, fresh = true): FrameRequest {
  return {
    type: 'frame', seq, width: SIZE, height: SIZE, camera: { projection, world },
    scene: { worldTime: { start: 6000, speed: 0 } }, t: 0.5, fps: 60, warmup: 2, sampling: { samples: 1, sample: 0, more: false, glow: false }, fresh, opaque: true, points: [], textures: [],
    geometries: [{ id: 1, attributes: [
      { name: 'position', size: 3, version: 0, array: new Float32Array([-1, -1, 0, 0, -1, 0, 0, 1, 0, -1, 1, 0]) },
      { name: 'normal', size: 3, version: 0, array: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]) },
      { name: 'uv', size: 2, version: 0, array: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]) },
    ], index: new Uint16Array([0, 1, 2, 0, 2, 3]), indexVersion: 0, groups: [] }],
    draws: [{ mesh: 1, geometry: 1, grouped: false, matrix: identity, range: [0, 0x7fffffff], layer: 'terrain', block: 'minecraft:stone',
      materials: [{ id: 1, shader: false, visible: true, color: [1, 1, 1], opacity: 1, transparent: false, alphaTest: 0, side: 0, uv: [1, 0, 0, 0, 1, 0, 0, 0, 1], surface: [1, 0] }] }],
  };
}

test('T-ENG-SHADER-9 原生后端：计算和几何着色器、存储缓冲、可读写图像、三维贴图、加载器的约定、坏消息和重复渲染', async () => {
  const replies: HostReply[] = [];
  const gl = await nativeGL();
  const { data } = nativeFixture();
  const open = (pack: typeof data) => new HostSession(gl, { post: (message) => replies.push(message) }, { data: pack, options: {} });
  let session = open(data);
  const send = (message: unknown) => { session.receive(structuredClone(message)); return replies.pop(); };
  /** 包和会话绑定，换包就是另开一个会话 */
  const change = (pack: typeof data, seq: number, images: unknown[] = []) => { session.dispose(); session = open(pack); return send({ type: 'load', seq, width: SIZE, height: SIZE, images }); };
  try {
    expect(send(frame(1))).toMatchObject({ type: 'error', seq: 1, message: expect.stringContaining('no shader pack') });
    const load = { type: 'load', seq: 2, width: SIZE, height: SIZE, images: [
      ['texture.composite.colortex5', { blur: false, clamp: true, pixels: { target: 0x806f, internal: 'RGBA8', width: 2, height: 2, depth: 2, format: 0x1908, type: 0x1401, data: data.textures['lut.dat'] } }],
    ] };
    expect(send(load)).toMatchObject({ type: 'ready', seq: 2 });
    // 一个会话只装一次，消息里带来的源码不认
    expect(send({ ...load, seq: 2 })).toMatchObject({ type: 'error', message: expect.stringContaining('already has its shader pack') });
    expect(send({ ...load, data, options: {} })).toMatchObject({ type: 'error', message: expect.stringContaining('invalid request') });
    const first = send(frame(3));
    if (first?.type !== 'pixels') throw new Error(JSON.stringify(first));
    const pixel = (x: number, y: number) => { const v = new Uint32Array(first.data.buffer, first.data.byteOffset)[y * SIZE + x]!; return [v & 1023, (v >>> 10) & 1023, (v >>> 20) & 1023, v >>> 30]; };
    expect(pixel(16, 32)).toEqual([1023, 1023, 1023, 3]);
    // 几何已经传过，第二次不用再带
    const again = send({ ...frame(4), geometries: [] });
    expect(again?.type === 'pixels' && Buffer.compare(again.data, first.data)).toBe(0);
    // 下标越界、尺寸不对的消息被拒绝，会话还能继续用
    const bad = frame(5);
    bad.geometries[0]!.index = new Uint16Array([0, 1, 9]);
    expect(send(bad)).toMatchObject({ type: 'error', seq: 5, message: expect.stringContaining('index out of range') });
    expect(send({ ...frame(6), width: 1e9 })).toMatchObject({ type: 'error', seq: 6, message: expect.stringContaining('invalid request') });
    expect(send(frame(7))).toMatchObject({ type: 'pixels', seq: 7 });
    // 换一个包：顶点坐标、提前翻转、同组贴图和全屏 tex 照加载器的约定
    const conventions = conventionsFixture();
    expect(change(conventions, 9, [
      ['texture.composite.colortex5', { blur: false, clamp: true, pixels: { target: 0x0de1, internal: 'RGBA8', width: 1, height: 1, depth: 1, format: 0x1908, type: 0x1401, data: conventions.textures['zero.dat'] } }],
    ])).toMatchObject({ type: 'ready' });
    const wide = frame(10);
    wide.geometries[0]!.attributes[0]!.array = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
    const checked = send(wide);
    if (checked?.type !== 'pixels') throw new Error(JSON.stringify(checked));
    // 第二处在右上角：全屏一遍画的是矩形，不是一个大三角形
    for (const at of [32 * SIZE + 32, 60 * SIZE + 60]) {
      const v = new Uint32Array(checked.data.buffer, checked.data.byteOffset)[at]!;
      expect([v & 1023, (v >>> 10) & 1023, (v >>> 20) & 1023]).toEqual([1023, 1023, 1023]);
    }
    // 实体和手持物品的编号不混进方块编号
    expect(change(entityFixture(), 13)).toMatchObject({ type: 'ready' });
    for (const [layer, block, expected] of [['entities', 'minecraft:player', [1023, 1023, 0]], ['hand', 'minecraft:torch', [1023, 0, 1023]]] as const) {
      const request = frame(14);
      Object.assign(request.draws[0]!, { layer, block });
      const drawn = send(request);
      if (drawn?.type !== 'pixels') throw new Error(JSON.stringify(drawn));
      const v = new Uint32Array(drawn.data.buffer, drawn.data.byteOffset)[32 * SIZE + 16]!;
      expect([v & 1023, (v >>> 10) & 1023, (v >>> 20) & 1023]).toEqual(expected);
    }
    // 阴影颜色缓冲的清除颜色和不清除
    expect(change(shadowClearFixture(), 11)).toMatchObject({ type: 'ready' });
    const cleared = send(frame(12));
    if (cleared?.type !== 'pixels') throw new Error(JSON.stringify(cleared));
    const c = new Uint32Array(cleared.data.buffer, cleared.data.byteOffset)[32 * SIZE + 32]!;
    expect([c & 1023, (c >>> 10) & 1023]).toEqual([0, 1023]);
    expect(Math.abs(((c >>> 20) & 1023) - 767)).toBeLessThan(6);
    // 阴影遍的输入不变时沿用上一遍的，读帧号的每遍重画
    for (const counted of [false, true]) {
      expect(send({ type: 'load', seq: 15, data: shadowReuseFixture(counted), options: {}, width: SIZE, height: SIZE, images: [] })).toMatchObject({ type: 'ready' });
      const reused = send(frame(16));
      if (reused?.type !== 'pixels') throw new Error(JSON.stringify(reused));
      const v = new Uint32Array(reused.data.buffer, reused.data.byteOffset)[32 * SIZE + 32]!;
      expect([v & 1023, (v >>> 10) & 1023], `counted ${counted}`).toEqual([1023, 1023]);
    }
    session.receive({ type: 'reset' });
    expect(send({ ...frame(8), geometries: [] })).toMatchObject({ type: 'error', seq: 8, message: expect.stringContaining('unknown geometry') });
  } finally { session.dispose(); }
});

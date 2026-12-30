// 合成的 BVH，仅含为验证数学和边界构造的骨段和数字。
import { describe, expect, it, vi } from 'vitest';
import { parseBvh } from '../../apps/desktop/src/renderer/features/animation/pose/bvh';
import { captureSummary, convertCapture } from '../../apps/desktop/src/renderer/features/animation/pose/convert';
import { placeCapture, type CapturePlacement } from '../../apps/desktop/src/renderer/features/animation/pose/place';
import { CaptureRequest, CaptureResponse, MAX_BVH_BYTES, type CaptureSettings } from '../../apps/desktop/src/renderer/features/animation/pose/protocol';
import { openCapture, type CaptureState } from '../../apps/desktop/src/renderer/features/animation/pose/session';
import { draftTemplateCode } from '../../apps/desktop/src/shared/animation/compile';
import { propValue, type EaseEval } from '../../apps/desktop/src/shared/animation/edit';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema, DOC_PARAM, MAX_KEYS, newAnimationDoc, parseAnimation, serializeAnimation } from '../../apps/desktop/src/shared/animation/schema';
import { createPlayerHandle } from '../../packages/engine/src/player-model';
import type { PlayerHandle } from '../../packages/template-sdk/src/index';
import { runAnimation, THREE } from './helpers/anim-runtime';

const solve: EaseEval = () => (x) => x;
const encode = (text: string) => new TextEncoder().encode(text).buffer;
const read = (text: string) => parseBvh(encode(text));
const sample = [
  'HIERARCHY',
  'ROOT Hips { OFFSET 0 95 0 CHANNELS 6 Xposition Yposition Zposition Yrotation Xrotation Zrotation',
  ' JOINT Spine { OFFSET 0 30 0 CHANNELS 1 Yrotation',
  '   JOINT Head { OFFSET 0 20 0 CHANNELS 1 Yrotation End Site { OFFSET 0 20 0 } }',
  '   JOINT mixamorig:RightArm { OFFSET -15 20 0 CHANNELS 1 Zrotation',
  '     JOINT RightForeArm { OFFSET -25 0 0 CHANNELS 1 Yrotation End Site { OFFSET -25 0 0 } } } }',
  ' JOINT LeftUpLeg { OFFSET 8 0 0 CHANNELS 1 Xrotation',
  '   JOINT LeftLeg { OFFSET 0 -40 0 CHANNELS 1 Xrotation End Site { OFFSET 0 -35 0 } } }',
  '}',
  'MOTION',
  'Frames: 3',
  'Frame Time: 0.1',
  '100 10 100 0 0 0 0 0 0 0 0 0',
  '100 14 115 0 0 0 0 0 90 90 -35 70',
  '100 20 120 30 0 0 10 20 90 0 0 0',
].join('\n');
const capture = read(sample);
const info = captureSummary(capture);
const convert = (patch: Partial<CaptureSettings> = {}) => convertCapture(capture, { ...info.defaults, ...patch });
const single = (rows: number[], bone = 'Head') => [
  'HIERARCHY ROOT Dummy { OFFSET 0 0 0 CHANNELS 0',
  'JOINT ' + bone + ' { OFFSET 0 10 0 CHANNELS 1 Yrotation End Site { OFFSET 0 5 0 } } }',
  'MOTION Frames:' + rows.length + ' Frame Time : 0.01',
  ...rows,
].join('\r\n');

describe('T-ANIM-BVH 本地文件和线程边界', () => {
  it('支持带命名空间、空格、科学计数、BOM、CRLF 和无末尾换行的文件', () => {
    const s = read('\uFEFF' + sample.replace('0.1', '1e-1').replace('LeftUpLeg', 'Left Up Leg').replaceAll('\n', '\r\n'));
    expect(s.interval).toBe(0.1);
    expect(s.values.length).toBe(36);
    expect(s.joints[3]!.name).toBe('mixamorig:RightArm');
    expect(captureSummary(s)).toMatchObject({ defaults: { mapping: { root: 0, body: 1, head: 2, rightArm: 3, rightElbow: 4, leftLeg: 5, leftKnee: 6 }, up: 'Y', scale: 0.01 } });
  });

  it.each([
    ['channels', sample.replace('Yposition', 'Xposition')],
    ['channels', sample.replace('Yposition', 'Qposition')],
    ['numbers', sample.replace('0.1', 'NaN')],
    ['numbers', sample.replace('115', '12foo')],
    ['numbers', sample.replace('115', '1e500')],
    ['frames', sample + ' 0'],
    ['frames', sample.replace('Frames: 3', 'Frames: 4')],
    ['frames', sample.replace('100 10 100', '100\n10 100')],
    ['syntax', sample.replace('MOTION', 'OTHER')],
    ['limits', sample.replace('0.1', '0')],
    ['limits', sample.replace('Frames: 3', 'Frames: 12001')],
    ['limits', sample.replace('Frames: 3', 'Frames: 4000')],
    ['limits', 'HIERARCHY ROOT root { OFFSET 0 0 0 CHANNELS 0 ' + 'JOINT a { OFFSET 0 0 0 CHANNELS 0 '.repeat(50)],
  ])('拒绝 %s 类错误', (error, value) => {
    expect(() => read(value)).toThrow(error);
  });

  it('大文件、畸形消息和超出片段范围的回包不进入编辑器', () => {
    const bytes = new ArrayBuffer(MAX_BVH_BYTES + 1);
    expect(() => parseBvh(bytes)).toThrow('size');
    expect(CaptureRequest.safeParse({ kind: 'open', bytes }).success).toBe(false);
    expect(CaptureRequest.safeParse({ kind: 'open', path: '/x' }).success).toBe(false);
    expect(CaptureRequest.safeParse({ kind: 'convert', id: 1, settings: { ...info.defaults, scale: Infinity } }).success).toBe(false);
    expect(CaptureResponse.safeParse({ kind: 'preview', id: 1, clip: { length: 1, tracks: { x: [{ t: 2, v: 0 }] } } }).success).toBe(false);
    expect(CaptureResponse.safeParse({ kind: 'ready', summary: info }).success).toBe(true);
    expect(CaptureResponse.safeParse({ kind: 'preview', id: 1, clip: convert() }).success).toBe(true);
  });

  it('选择文件、拖动多个数值时只排最新一次，丢弃过期回复，关闭即终止', async () => {
    const sent: CaptureRequest[] = [];
    const updates: CaptureState[] = [];
    let reply!: (data: unknown) => void;
    let closed = false;
    class TestThread {
      onmessage?: (event: { data: unknown }) => void;
      constructor() { reply = (data) => this.onmessage?.({ data }); }
      postMessage(input: unknown) { sent.push(CaptureRequest.parse(input)); }
      terminate() { closed = true; }
    }
    vi.useFakeTimers();
    vi.stubGlobal('Worker', TestThread);
    try {
      const session = openCapture(new File([sample], 'rig.BVH'), (view) => updates.push(view));
      await vi.advanceTimersByTimeAsync(0);
      expect(sent[0]?.kind).toBe('open');
      reply({ kind: 'ready', summary: info });
      await vi.advanceTimersByTimeAsync(100);
      expect(sent[1]).toMatchObject({ kind: 'convert', id: 1 });
      session.update({ ...info.defaults, heading: 20 });
      session.update({ ...info.defaults, heading: 45 });
      await vi.advanceTimersByTimeAsync(200);
      expect(sent.length).toBe(2);
      reply({ kind: 'preview', id: 1, clip: convert() });
      expect(updates.at(-1)?.clip).toBeUndefined();
      expect(sent[2]).toMatchObject({ kind: 'convert', id: 3, settings: { heading: 45 } });
      const shown = convert({ heading: 45 });
      reply({ kind: 'preview', id: 3, clip: shown });
      expect(updates.at(-1)?.clip).toEqual(shown);
      session.close();
      reply({ kind: 'error', id: 3, error: 'empty' });
      expect(updates.at(-1)?.clip).toEqual(shown);
      expect(closed).toBe(true);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});

describe('T-ANIM-BVH 骨骼与关键帧', () => {
  it('T 字肩臂校准、肘膝方向、脊柱传到头、根旋转只算一次', () => {
    const t = convert().tracks;
    expect(t.rightArmZ![0]!.v).toBeCloseTo(90);
    expect(t.rightArmZ![1]!.v).toBeCloseTo(0);
    expect(t.rightElbow![1]!.v).toBeCloseTo(90);
    expect(t.leftLegX![1]!.v).toBeCloseTo(-35);
    expect(t.leftKnee![1]!.v).toBeCloseTo(70);
    expect(t.bodyY!.at(-1)!.v).toBeCloseTo(-10);
    expect(t.headY!.at(-1)!.v).toBeCloseTo(-30);
    expect(t.rotY!.at(-1)!.v).toBeCloseTo(30);
    expect(t.leftArmX).toBeUndefined();
    expect(convert()).toEqual(convert());
  });

  it('不同旋转通道顺序的结果不同，跨 ±180° 时取短弧', () => {
    const readRotation = (order: string) => {
      const c = read('HIERARCHY ROOT Rig { OFFSET 0 0 0 CHANNELS 2 ' + order + ' }\nMOTION\nFrames: 1\nFrame Time: 0.1\n45 45');
      return convertCapture(c, captureSummary(c).defaults).tracks;
    };
    expect(readRotation('Xrotation Yrotation').rotZ![0]!.v).toBeCloseTo(35.26439);
    expect(readRotation('Yrotation Xrotation').rotZ).toBeUndefined();
    const spin = read(single([179, -179, -177]));
    expect(convertCapture(spin, captureSummary(spin).defaults).tracks.headY!.map((k) => k.v)).toEqual([-179, -183]);
  });

  it('转到欧拉奇点的前后，根的 YXZ 和部件的 ZYX 都保持连续', () => {
    const turn = read([
      'HIERARCHY ROOT Hips { OFFSET 0 0 0 CHANNELS 3 Yrotation Xrotation Zrotation',
      'JOINT Head { OFFSET 0 40 0 CHANNELS 3 Zrotation Yrotation Xrotation End Site { OFFSET 0 10 0 } } }',
      'MOTION Frames: 3 Frame Time: 0.1', '10 89 20 20 89 10', '10 90 20 20 90 10', '10 91 20 20 91 10',
    ].join('\n'));
    const tracks = convertCapture(turn, captureSummary(turn).defaults).tracks;
    expect(tracks.rotX!.map((k) => k.v)).toEqual([89, 91]);
    expect(tracks.headY!.map((k) => k.v)).toEqual([-89, -91]);
    expect(tracks.rotZ!.map((k) => k.v)).toEqual([20, 20]);
    expect(tracks.headX!.map((k) => k.v)).toEqual([10, 10]);
  });

  it('识别 Z 朝上的骨架，肘后没有末端时沿用上臂静止方向', () => {
    const up = read([
      'HIERARCHY ROOT Pelvis { OFFSET 0 0 0 CHANNELS 2 Yposition Zposition',
      'JOINT Head { OFFSET 0 0 50 CHANNELS 1 Zrotation End Site { OFFSET 0 0 5 } } }',
      'MOTION Frames: 2 Frame Time: 0.1', '0 0 0', '-20 10 20',
    ].join('\n'));
    const settings = captureSummary(up).defaults;
    expect(settings.up).toBe('Z');
    const tracks = convertCapture(up, { ...settings, scale: 0.01 }).tracks;
    expect(tracks.y!.at(-1)!.v).toBeCloseTo(0.1);
    expect(tracks.z!.at(-1)!.v).toBeCloseTo(0.2);
    expect(tracks.headY!.at(-1)!.v).toBeCloseTo(-20);
    const hand = read(sample.replace('End Site { OFFSET -25 0 0 }', ''));
    expect(convertCapture(hand, info.defaults).tracks.rightElbow![1]!.v).toBeCloseTo(90);
  });

  it('截取以第一帧为基点，按格和朝向转位移，允许原地和竖向运动', () => {
    const short = convert({ first: 1, scale: 0.1, heading: 90 });
    expect(short.length).toBe(0.1);
    expect(short.tracks.x!.map((k) => k.v)).toEqual([0, 0.5]);
    expect(short.tracks.y!.at(-1)!.v).toBeCloseTo(0.6);
    expect(short.tracks.rotY!.at(-1)!.v).toBeCloseTo(120);
    expect(convert({ movement: 'vertical' }).tracks.z).toBeUndefined();
    expect(convert({ movement: 'none' }).tracks.y).toBeUndefined();
    expect(convert({ first: 1, last: 1 }).tracks.rightElbow).toEqual([{ t: 0, v: 90 }]);
  });

  it('手动改名映射、跳过关节、拒绝关节冲突和越界范围', () => {
    expect(convert({ mapping: { root: 0, head: 1 } }).tracks.headY!.at(-1)!.v).toBeCloseTo(-10);
    expect(convert({ mapping: { root: 0, head: 1 } }).tracks.leftKnee).toBeUndefined();
    for (const mapping of [{ root: 0, head: 0 }, { root: 99 }, { root: 0, rightArm: 3, rightElbow: 6 }]) {
      expect(() => convert({ mapping })).toThrow('mapping');
    }
    expect(() => convert({ last: 3 })).toThrow('range');
    expect(() => convert({ first: 2, last: 0 })).toThrow('range');
  });

  it('长直线只保留首尾，过密时提示调整范围或容差，不会悄悄跳过高频运动', () => {
    const linear = read(single(Array.from({ length: 1000 }, (_, i) => i / 10)));
    const keys = convertCapture(linear, captureSummary(linear).defaults).tracks.headY!;
    expect(keys.at(-1)).toEqual({ t: 9.99, v: -99.9 });
    expect(keys.length).toBe(2);
    const dense = read(single(Array.from({ length: MAX_KEYS + 1 }, (_, i) => i % 2)));
    const options = captureSummary(dense).defaults;
    expect(() => convertCapture(dense, options)).toThrow('dense');
    expect(convertCapture(dense, { ...options, tolerance: 1 }).tracks.headY).toHaveLength(2);
  });
});

describe('T-ANIM-BVH 写入与回读', () => {
  const source = AnimationDocSchema.parse({
    ...newAnimationDoc('BVH'), duration: 1, layers: [{ type: 'player', id: 'p', name: 'P', size: 100, props: { rotY: 90, leftArmX: 15 } }],
  });
  const options: CapturePlacement = { at: 0.9, layer: 'p', duration: 1, extend: true, still: true, mode: 'keys', name: 'A' };

  it.each(['keys', 'instance'] as const)('以 %s 放入时保留未映射轨、使用角色朝向、扩展时长、原始输入不变', (mode) => {
    const before = structuredClone(source);
    const result = placeCapture(source, convert(), { ...options, mode }, solve);
    if ('error' in result) throw new Error(result.error);
    expect(source).toEqual(before);
    const stored = parseAnimation(serializeAnimation(result.doc));
    if (!stored.ok) throw new Error(JSON.stringify(stored.issues));
    const player = resolveDoc(stored.doc).layers[0]!;
    expect(stored.doc.duration).toBe(1.1);
    expect(player).toMatchObject({ action: 'still', props: { leftArmX: 15 } });
    expect(propValue(player, 'x', 1, solve)).toBeCloseTo(15);
    expect(propValue(player, 'rightElbow', 1, solve)).toBeCloseTo(90);
    expect(propValue(player, 'leftKnee', 1, solve)).toBeCloseTo(70);
    expect(propValue(player, 'rotY', 1.1, solve)).toBeCloseTo(120);
    if (mode === 'instance') expect(stored.doc.layers[0]!.props).toEqual(before.layers[0]!.props);
  });

  it('没有允许延长时长、目标锁定或非人形、超过 300 秒都拒绝', () => {
    const clip = convert();
    expect(placeCapture(source, clip, { ...options, extend: false }, solve)).toEqual({ error: 'range' });
    expect(placeCapture(source, clip, { ...options, at: 299.9 }, solve)).toEqual({ error: 'range' });
    const locked = structuredClone(source);
    locked.layers[0]!.locked = true;
    expect(placeCapture(locked, clip, options, solve)).toEqual({ error: 'locked' });
    const pig = AnimationDocSchema.parse({ ...source, layers: [{ type: 'entity', entity: 'minecraft:pig', name: 'Pig', id: 'p', props: {} }] });
    expect(placeCapture(pig, clip, options, solve)).toEqual({ error: 'target' });
  });

  it('入点仍以 1/30 秒存储时允许从该帧写入，没有生成任何键时明确提示', () => {
    const doc = structuredClone(source);
    doc.layers[0]!.from = 1 / 30;
    expect(placeCapture(doc, convert(), { ...options, at: 0.0333 }, solve)).toHaveProperty('doc');
    expect(placeCapture(source, { length: 0.1, tracks: { headY: [{ t: 0, v: 0 }] } }, options, solve)).toEqual({ error: 'unchanged' });
  });

  it('生成的模板和草稿在真实玩家骨架上都能弯肘，乱序访问手腕位置不漂移', async () => {
    const result = placeCapture(source, convert(), options, solve);
    if ('error' in result) throw new Error(result.error);
    const doc = AnimationDocSchema.parse(result.doc);
    const positions = async (draft: boolean) => {
      let model: PlayerHandle | undefined;
      const resources = { texture: async () => new THREE.DataTexture(new Uint8Array(64 * 64 * 4).fill(255), 64, 64) };
      const run = await runAnimation(doc, draft ? { [DOC_PARAM]: serializeAnimation(doc) } : {}, draft ? draftTemplateCode() : undefined, {
        player: async (skin, opts) => {
          model = (await createPlayerHandle(resources, skin, opts, (message) => { throw new Error(message); }))!;
          return model;
        },
      });
      const hand = (time: number) => {
        run.instance.update(time);
        const end = model?.anchor('rightArm', 'end');
        if (!end) throw new Error('没有找到右手末端');
        return new THREE.Vector3().setFromMatrixPosition(end);
      };
      const straight = hand(0.9);
      const bent = hand(1);
      expect(bent.z).toBeGreaterThan(straight.z + 0.2);
      expect(hand(0.9).distanceTo(straight)).toBeLessThan(1e-7);
      expect(hand(1).distanceTo(bent)).toBeLessThan(1e-7);
      return [straight.toArray(), bent.toArray()];
    };
    expect(await positions(true)).toEqual(await positions(false));
  });
});

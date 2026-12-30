// BVH：一个按父子顺序展开的骨架，随后每帧一行数。逐个读词，不为大文件预先构造几百万个字符串。
// Three.js 的 BVHLoader 会忽略行尾多值、跳过未知通道，并在检查数量之前就按帧分配全套对象。
import type { Capture, CaptureChannel, CaptureJoint } from '@allay/engine/mocap';
import { z } from 'zod';
import { MAX_ANIMATION_DURATION } from '../../../../shared/animation/schema';
import { CaptureError, CaptureInterval, CaptureName, MAX_BVH_BYTES, MAX_BVH_FRAMES, MAX_BVH_JOINTS, MAX_BVH_VALUES } from './protocol';

const Channel = z.enum(['Xposition', 'Yposition', 'Zposition', 'Xrotation', 'Yrotation', 'Zrotation']);
const MAX_DEPTH = 40;
const MAX_VALUE = 10_000_000;
const DECIMAL = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/;
const MotionHeader = z.strictObject({
  frames: z.int().min(1).max(MAX_BVH_FRAMES),
  interval: CaptureInterval,
  width: z.int().positive().max(6 * MAX_BVH_JOINTS),
}).refine(({ frames, interval, width }) => frames * width <= MAX_BVH_VALUES && (frames - 1) * interval <= MAX_ANIMATION_DURATION);

function numeric(token: string): number {
  if (token.length > 40 || !DECIMAL.test(token)) throw new CaptureError('numbers');
  const n = Number(token);
  if (!Number.isFinite(n) || Math.abs(n) > MAX_VALUE) throw new CaptureError('numbers');
  return n;
}

export function parseBvh(bytes: ArrayBuffer): Capture {
  if (!bytes.byteLength || bytes.byteLength > MAX_BVH_BYTES) throw new CaptureError('size');
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new CaptureError('file');
  }
  const token = /[^\s{}]+|[{}]/gu;
  const word = (): string => {
    const value = token.exec(text)?.[0];
    if (value === undefined || value.length > 96) throw new CaptureError('syntax');
    return value;
  };
  const expect = (key: string) => {
    if (word().toUpperCase() !== key) throw new CaptureError('syntax');
  };
  const vector = (): CaptureJoint['offset'] => {
    expect('OFFSET');
    return [numeric(word()), numeric(word()), numeric(word())];
  };
  let width = 0;
  const joints: CaptureJoint[] = [];
  const read = (parent: number, depth: number) => {
    if (depth > MAX_DEPTH || joints.length >= MAX_BVH_JOINTS) throw new CaptureError('limits');
    let label = '';
    for (let part = word(); part !== '{'; part = word()) {
      if (label.length + part.length > 96 || part === '}') throw new CaptureError('syntax');
      label += (label ? ' ' : '') + part;
    }
    const name = CaptureName.safeParse(label);
    if (!name.success) throw new CaptureError('syntax');
    const offset = vector();
    expect('CHANNELS');
    const n = numeric(word());
    if (!Number.isInteger(n) || n < 0 || n > 6) throw new CaptureError('channels');
    const channels: CaptureChannel[] = [];
    for (let i = 0; i < n; i++) {
      const channel = Channel.safeParse(word());
      if (!channel.success || channels.includes(channel.data)) throw new CaptureError('channels');
      channels.push(channel.data);
    }
    width += n;
    const index = joints.length;
    const joint: CaptureJoint = { parent, name: name.data, offset, channels };
    joints.push(joint);
    for (let part = word().toUpperCase(); part !== '}'; part = word().toUpperCase()) {
      if (part === 'JOINT') read(index, depth + 1);
      else if (part === 'END' && !joint.end) {
        expect('SITE');
        expect('{');
        joint.end = vector();
        expect('}');
      } else throw new CaptureError('syntax');
    }
  };
  expect('HIERARCHY');
  expect('ROOT');
  read(-1, 0);
  expect('MOTION');
  // 兼容 Frames: 42、Frames : 42 和 Frames:42。只在标题里处理冒号，保留骨骼名的命名空间。
  const header = /\s*Frames\s*:\s*([^\s]+)\s+Frame\s+Time\s*:\s*([^\s]+)[ \t]*(?:\r\n?|\n)/iy;
  header.lastIndex = token.lastIndex;
  const match = header.exec(text);
  if (!match) throw new CaptureError('syntax');
  const parsed = MotionHeader.safeParse({ frames: numeric(match[1]!), interval: numeric(match[2]!), width });
  if (!parsed.success) throw new CaptureError('limits');
  const { frames, interval } = parsed.data;
  const values = new Float64Array(width * frames);
  const samples = /[^\s]+|\r\n?|\n/gu;
  samples.lastIndex = header.lastIndex;
  let i = 0;
  let column = 0;
  for (let item = samples.exec(text); item; item = samples.exec(text)) {
    const value = item[0];
    if (value[0] === '\r' || value[0] === '\n') {
      if (column && column !== width) throw new CaptureError('frames');
      column = 0;
    } else {
      if (i >= values.length || column >= width) throw new CaptureError('frames');
      values[i++] = numeric(value);
      column++;
    }
  }
  if (i !== values.length) throw new CaptureError('frames');
  return { joints, interval, frames, values };
}

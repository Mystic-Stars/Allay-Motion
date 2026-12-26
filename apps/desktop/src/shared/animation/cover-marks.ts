// 可拖动、改色和编辑节点的标注。直接生成普通形状，不使用截图或外部图标。
import type { z } from 'zod';
import type { FrameSize } from './cover-framing';
import type { LayerSchema } from './schema';

type Part = z.input<typeof LayerSchema>;

export function arrow(id: string, name: string, x: number, y: number, scale: number, rotZ: number, color = '#FF2724'): Part {
  return {
    id, name, type: 'shape', closed: true, color, stroke: { color: '#180F21', width: 15 },
    points: [
      { x: -237, y: 68, out: { x: 115, y: -107 } }, { x: 44, y: 49, in: { x: -94, y: -30 } },
      { x: 34, y: 125 }, { x: 233, y: 23 }, { x: 97, y: -141 }, { x: 80, y: -64, out: { x: -120, y: -45 } },
      { x: -251, y: 27, in: { x: 76, y: -90 } },
    ], props: { x, y, scale, rotZ },
  };
}

export function heartPoints(step: number) {
  const points = [[-5, 1], [-5, 3], [-4, 3], [-4, 4], [-1, 4], [-1, 3], [1, 3], [1, 4], [4, 4], [4, 3], [5, 3], [5, 1], [4, 1], [4, -1], [3, -1], [3, -2], [2, -2], [2, -3], [1, -3], [1, -4], [-1, -4], [-1, -3], [-2, -3], [-2, -2], [-3, -2], [-3, -1], [-4, -1], [-4, 1]];
  return points.map(([x, y]) => ({ x: x! * step / 13, y: y! * step / 13 }));
}

export function heartRow(name: string, { width, height }: FrameSize, count = 10, full = 1): Part[] {
  const step = Math.min(134, width * 0.9 / count);
  const group: Part = { id: 'hearts', type: 'group', name, props: { y: Math.round(height * 0.385), rotZ: -3 } };
  const row = (on: boolean, n: number, offset: number): Part => ({
    type: 'shape', id: on ? 'life' : 'empty-life', parent: 'hearts', name, closed: true,
    points: heartPoints(step),
    color: on ? '#FF2336' : '#311324', stroke: { color: on ? '#17051E' : '#FFF6FA', width: step * 0.066 },
    repeat: { mode: 'grid', cols: n, rows: 1, layers: 1, spacing: { x: step, y: 0 } },
    props: { x: step * (offset + (n - count) / 2) },
  });
  return [group, ...(full ? [row(true, full, 0)] : []), ...(full < count ? [row(false, count - full, full)] : [])];
}

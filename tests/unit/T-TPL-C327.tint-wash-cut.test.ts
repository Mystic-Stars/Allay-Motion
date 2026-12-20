import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { transitionWindows } from '../../packages/templates/_lib/src/timing';
import { cellRadius, CUT, SEG, iris } from '../../packages/templates/tint-wash-cut/src/layout';
import { cameraAt, ROOM, roomGrid } from '../../packages/templates/tint-wash-cut/src/room';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/tint-wash-cut/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C327 染色满幕', () => {
  it('T-TPL-C327-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('transition');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'axis': 'vertical', 'band': 0});
  });
  it('T-TPL-C327-4 不同帧率下，三段独立伸缩，剪辑点前后一帧仍处于满幕段', () => {
    for (const fps of [24, 30, 60]) {
      const win = transitionWindows(fps, 0.2, 0.11, 2.4, (CUT - SEG.inEnd) / (SEG.outStart - SEG.inEnd));
      expect(timeAtRef(CUT, win, SEG)).toBeCloseTo(win.cutTime);
      expect(refFrameAt(win.cutTime - 1 / fps, win, SEG)).toBeGreaterThanOrEqual(SEG.inEnd - 1e-6);
      expect(refFrameAt(win.cutTime + 1 / fps, win, SEG)).toBeLessThanOrEqual(SEG.outStart + 1e-6);
    }
  });
  it('T-TPL-C327-9 同帧对拍保留空场和 376 帧完整时轴', () => {
    const d = refDurations(SEG);
    const win = transitionWindows(60, d.inDuration, d.hold, d.outDuration, (CUT - SEG.inEnd) / (SEG.outStart - SEG.inEnd));
    expect(win.duration * 60).toBeCloseTo(375, 10);
    expect(win.cutTime * 60).toBeCloseTo(189, 10);
    for (const frame of [5, 6, 23, 30, 41, 99, 189, 338, 343, 353, 362, 374]) {
      expect(refFrameAt(frame / 60, win, SEG)).toBeCloseTo(frame, 9);
    }
  });
  it('T-TPL-C327-5 工坊清单不重叠，灯链对齐，台下双箱相接', () => {
    const cells = new Map(ROOM.map(block => [[block.x, block.y, block.z].join(','), block] as const));
    expect(cells.size).toBe(ROOM.length);
    expect(cells.get('0,0,-1')).toMatchObject({ id: 'minecraft:furnace', properties: { facing: 'south' } });
    expect(cells.get('6,2,0')).toMatchObject({ id: 'minecraft:lantern', properties: { hanging: 'true' } });
    expect(cells.get('6,3,0')?.id).toBe('minecraft:chain');
    expect(cells.get('3,0,1')).toMatchObject({ id: 'minecraft:spruce_trapdoor', properties: { facing: 'east', open: 'false' } });
    expect(cells.get('4,4,0')).toMatchObject({ id: 'minecraft:dark_oak_fence', properties: { east: 'true', west: 'true' } });
    expect(cells.get('3,-2,0')).toMatchObject({ id: 'minecraft:chest', properties: { facing: 'south', type: 'right' } });
    expect(cells.get('4,-2,0')).toMatchObject({ id: 'minecraft:chest', properties: { facing: 'south', type: 'left' } });
  });
  it('T-TPL-C327-6 长停留推近，跳回基准帧时复原，宽屏裁去上下两侧', () => {
    const base = cameraAt(99);
    expect(base.zoom).toBe(1);
    expect(cameraAt(296).zoom).toBeCloseTo(1.06, 3);
    expect(cameraAt(296).fov).toBeLessThan(base.fov);
    expect(cameraAt(99, 2).fov).toBeLessThan(base.fov);
    expect(cameraAt(99)).toEqual(base);
  });
  it('T-TPL-C327-7 第 21 帧半径 84，收尾逐格缩至零', () => {
    expect(iris(21).radius).toBe(84);
    expect(iris(338).radius).toBeGreaterThan(367);
    expect(iris(351).radius).toBe(74);
    expect(iris(362).radius).toBe(0);
  });
  it('T-TPL-C327-8 负坐标还原后每格保留状态，两格箱子均登记实体', () => {
    const g = roomGrid('minecraft:quartz_block', 'minecraft:spruce_planks', 'minecraft:stone');
    expect([g.x, g.y, g.z, g.width, g.height, g.depth]).toEqual([-3, -3, -4, 15, 10, 10]);
    expect(g.palette[0]).toBe('minecraft:air');
    expect(g.blocks.filter(Boolean)).toHaveLength(ROOM.length);
    const at = (x: number, y: number, z: number) => ((y - g.y) * g.depth + z - g.z) * g.width + x - g.x;
    for (const b of ROOM) {
      const state = g.palette[g.blocks[at(b.x, b.y, b.z)]!]!;
      expect(state.split('[')[0]).toBe(b.id === 'minecraft:amethyst_block' ? 'minecraft:quartz_block' : b.id);
      for (const [k, v] of Object.entries(b.properties)) expect(state).toContain(`${k}=${v}`);
    }
    expect(g.blockEntities).toEqual([3, 4].map(x => ({ index: at(x, -2, 0), data: { kind: 'chest' } })));
  });
});

it('T-TPL-C327-10 台阶圆窗首尾保留格心半透明，四角在实测帧完成覆盖', () => {
  const centre = Math.hypot(640 / 120, 3);
  const alpha = (f: number) => Math.max(0, Math.min(1, .5 + (cellRadius(f) - centre) / 10));
  expect(alpha(1)).toBe(0);
  expect(alpha(6)).toBeCloseTo(.26, 2);
  expect(alpha(361)).toBeCloseTo(.39, 2);
  expect(alpha(362)).toBeCloseTo(.23, 2);
  expect(alpha(365)).toBe(0);
  expect(cellRadius(41)).toBeCloseTo(344.3);
  expect(cellRadius(49)).toBe(370);
  expect(cellRadius(337)).toBe(370);
  expect(cellRadius(348)).toBeCloseTo(151.4);
  for (let f = 2; f <= 49; f++) expect(cellRadius(f)).toBeGreaterThanOrEqual(cellRadius(f - 1));
  for (let f = 338; f <= 365; f++) expect(cellRadius(f)).toBeLessThanOrEqual(cellRadius(f - 1));
  expect(iris(21).radius).toBe(84);
});

// 结构登场 allay.builtin.structure-reveal 的验收测试（docs/structures.md 13.5：T-STR-TPL-1–3）。
// 画面由 test:engine 的 T-TPL-3、4、5（每个内置模板的通用检查：首末帧透明、三画幅、确定性）检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hutLayout, HUT_COLORS } from '../../packages/templates/structure-reveal/src/fallback';
import { blockEntrance, buildRanks, cutawayVisible, fitDistance, nearSides, orbitAt, type Cell } from '../../packages/templates/structure-reveal/src/reveal';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/structure-reveal/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

function box(X: number, Y: number, Z: number): Cell[] {
  const out: Cell[] = [];
  for (let y = 0; y < Y; y++) for (let z = 0; z < Z; z++) for (let x = 0; x < X; x++) out.push({ x, y, z });
  return out;
}

describe('T-STR-TPL-1 manifest 与预设', () => {
  it('合法；默认是剖开视角的试炼密室；默认参数清洗后不变', () => {
    expect(manifest.id).toBe('allay.builtin.structure-reveal');
    expect(manifest.category).toBe('overlay');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(d.structure).toBe('minecraft:trial_chambers/chamber/chamber_1');
    expect([d.cutRoof, d.cutNearWalls]).toEqual([true, true]);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
  });

  it('预设都能载入，结构 ID 合法，时长在 0.1–30 秒之间', () => {
    expect((manifest.presets ?? []).map((p) => p.key)).toEqual(['house-build', 'corridor-cutaway', 'spawner']);
    for (const preset of manifest.presets ?? []) {
      const applied = applyPreset(defs, preset, { locale: 'en' });
      expect(applied.structure).toBe(preset.params.structure);
      const total = (applied.inDuration as number) + (applied.hold as number) + (applied.outDuration as number);
      expect(total).toBeGreaterThanOrEqual(0.1);
      expect(total).toBeLessThanOrEqual(30);
    }
  });
});

describe('T-STR-TPL-2 搭建顺序', () => {
  const size: [number, number, number] = [4, 3, 4];
  const cells = box(...size);
  const seeded = (seed: number) => {
    let s = seed;
    return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  };

  it('每种排法都是 0–1 的排名、首尾各一个、同样输入同样结果', () => {
    for (const order of ['layers', 'distance', 'order', 'random'] as const) {
      const a = buildRanks(cells, size, order, seeded(7));
      const b = buildRanks(cells, size, order, seeded(7));
      expect([...a]).toEqual([...b]);
      expect(Math.min(...a)).toBe(0);
      expect(Math.max(...a)).toBe(1);
      expect(new Set(a).size).toBe(cells.length);
    }
  });

  it('从下往上：低的层全在高的层前面；由内向外：中心比角先；按文件顺序就是序号', () => {
    const layers = buildRanks(cells, size, 'layers', seeded(1));
    const maxOf = (y: number) => Math.max(...cells.map((c, i) => (c.y === y ? layers[i]! : -1)));
    const minOf = (y: number) => Math.min(...cells.map((c, i) => (c.y === y ? layers[i]! : 2)));
    expect(maxOf(0)).toBeLessThan(minOf(1));
    expect(maxOf(1)).toBeLessThan(minOf(2));
    const dist = buildRanks(cells, size, 'distance', seeded(1));
    const at = (x: number, y: number, z: number) => dist[cells.findIndex((c) => c.x === x && c.y === y && c.z === z)]!;
    expect(at(1, 0, 1)).toBeLessThan(at(0, 2, 0));
    const ord = buildRanks(cells, size, 'order', seeded(1));
    expect([...ord]).toEqual(cells.map((_, i) => i / (cells.length - 1)));
  });

  it('单个方块的入场：之前看不见，之后在原位；落下从上面来、长出来从 0 长到 1', () => {
    const lin = (x: number) => x;
    expect(blockEntrance('drop', 0, lin, 4)).toEqual({ dy: 0, scale: 0 });
    expect(blockEntrance('drop', 1, lin, 4)).toEqual({ dy: 0, scale: 1 });
    expect(blockEntrance('drop', 0.25, lin, 4)).toEqual({ dy: 3, scale: 1 });
    expect(blockEntrance('grow', 0.5, lin, 4)).toEqual({ dy: 0, scale: 0.5 });
  });
});

describe('T-STR-TPL-3 剖开与镜头', () => {
  const size: [number, number, number] = [6, 5, 6];
  const cells = box(...size);
  const visible = (opts: Parameters<typeof cutawayVisible>[2], az: number) => cells.filter((c) => cutawayVisible(c, size, opts, az));
  const all = { roof: false, height: 1, nearWalls: false, depth: 2 };

  it('走廊剖面预设：entrance_3 有 22 层、楼板在 y 5–6、10–11、15–16；显示高度 0.45 截到 y 0–9，去顶后最上面是 y = 7（有箱子的那层）', () => {
    const preset = manifest.presets!.find((p) => p.key === 'corridor-cutaway')!;
    const h = preset.params.cutHeight as number;
    const d = preset.params.cutDepth as number;
    const size22: [number, number, number] = [19, 22, 19];
    const ys = box(1, 22, 1).filter((c) => cutawayVisible(c, size22, { roof: true, height: h, nearWalls: false, depth: d }, 0)).map((c) => c.y);
    expect(Math.max(...ys)).toBe(7);
  });

  it('都关掉时全显示；去顶去掉最上 depth 层；显示高度截掉上面', () => {
    expect(visible(all, 0)).toHaveLength(cells.length);
    expect(Math.max(...visible({ ...all, roof: true }, 0).map((c) => c.y))).toBe(2);
    expect(Math.max(...visible({ ...all, height: 0.4 }, 0).map((c) => c.y))).toBe(1);
    // 显示高度和去顶一起：去掉的是截剩部分的最上面
    expect(Math.max(...visible({ ...all, height: 0.8, roof: true, depth: 1 }, 0).map((c) => c.y))).toBe(2);
  });

  it('近处的墙跟着镜头方向：东南方向看剖东、南两面；正对南面只剖南面', () => {
    const se = (Math.PI / 180) * 45;
    expect(nearSides(se)).toEqual({ east: true, west: false, south: true, north: false });
    expect(nearSides(0)).toEqual({ east: false, west: false, south: true, north: false });
    const v = visible({ ...all, nearWalls: true, depth: 1 }, se);
    expect(v.some((c) => c.x === 5 || c.z === 5)).toBe(false);
    expect(v.some((c) => c.x === 0 && c.z === 0)).toBe(true);
    const nw = visible({ ...all, nearWalls: true, depth: 1 }, se + Math.PI);
    expect(nw.some((c) => c.x === 0 || c.z === 0)).toBe(false);
  });

  it('镜头：方位角在整段里匀速转 sweep 度，首末确定；距离能放下包围球', () => {
    const o = { start: 30, sweep: 90, elevation: 35 };
    expect(orbitAt(0, 4, o).azimuth).toBeCloseTo((30 * Math.PI) / 180);
    expect(orbitAt(4, 4, o).azimuth).toBeCloseTo((120 * Math.PI) / 180);
    expect(orbitAt(2, 4, o)).toEqual(orbitAt(2, 4, o));
    expect(orbitAt(9, 4, o).azimuth).toBeCloseTo((120 * Math.PI) / 180);
    const d = fitDistance(10, 30, 16 / 9, 1);
    expect(d).toBeGreaterThan(10 / Math.sin((15 * Math.PI) / 180) - 1e-9);
    expect(fitDistance(10, 30, 16 / 9, 2)).toBeCloseTo(d / 2);
    // 竖屏时横向更紧，距离更远
    expect(fitDistance(10, 30, 9 / 16, 1)).toBeGreaterThan(d);
  });
});

describe('没有结构时的退路', () => {
  it('小屋：7 × 5 × 7，有地板、屋顶、门洞、窗、屋里的工作台；每种方块都有纯色', () => {
    const hut = hutLayout();
    expect(hut.size).toEqual([7, 5, 7]);
    const at = (x: number, y: number, z: number) => hut.blocks.find((b) => b.x === x && b.y === y && b.z === z)?.id;
    expect(at(3, 0, 3)).toBe('minecraft:cobblestone');
    expect(at(3, 4, 3)).toBe('minecraft:oak_planks');
    expect(at(3, 1, 6)).toBeUndefined();
    expect(at(0, 2, 3)).toBe('minecraft:glass');
    expect(at(2, 1, 2)).toBe('minecraft:crafting_table');
    for (const b of hut.blocks) expect(HUT_COLORS[b.id]).toMatch(/^#[0-9a-f]{6}$/);
  });
});

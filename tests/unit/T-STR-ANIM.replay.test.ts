// S6 自建动画（docs/structures.md 13.4、13.5 的 T-STR-ANIM-1）：按搭建时的顺序回放。
// 步号相同的方块同时出现；不知道步号的方块各自一组排在最前；一个步号都没有时退到按方块序号；整体时长按步数和每步的时间算。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildDuration, buildGroups, buildRanks, type Cell } from '../../packages/templates/structure-reveal/src/reveal';
import { parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const SIZE: [number, number, number] = [4, 4, 4];
const cell = (x: number, step: number): Cell => ({ x, y: 0, z: 0, step });
const none = () => 0;

describe('T-STR-ANIM-1 按搭建顺序回放', () => {
  it('步号相同的方块名次相同（同时出现），按步号先后；步号不连续也按先后排', () => {
    const cells = [cell(0, 5), cell(1, 2), cell(2, 5), cell(3, 9), cell(0, 2)];
    const r = buildRanks(cells, SIZE, 'build', none);
    expect(Array.from(r)).toEqual([0.5, 0, 0.5, 1, 0]);
    expect(buildGroups(cells).count).toBe(3);
  });

  it('不知道步号（0）的方块各自一组、按方块序号排在最前', () => {
    const cells = [cell(0, 0), cell(1, 1), cell(2, 0), cell(3, 1)];
    const g = buildGroups(cells);
    expect(Array.from(g.group)).toEqual([0, 2, 1, 2]);
    expect(g.count).toBe(3);
  });

  it('一个步号都没有（导入的、原版的结构）：和按方块序号一样', () => {
    const cells = [cell(0, 0), cell(1, 0), cell(2, 0), cell(3, 0)];
    expect(Array.from(buildRanks(cells, SIZE, 'build', none))).toEqual(Array.from(buildRanks(cells, SIZE, 'order', none)));
  });

  it('进入阶段的时长 = (步数 − 1) × 每步的时间 / (1 − 单块动画的比例)，至少 0.3 秒', () => {
    expect(buildDuration(11, 0.12, 0.22)).toBeCloseTo((10 * 0.12) / 0.78, 9);
    expect(buildDuration(1, 0.12, 0.22)).toBe(0.3);
    expect(buildDuration(0, 0.12, 0.22)).toBe(0.3);
    // 几百步的大建筑：最长 12 秒
    expect(buildDuration(500, 0.12, 0.22)).toBe(12);
    // 每一组的开始时刻正好隔 stepTime
    const d = buildDuration(5, 0.2, 0.22);
    const starts = [0, 0.25, 0.5, 0.75, 1].map((r) => r * d * (1 - 0.22));
    starts.slice(1).forEach((s, i) => expect(s - starts[i]!).toBeCloseTo(0.2, 9));
  });

  it('manifest：搭建顺序多了“按搭建时的顺序”，每一步的时间只在选它时显示', () => {
    const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/structure-reveal/manifest.json'), 'utf8')));
    if (!r.ok) throw new Error('manifest invalid');
    const defs = r.manifest.params ?? [];
    const bo = defs.find((p) => p.key === 'buildOrder');
    expect(bo?.type === 'enum' ? bo.options.map((o) => o.value) : []).toContain('build');
    const st = defs.find((p) => p.key === 'stepTime');
    expect(st?.visibleWhen).toEqual({ key: 'buildOrder', equals: 'build' });
    expect(sanitizeParams(defs, { buildOrder: 'build', stepTime: 99 }).stepTime).toBe(2);
  });
});

describe('T-STR-ANIM-4 用在动画里设的参数', () => {
  it('结构登场模板认这几个参数：选中的结构、一块块搭、按搭建时的顺序（清洗后原样保留）', async () => {
    (globalThis as { window?: unknown }).window ??= { allay: {} };
    const { REVEAL_TEMPLATE_ID, revealParamsFor } = await import('../../apps/desktop/src/renderer/features/structure-editor/store');
    const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/structure-reveal/manifest.json'), 'utf8')));
    if (!r.ok) throw new Error('manifest invalid');
    expect(r.manifest.id).toBe(REVEAL_TEMPLATE_ID);
    const id = `user:${'b'.repeat(32)}`;
    const v = sanitizeParams(r.manifest.params ?? [], revealParamsFor(id));
    expect(v).toMatchObject({ structure: id, entrance: 'build', buildOrder: 'build' });
  });
});

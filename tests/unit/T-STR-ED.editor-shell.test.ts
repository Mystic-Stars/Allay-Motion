// 结构编辑器第 1 步（docs/structures.md 13.3、13.5）：上帝视角的轨道相机、拖拽的分工、新建的空结构、界面文案。
// 视口本身（Worker 里的 WebGL）要显卡，画面留给截图检查。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { StructureDataSchema } from '../../packages/assets/src/index';
import { dragKind, fitOrbit, MAX_DISTANCE, MIN_DISTANCE, ORBIT_FOV, orbitPosition, panOrbit, rotateOrbit, zoomOrbit } from '../../apps/desktop/src/renderer/features/structure-editor/orbit';

// store.ts 会引入宿主的资源模块（要 window.allay）：只取纯函数，所以这里按需动态引入并提供最小的桩
async function loadStore() {
  (globalThis as { window?: unknown }).window ??= { allay: {} };
  return import('../../apps/desktop/src/renderer/features/structure-editor/store');
}

const dist = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

describe('T-STR-ED-0 轨道相机', () => {
  it('对准结构：目标在中心，东南上方看，整个包围球放得下', () => {
    const o = fitOrbit([24, 19, 29], 16 / 9);
    expect(o.target).toEqual([12, 9.5, 14.5]);
    const p = orbitPosition(o);
    expect(p[0]).toBeGreaterThan(12);
    expect(p[2]).toBeGreaterThan(14.5);
    expect(p[1]).toBeGreaterThan(9.5);
    const radius = 0.5 * Math.hypot(24, 19, 29);
    expect(o.distance * Math.sin(((ORBIT_FOV / 2) * Math.PI) / 180)).toBeGreaterThanOrEqual(radius);
    expect(dist(p, o.target)).toBeCloseTo(o.distance);
  });

  it('转：横向拖动改方位角，纵向改仰角且有上下限；距离不变', () => {
    const o = fitOrbit([10, 10, 10]);
    const r = rotateOrbit(o, 100, 0);
    expect(r.azimuth).toBeLessThan(o.azimuth);
    expect(r.distance).toBe(o.distance);
    expect(rotateOrbit(o, 0, 100000).elevation).toBeCloseTo((89 * Math.PI) / 180);
    expect(rotateOrbit(o, 0, -100000).elevation).toBeCloseTo((-85 * Math.PI) / 180);
  });

  it('缩放：滚轮向下拉远、向上推近，有上下限', () => {
    const o = fitOrbit([10, 10, 10]);
    expect(zoomOrbit(o, 100).distance).toBeGreaterThan(o.distance);
    expect(zoomOrbit(o, -100).distance).toBeLessThan(o.distance);
    expect(zoomOrbit(o, -1e6).distance).toBe(MIN_DISTANCE);
    expect(zoomOrbit(o, 1e6).distance).toBe(MAX_DISTANCE);
  });

  it('平移：目标在屏幕平面里挪，相机跟着挪同样的量（视线方向不变）', () => {
    const o = fitOrbit([10, 10, 10]);
    const p = panOrbit(o, 50, -30, 600);
    const moved = [p.target[0] - o.target[0], p.target[1] - o.target[1], p.target[2] - o.target[2]];
    expect(Math.hypot(...moved)).toBeGreaterThan(0);
    // 挪动和视线垂直
    const view = orbitPosition(o).map((v, i) => o.target[i]! - v);
    expect(moved.reduce((s, m, i) => s + m * view[i]!, 0)).toBeCloseTo(0, 6);
    const before = orbitPosition(o);
    const after = orbitPosition(p);
    expect(after.map((v, i) => v - before[i]!)).toEqual(moved.map((m) => expect.closeTo(m, 9)));
  });
});

describe('T-STR-ED-0 拖拽的分工与空结构', () => {
  it('中键、Alt + 左键转视角，加 Shift 平移；普通左键、右键不归相机', async () => {
    expect(dragKind({ button: 1, altKey: false, shiftKey: false })).toBe('rotate');
    expect(dragKind({ button: 0, altKey: true, shiftKey: false })).toBe('rotate');
    expect(dragKind({ button: 1, altKey: false, shiftKey: true })).toBe('pan');
    expect(dragKind({ button: 0, altKey: false, shiftKey: false })).toBeNull();
    expect(dragKind({ button: 2, altKey: false, shiftKey: false })).toBeNull();
  });

  it('新建的空结构过得了 StructureDataSchema，全是空气', async () => {
    const { emptyStructure, NEW_STRUCTURE_SIZE } = await loadStore();
    const s = emptyStructure();
    expect(StructureDataSchema.safeParse(s).success).toBe(true);
    expect(s.size).toEqual([...NEW_STRUCTURE_SIZE]);
    expect(s.blocks.every((b) => b === 0)).toBe(true);
  });

  it('界面文案两种语言都有，同样的键', () => {
    const load = (f: string) => JSON.parse(readFileSync(join(import.meta.dirname, '../../apps/desktop/src/renderer/i18n/locales', f), 'utf8')) as { structureEditor: Record<string, unknown>; command: { items: Record<string, string> } };
    const zh = load('zh-CN.json');
    const en = load('en.json');
    // i18next 的复数键（key_one / key_other 等）各语言按自己的复数规则写，比较时并回不带后缀的键
    const keys = (o: Record<string, unknown>, p = ''): string[] => [...new Set(Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' && v ? keys(v as Record<string, unknown>, `${p}${k}.`) : [`${p}${k}`.replace(/_(?:zero|one|two|few|many|other)$/, '')])))].sort();
    expect(keys(zh.structureEditor)).toEqual(keys(en.structureEditor));
    expect(zh.command.items.structureEditor && en.command.items.structureEditor).toBeTruthy();
    expect(JSON.stringify([zh.structureEditor, en.structureEditor])).not.toMatch(/Allay|悦灵/);
  });
});

// C251 十格点货单 allay.builtin.ten-bin-inventory、C252 十五席分配簿 allay.builtin.quartermaster-register 的验收测试
// （docs/templates/ten-bin-inventory.md、quartermaster-register.md）。两张卡共用 _lib/src/brick-list.ts，这里一起测：
// manifest、按参考片帧号的圆形开合和东西出现的顺序。画面本身由 test:engine 的 T-TPL-3、4、5 检查。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { appearScale, brickPoseAt, type BrickListDef } from '../../packages/templates/_lib/src/brick-list';
import { timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { DEF as D251 } from '../../packages/templates/ten-bin-inventory/src/layout';
import { DEF as D252 } from '../../packages/templates/quartermaster-register/src/layout';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const load = (dir: string) => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, `../../packages/templates/${dir}/manifest.json`), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
};
const pose = (def: BrickListDef, f: number) => {
  const win = overlayWindows(60, ...def.durations);
  return brickPoseAt(def, timeAtRef(f, win, def.seg), win);
};

describe.each([
  ['T-TPL-C251 十格点货单', 'ten-bin-inventory', 'allay.builtin.ten-bin-inventory', D251, 10],
  ['T-TPL-C252 十五席分配簿', 'quartermaster-register', 'allay.builtin.quartermaster-register', D252, 15],
] as const)('%s', (_name, dir, id, def, slots) => {
  const manifest = load(dir);
  const defs = manifest.params ?? [];

  it('manifest 合法：默认参数能装载；格子数对；预设没有未知键', () => {
    expect(manifest.id).toBe(id);
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(defs.filter((d) => /^item\d+$/.test(d.key))).toHaveLength(slots);
    expect(def.grid.cols * def.grid.rows).toBe(slots);
    expect(def.defaults).toHaveLength(slots);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of manifest.presets ?? []) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
  });

  it('圆从画面下边张开，停留时盖满整屏，最后收回；首末全空（时长改变也成立）', () => {
    const first = def.irisIn.keys[1]![0];
    expect(pose(def, first).iris.cy).toBeGreaterThan(1080);
    expect(pose(def, def.seg.inEnd).iris.r).toBeGreaterThan(Math.hypot(960, def.irisIn.cy));
    expect(pose(def, def.seg.outEnd - 0.2).iris.r).toBeLessThan(130);
    for (const [i, h, o] of [def.durations, [0.2, 0.5, 0.2], [3, 20, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      expect(brickPoseAt(def, 0, w).visible).toBe(false);
      expect(brickPoseAt(def, w.duration, w).visible).toBe(false);
    }
  });

  it('东西按参考片的帧出现，弹出时过头一点再落定', () => {
    for (let i = 0; i < slots; i++) {
      const at = def.content.appear[i] ?? def.content.appear[def.content.appear.length - 1]!;
      expect(appearScale(def, i, at - 0.1)).toBe(0);
      expect(Math.max(...[2, 3, 4, 5].map((d) => appearScale(def, i, at + d)))).toBeGreaterThan(1);
      expect(appearScale(def, i, at + 20)).toBe(1);
    }
  });
});

describe('T-TPL-C251 / C252 两张卡的不同', () => {
  it('C251 第 47 帧先出中间那格，第 78 帧最后一格；收回到画面中心。C252 收回画面下边', () => {
    expect(Math.min(...D251.content.appear)).toBe(D251.content.appear[2]);
    expect(Math.max(...D251.content.appear)).toBe(78);
    expect(D251.irisOut.cy).toBeLessThan(700);
    expect(D252.irisOut.cy).toBeGreaterThan(1080);
    expect(D252.nametag).not.toBeNull();
  });
});

it('T-TPL-C251-4 实拍前导与尾空场不裁掉，362 帧逐帧对时', async () => {
  const { boardAt, captionCount, contentAt, letterAt } = await import('../../packages/templates/ten-bin-inventory/src/motion');
  const d = defaultParams(load('ten-bin-inventory').params!, { locale: 'en' });
  expect([d.inDuration, d.hold, d.outDuration]).toEqual(D251.durations);
  const win = overlayWindows(60, ...D251.durations);
  const at = (n: number) => boardAt(n / 60, win, 60);
  expect(Math.round(win.duration * 60) + 1).toBe(362);
  for (let i = 0; i < 362; i++) expect(at(i).f).toBeCloseTo(i, 7);
  expect([0, 17, 18, 346, 347, 361].map(i => at(i).visible)).toEqual([false, false, true, true, false, false]);
  expect(at(332).radius / 3).toBeCloseTo(286.2);
  expect(at(318).zoom).toBeCloseTo(1.062);
  expect([24, 25].map(i => letterAt(i, 0).visible)).toEqual([false, true]);
  expect([29, 30, 56].map(i => captionCount(i, 27))).toEqual([0, 4, 27]);
  expect([45, 46, 47].map(i => contentAt(i, 2) > 0)).toEqual([false, true, true]);
});

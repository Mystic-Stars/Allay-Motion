import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { cornerFlash, ingredient, resultAt, ringInset, usesHeart } from '../../packages/templates/masterwork-blueprint/src/layout';
import { panelAt } from '../../packages/templates/masterwork-blueprint/src/panel';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/masterwork-blueprint/manifest.json', import.meta.url), 'utf8')));
const defaults = sanitizeParams(manifest.params!, {});

it('T-TPL-C131-1 关键材料只替换一个格子，标记与材料共用位置', () => {
  for (const vertical of [true, false]) {
    for (const key of [1, 9]) {
      const cells = Array.from({ length: 9 }, (_, i) => ingredient(i, key, vertical));
      expect(cells.filter((c) => c.key)).toEqual([cells[key - 1]]);
      expect(cells[key - 1]!.param).toBe('keyItem');
      expect(cells[4]!.param).toBe('cell5');
      expect(cells[8]!.x - cells[0]!.x).toBe(110);
      expect(cells[8]!.y - cells[0]!.y).toBe(110);
    }
  }
});

it('T-TPL-C131-2 四角先闪，成品按中心帧换，环和扫光另有起止', () => {
  expect(cornerFlash(46)).toBe(0);
  expect(cornerFlash(50)).toBe(1);
  expect(cornerFlash(98 - .03125)).toBeGreaterThan(0);
  expect(cornerFlash(98)).toBe(0);
  expect(cornerFlash(98 + .03125)).toBe(0);
  expect(resultAt(82.1, 81).revealed).toBe(false);
  expect(resultAt(81.9, 82).revealed).toBe(true);
  expect(resultAt(81, 81).rings).toBe(false);
  expect(resultAt(82, 82).rings).toBe(true);
  expect(resultAt(119, 119)).toMatchObject({ rings: false, shine: 1 });
});

it('T-TPL-C131-3 关键格 5 和 9、双语预设、265 帧时长', () => {
  for (const locale of ['zh-CN', 'en']) {
    const presets = manifest.presets!.map((p) => applyPreset(manifest.params!, p, { locale }));
    expect(presets).toMatchObject([{ keyCell: 5, showKeyLine: false }, { keyCell: 9, showKeyLine: true }]);
    for (const p of presets) expect(sanitizeParams(manifest.params!, p, { locale })).toEqual(p);
  }
  expect(Math.round((Number(defaults.inDuration) + Number(defaults.hold) + Number(defaults.outDuration)) * 60) + 1).toBe(265);
});

it('T-TPL-C131-4 成品放大旋转再收回，跳时重取不改变扫光和姿态', () => {
  const p = resultAt(124, 124);
  expect(p.scale).toBeGreaterThan(2);
  expect(p.angle).toBeGreaterThan(0.4);
  expect(resultAt(200, 200)).toMatchObject({ angle: 0, scale: 1, shine: 0 });
  expect(panelAt(244).scale).toBeGreaterThan(0);
  expect(panelAt(245).scale).toBe(0);
  expect(resultAt(124, 124)).toEqual(p);
});

it('T-TPL-C131-5 白环出现时四角已退暗，扫光末段继续移向下沿', () => {
  expect(cornerFlash(82)).toBeCloseTo(.127);
  expect(cornerFlash(84)).toBeCloseTo(.106);
  expect(cornerFlash(92)).toBeLessThan(.03);
  expect(resultAt(136, 136).sweep).toBeLessThan(resultAt(132, 132).sweep);
  expect(ingredient(2, 5, false)).toMatchObject({ x: -35, y: -38 });
});

it('T-TPL-C131-6 展示时成品抬起，白环独立上移，微光收窄后成品回到槽心', () => {
  const at = (f: number) => resultAt(f, Math.round(f));
  expect(at(82)).toMatchObject({ lift: 0, shift: 0, rings: true });
  expect(at(114).ringLift).toBeGreaterThan(at(114).lift);
  expect(at(124)).toMatchObject({ lift: 4, shift: 4, rings: false });
  expect(at(136).spread).toBeLessThan(at(134).spread);
  expect(at(134).spread).toBeLessThan(at(132).spread);
  expect(at(136).shine).toBeGreaterThan(0);
  expect(at(143).shine).toBe(0);
  expect(at(200)).toMatchObject({ lift: 0, shift: 0 });
  const times = [82, 114.21875, 115, 124, 136, 143, 200];
  expect(times.map(at)).toEqual([...times].reverse().map(at).reverse());
});

it('T-TPL-C131-7 红心只替换默认红染料，关闭、指定关键格或换物品均优先尊重用户选择', () => {
  const enabled = defaults.heartIcons === true;
  const selected = (key: number) => Array.from({ length: 9 }, (_, i) => {
    const slot = ingredient(i, key, false);
    return usesHeart(i, slot.key, defaults[slot.param], enabled) ? i + 1 : 0;
  }).filter(Boolean);
  expect(selected(5)).toEqual([2, 6]);
  expect(selected(2)).toEqual([6]);
  expect(selected(6)).toEqual([2]);
  expect(usesHeart(1, true, 'minecraft:red_dye', true)).toBe(false);
  expect(usesHeart(5, false, 'minecraft:red_dye', false)).toBe(false);
  expect(usesHeart(1, false, 'minecraft:emerald', true)).toBe(false);
});

it('T-TPL-C131-8 扩张中段收紧，保留首圈触发，扫光尾段逐帧收窄', () => {
  expect([82, 94, 107, 114, 116, 119].map(ringInset)).toEqual([0, 0, 4.2, 1.4, 0, 0]);
  expect(ringInset(105.5)).toBeCloseTo(3.8, 9);
  expect(resultAt(114, 114).sweep).toBeCloseTo(-0.363, 9);
  const tail = [134, 135, 136].map(f => resultAt(f, f));
  expect(tail.map(p => p.spread)).toEqual([0.027, 0.019, 0.014]);
  expect(tail[0]!.shine).toBeGreaterThan(tail[1]!.shine);
  expect(tail[1]!.shine).toBeGreaterThan(tail[2]!.shine);
});

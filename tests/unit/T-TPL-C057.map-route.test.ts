// 057 地图路线 allay.builtin.map-route 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/map-route.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';
import { along, arrivePulse, cumulative, DEFAULT_ROUTE, dashes, dashesShown, markerHeading, parseRoute, walked, WALK } from '../../packages/templates/map-route/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/map-route/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C057 地图路线', () => {
  it('T-TPL-C057-1 manifest 合法，默认参数清洗后不变；叠加层、分组 items；默认路线就是 DEFAULT_ROUTE', () => {
    expect(manifest.id).toBe('allay.builtin.map-route');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('items');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(parseRoute(d.points as string)).toEqual(DEFAULT_ROUTE);
  });

  it('T-TPL-C057-2 每个自带预设都能载入，时长在 0.1–30 秒之间', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(2);
    for (const preset of manifest.presets ?? []) {
      for (const locale of ['zh-CN', 'en']) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) expect(sameValue(applied[k], v), `${preset.key}.${k} ${locale}`).toBe(true);
        const total = (applied.inDuration as number) + (applied.hold as number) + (applied.outDuration as number);
        expect(total).toBeLessThanOrEqual(30);
        expect(parseRoute(applied.points as string).length).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('T-TPL-C057-3 路线解析：各种分隔符、钳到 0–128、重复点去掉；不够两个点时退回默认', () => {
    expect(parseRoute('1,2\n3 4\n5;6\n7，8')).toEqual([
      { x: 1, y: 2 },
      { x: 3, y: 4 },
      { x: 5, y: 6 },
      { x: 7, y: 8 },
    ]);
    expect(parseRoute('-5, 200\n10, 10')).toEqual([
      { x: 0, y: 128 },
      { x: 10, y: 10 },
    ]);
    expect(parseRoute('10,10\n10,10')).toEqual(DEFAULT_ROUTE);
    expect(parseRoute('abc')).toEqual(DEFAULT_ROUTE);
  });

  it('T-TPL-C057-4 沿路线：起点、终点、朝向（从正上方顺时针，对齐 22.5°）', () => {
    const r = [
      { x: 0, y: 100 },
      { x: 0, y: 0 },
      { x: 50, y: 0 },
    ];
    const cum = cumulative(r);
    expect(cum).toEqual([0, 100, 150]);
    expect(along(r, cum, 0)).toMatchObject({ x: 0, y: 100, heading: 0 });
    expect(along(r, cum, 120)).toMatchObject({ x: 20, y: 0, heading: 90 });
    expect(along(r, cum, 999)).toMatchObject({ x: 50, y: 0 });
    expect(markerHeading(30)).toBe(22.5);
  });

  it('T-TPL-C057-5 虚线：每划 4 空 3，跨拐点截断；走过才画；走路占停留的中间一段', () => {
    const r = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ];
    const list = dashes(r);
    expect(list.map((d) => [d.start, d.length])).toEqual([
      [0, 4],
      [7, 3],
      [10, 1],
      [14, 4],
    ]);
    expect(dashesShown(list, 0)).toBe(1);
    expect(dashesShown(list, 9.9)).toBe(2);
    expect(dashesShown(list, 100)).toBe(4);
    expect(walked(0, 50)).toBe(0);
    expect(walked(WALK.start, 50)).toBe(0);
    expect(walked(WALK.end, 50)).toBe(50);
    expect(walked(1, 50)).toBe(50);
    expect(arrivePulse(-1)).toBe(1);
    expect(arrivePulse(0.1)).toBeGreaterThan(1);
    expect(arrivePulse(0.3)).toBe(1);
  });
});

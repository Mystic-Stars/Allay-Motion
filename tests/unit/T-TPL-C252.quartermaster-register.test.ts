// T-TPL-C252 十五席分配簿专测。完整的共享格子验收在 C251/C252 联合测试中，这里保留本卡的独立入口。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { DEF } from '../../packages/templates/quartermaster-register/src/layout';

describe('T-TPL-C252 十五席分配簿', () => {
  it('manifest、默认值和十五个格子可装载', () => {
    const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/quartermaster-register/manifest.json'), 'utf8')));
    if (!parsed.ok) throw new Error(JSON.stringify(parsed));
    const defs = parsed.manifest.params ?? [];
    expect(parsed.manifest.id).toBe('allay.builtin.quartermaster-register');
    for (const locale of ['zh-CN', 'en'] as const) {
      const params = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, params)).toEqual(params);
    }
    expect(defs.filter((param) => /^item\d+$/.test(param.key))).toHaveLength(15);
    for (const locale of ['zh-CN', 'en'] as const) {
      const params = defaultParams(defs, { locale });
      DEF.defaults.forEach((id, i) => {
        expect(params[`item${i + 1}`]).toBe(id);
        expect(params[`tag${i + 1}`]).toBe(`${locale === 'en' ? 'Nametag' : '名牌'} ${i + 1}`);
      });
      const changed = { ...params, item15: params.item1!, tag15: '15' };
      expect(sanitizeParams(defs, changed)).toEqual(changed);
      expect([params.inDuration, params.hold, params.outDuration]).toEqual(DEF.durations);
    }
    expect(DEF.grid.cols * DEF.grid.rows).toBe(15);
  });
});

it('T-TPL-C252-2 327 帧按序采样，第 1 帧可见，后段向中央收圈', async () => {
  const { boardAt, contentAt, letterAt } = await import('../../packages/templates/quartermaster-register/src/motion');
  const { overlayWindows } = await import('../../packages/templates/_lib/src/timing');
  const win = overlayWindows(60, ...DEF.durations);
  const at = (i: number) => boardAt(i / 60, win, 60);
  expect(Math.round(win.duration * 60) + 1).toBe(327);
  for (let i = 0; i < 327; i++) expect(at(i).f).toBeCloseTo(i, 7);
  expect([0, 1, 325, 326].map(i => at(i).visible)).toEqual([false, true, true, false]);
  expect(at(314).radius / 3).toBeCloseTo(286.2);
  expect(at(314).y / 3).toBeCloseTo(195, 0);
  expect(at(325).radius / 3).toBeCloseTo(31.1);
  expect([7, 8].map(i => letterAt(i, 0).visible)).toEqual([false, true]);
  expect(contentAt(19, 4)).toBe(0);
  expect(contentAt(20, 4)).toBeGreaterThan(0);
  expect(at(100).zoom).toBeCloseTo(1);
  expect(at(300).zoom).toBeCloseTo(1.062);
});

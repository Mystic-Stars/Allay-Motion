// 064 喷溅药水 allay.builtin.splash-potion 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/splash-potion.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数（抛出的路线、药水粒子、边缘染色、云）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams, type ParamDef } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import {
  cloudRadius,
  GROUND_SQUASH,
  POTION_COLORS,
  swirlLife,
  swirlOffset,
  swirlVelocity,
  THROW_FROM,
  throwPath,
  tintEnvelope,
  VIEWER_START_SCALE,
} from '../../packages/templates/splash-potion/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/splash-potion/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const def = (key: string): ParamDef => defs.find((p) => p.key === key)!;
const range = (key: string): [number, number] => {
  const p = def(key);
  if (p.type !== 'duration' && p.type !== 'integer' && p.type !== 'number') throw new Error(key);
  return [p.min, p.max];
};

describe('T-TPL-C064 喷溅药水', () => {
  it('T-TPL-C064-1 manifest 合法，默认参数清洗后不变；叠加层、分组 particles、三段时间线、总时长在 0.1–30 秒；默认音效是抛出和碎瓶；颜色给 dye 色板', () => {
    expect(manifest.id).toBe('allay.builtin.splash-potion');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('particles');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    const [i, h, o] = [range('inDuration'), range('hold'), range('outDuration')];
    expect(i[0] + h[0] + o[0]).toBeGreaterThanOrEqual(0.1);
    expect(i[1] + h[1] + o[1]).toBeLessThanOrEqual(30);
    expect(d.throwSound).toBe('minecraft:entity.splash_potion.throw');
    expect(d.breakSound).toBe('minecraft:entity.splash_potion.break');
    expect(d.color).toBe(POTION_COLORS.healing);
    const c = def('color');
    expect(c.type === 'color' ? c.palette : null).toBe('dye');
    const from = def('from');
    expect(from.type === 'enum' ? from.options.map((x) => x.value) : []).toEqual([...THROW_FROM]);
    expect(def('cloudParticles').visibleWhen).toEqual({ key: 'lingering', equals: true });
  });

  it('T-TPL-C064-2 每个自带预设都能载入：值经过清洗后不变；有一个滞留药水；预设的颜色都是原版药水的颜色', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(2);
    for (const preset of manifest.presets ?? []) {
      for (const locale of ['zh-CN', 'en']) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) expect(sameValue(applied[k], v), `${preset.key}.${k} ${locale}`).toBe(true);
      }
      expect(Object.values(POTION_COLORS)).toContain(preset.params.color);
    }
    expect((manifest.presets ?? []).some((p) => p.params.lingering === true)).toBe(true);
  });

  it('T-TPL-C064-3 抛出的路线：起点整个瓶子在画面外，终点正好在落点、大小是 1；从镜头前抛出时一路变小', () => {
    const W = 1920;
    const H = 1080;
    const size = 130;
    for (const [w, h] of [[W, H], [1080, 1920], [1080, 1080]] as const) {
      const viewer = { from: 'viewer' as const, tx: 0, ty: -0.1 * h, width: w, height: h, size };
      const [x0, y0, s0] = throwPath(0, viewer);
      expect(s0).toBeCloseTo(VIEWER_START_SCALE, 9);
      expect(y0 + (size * s0) / 2).toBeLessThan(-h / 2);
      expect(Math.abs(x0)).toBeLessThan(w / 2);
      expect(throwPath(1, viewer)).toEqual([0, -0.1 * h, 1]);
      let last = Infinity;
      for (let p = 0; p <= 1.0001; p += 0.05) {
        const s = throwPath(p, viewer)[2];
        expect(s).toBeLessThanOrEqual(last + 1e-12);
        last = s;
      }
      // 弧：中途比直线高
      expect(throwPath(0.5, viewer)[1]).toBeGreaterThan((y0 - 0.1 * h) / 2);
      for (const from of ['left', 'right'] as const) {
        const side = { ...viewer, from };
        const [sx, , ss] = throwPath(0, side);
        expect(ss).toBe(1);
        expect(Math.abs(sx) - size / 2).toBeGreaterThan(w / 2);
        expect(Math.sign(sx)).toBe(from === 'left' ? -1 : 1);
        expect(throwPath(1, side)).toEqual([0, -0.1 * h, 1]);
      }
    }
    // 写进给的数组
    const out: [number, number, number] = [9, 9, 9];
    expect(throwPath(1, { from: 'left', tx: 3, ty: 4, width: W, height: H, size }, out)).toBe(out);
    expect(out).toEqual([3, 4, 1]);
  });

  it('T-TPL-C064-4 药水粒子：停在落点外 u × R 处（竖直方向压扁成地面）、匀速上升；寿命 8 / (r × 0.8 + 0.2) 刻、最多 2 秒', () => {
    const R = 300;
    const [vx, vy] = swirlVelocity(0, 0.5, R);
    expect(swirlOffset(100, vx, vy, 0)[0]).toBeCloseTo(150, 6);
    const [ux, uy] = swirlVelocity(Math.PI / 2, 1, R);
    expect(ux).toBeCloseTo(0, 9);
    expect(swirlOffset(100, ux, uy, 0)[1]).toBeCloseTo(R * GROUND_SQUASH, 6);
    expect(swirlOffset(2, 0, 0, 10)).toEqual([0, 20]);
    expect(swirlOffset(0, vx, vy, 10)).toEqual([0, 0]);
    expect(swirlLife(1)).toBeCloseTo(0.4, 9);
    expect(swirlLife(0)).toBe(2);
    for (let r = 0; r < 1; r += 0.05) expect(swirlLife(r)).toBeLessThanOrEqual(2);
  });

  it('T-TPL-C064-5 边缘染色：碎瓶前和最后一帧都是 0；碎瓶后 0.12 秒升到 1，碎裂一段末尾降到 0.5，褪去一段降到 0', () => {
    const w = overlayWindows(60, 0.6, 0.8, 1);
    const b = w.in.end;
    expect(tintEnvelope(0, b, w.out.start, w.out.end)).toBe(0);
    expect(tintEnvelope(b, b, w.out.start, w.out.end)).toBe(0);
    expect(tintEnvelope(b + 0.12, b, w.out.start, w.out.end)).toBeCloseTo(1 - (0.5 * 0.12) / (w.out.start - b), 9);
    expect(tintEnvelope(w.out.start, b, w.out.start, w.out.end)).toBeCloseTo(0.5, 9);
    expect(tintEnvelope(w.out.end, b, w.out.start, w.out.end)).toBe(0);
    expect(tintEnvelope(w.duration, b, w.out.start, w.out.end)).toBe(0);
    for (let t = 0; t <= w.duration; t += 0.01) {
      const v = tintEnvelope(t, b, w.out.start, w.out.end);
      expect(v >= 0 && v <= 1).toBe(true);
    }
  });

  it('T-TPL-C064-6 滞留药水的云：一开始半径是 1，到最后缩到 0.65', () => {
    expect(cloudRadius(0)).toBe(1);
    expect(cloudRadius(1)).toBeCloseTo(0.65, 9);
    expect(cloudRadius(2)).toBeCloseTo(0.65, 9);
    expect(cloudRadius(0.5)).toBeLessThan(1);
  });
});

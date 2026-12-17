// 032 正中靶心 allay.builtin.target-hit 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/target-hit.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数（命中位置、信号强度、轨迹、颤动、时刻）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';
import {
  ARROW_TAIL,
  ARROW_TIP,
  ARROW_UNIT,
  faceFrame,
  flightHeading,
  flightPos,
  FROMS,
  headingAngles,
  hitOffset,
  hitPulse,
  hitTimes,
  incoming,
  ringBand,
  shakeAngle,
  signalRate,
  signalStrength,
} from '../../packages/templates/target-hit/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/target-hit/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const enumValues = (key: string) => {
  const d = defs.find((p) => p.key === key);
  return d?.type === 'enum' ? d.options.map((o) => o.value) : [];
};
const dot = (a: readonly number[], b: readonly number[]) => a.reduce((s, x, i) => s + x * (b[i] ?? 0), 0);

describe('T-TPL-C032 正中靶心', () => {
  it('T-TPL-C032-1 manifest 合法，默认参数清洗后不变；叠加层、分组 items、四段时间线；默认音效是箭命中和音符盒（block.target.hit 不存在）', () => {
    expect(manifest.id).toBe('allay.builtin.target-hit');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('items');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'shots', 'hold', 'outDuration']);
    expect(d.hitSound).toBe('minecraft:entity.arrow.hit');
    expect(d.signalSound).toBe('minecraft:block.note_block.pling');
    expect(enumValues('from')).toEqual([...FROMS]);
  });

  it('T-TPL-C032-2 每个自带预设都能载入，时长在 0.1–30 秒之间；有连中三箭和从左边射来', () => {
    const presets = manifest.presets ?? [];
    expect(presets.some((p) => p.params.arrows === 3)).toBe(true);
    expect(presets.some((p) => p.params.from === 'left')).toBe(true);
    for (const preset of presets) {
      for (const locale of ['zh-CN', 'en'] as const) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) expect(sameValue(applied[k], v), `${preset.key}.${k} ${locale}`).toBe(true);
        const total = ['inDuration', 'shots', 'hold', 'outDuration'].reduce((s, key) => s + (applied[key] as number), 0);
        expect(total).toBeGreaterThanOrEqual(0.1);
        expect(total).toBeLessThanOrEqual(30);
      }
    }
  });

  it('T-TPL-C032-3 环：1 环在正中，越大越靠外，都在面内；信号强度 1–15，正中最强', () => {
    expect(ringBand(1)[0]).toBe(0);
    for (let r = 1; r <= 5; r++) {
      for (const a of [0, 0.7, 2, 3.9, 5.5]) {
        const [x, y] = hitOffset(r, a, 1);
        const d = Math.max(Math.abs(x), Math.abs(y));
        expect(d).toBeLessThan(0.5);
        expect(d * 16).toBeGreaterThanOrEqual(ringBand(r)[0] - 1e-9);
      }
    }
    expect(signalStrength(0, 0)).toBe(15);
    expect(signalStrength(0.49, 0)).toBe(1);
    expect(signalStrength(...hitOffset(1, 1, 1))).toBeGreaterThan(signalStrength(...hitOffset(5, 1, 1)));
    expect(signalRate(15)).toBe(1);
    expect(signalRate(1)).toBeCloseTo(2 ** (-14 / 15), 9);
  });

  it('T-TPL-C032-4 颤动：命中后 7 刻里 −sin(3s)·s，之后不动', () => {
    expect(shakeAngle(0)).toBe(0);
    expect(shakeAngle(0.05)).toBeCloseTo(-Math.sin(18) * 6, 9);
    expect(shakeAngle(7 / 20)).toBe(0);
    expect(shakeAngle(1)).toBe(0);
  });

  it('T-TPL-C032-5 几何：标靶的正面朝向射手；轨迹在命中时和射入方向相切；朝向换成角度后还原', () => {
    for (const from of FROMS) {
      const { dir, yaw } = incoming(from);
      expect(Math.hypot(...dir)).toBeCloseTo(1, 9);
      const f = faceFrame(yaw, 0.32);
      expect(dot(f.n, dir)).toBeGreaterThan(0.2);
      expect(dot(f.n, f.u)).toBeCloseTo(0, 9);
      expect(dot(f.n, f.v)).toBeCloseTo(0, 9);
      const hit = [0.1, 0.2, 0.5];
      expect(flightPos(1, hit, dir, 8, 0.6)).toEqual(hit);
      const h = flightHeading(1, dir, 8, 0.6);
      for (let a = 0; a < 3; a++) expect(h[a]).toBeCloseTo(-dir[a]!, 9);
      // 起点在远处、比直线高
      const p0 = flightPos(0, hit, dir, 8, 0.6);
      expect(p0[1]).toBeCloseTo(hit[1]! + dir[1] * 8 + 0.6, 9);
      const [ry, rz] = headingAngles(h);
      const back = [Math.cos(ry) * Math.cos(rz), Math.sin(rz), -Math.sin(ry) * Math.cos(rz)];
      for (let a = 0; a < 3; a++) expect(back[a]).toBeCloseTo(h[a]!, 9);
    }
    // 箭长 16 个模型单位 = 0.9 格，插进去 4 个单位
    expect((ARROW_TIP - ARROW_TAIL) * ARROW_UNIT).toBeCloseTo(0.9, 9);
    expect(ARROW_TIP * ARROW_UNIT).toBeCloseTo(0.225, 9);
  });

  it('T-TPL-C032-6 时刻：第一支在飞行后命中，最后一支在射击阶段结束时；命中时闪一下，0.25 秒后消失', () => {
    expect(hitTimes(0.35, 0.9, 1)).toEqual([0.35 + 0.28]);
    const t3 = hitTimes(0.35, 1.6, 3);
    expect(t3[0]).toBeCloseTo(0.63, 9);
    expect(t3[2]).toBeCloseTo(0.35 + 1.6, 9);
    expect(hitPulse(1, [1]).flash).toBeCloseTo(0.55, 9);
    expect(hitPulse(1.3, [1]).flash).toBe(0);
    expect(hitPulse(0.9, [1]).flash).toBe(0);
  });
});

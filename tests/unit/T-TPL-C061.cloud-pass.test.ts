// 061 穿云 allay.builtin.cloud-pass 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/cloud-pass.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数（镜头的路线、白掉的程度）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams, type ParamDef } from '../../packages/template-sdk/src/index';
import { rand2 } from '../../packages/templates/_lib/src/shader-hash';
import { approach, CLOUD_HEIGHT, CORE_SPAN, coreCells, DIRECTIONS, FOG_END, FOV, leave, mistLattice, PITCH, startDistance, verticalFov, whiteout } from '../../packages/templates/cloud-pass/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/cloud-pass/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const def = (key: string): ParamDef => defs.find((p) => p.key === key)!;
const range = (key: string): [number, number] => {
  const p = def(key);
  if (p.type !== 'duration') throw new Error(key);
  return [p.min, p.max];
};

describe('T-TPL-C061 穿云', () => {
  it('T-TPL-C061-1 manifest 合法，默认参数清洗后不变；转场、分组 particles、三段时间线；方向只有往上、往下', () => {
    expect(manifest.id).toBe('allay.builtin.cloud-pass');
    expect(manifest.category).toBe('transition');
    expect(manifest.tags?.[0]).toBe('particles');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    const [i, h, o] = [range('inDuration'), range('hold'), range('outDuration')];
    expect(i[0] + h[0] + o[0]).toBeGreaterThanOrEqual(0.1);
    expect(i[1] + h[1] + o[1]).toBeLessThanOrEqual(30);
    const dir = def('direction');
    expect(dir.type === 'enum' ? dir.options.map((x) => x.value) : []).toEqual([...DIRECTIONS]);
    for (const p of defs) if (p.type === 'sound' && p.default !== null) expect(p.default).toMatch(/^minecraft:[a-z0-9_.]+$/);
  });

  it('T-TPL-C061-2 每个自带预设都能载入：值经过清洗后不变', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(2);
    for (const preset of manifest.presets ?? []) {
      for (const locale of ['zh-CN', 'en']) {
        // 和应用里套用预设走同一条路（applyPreset：按界面语言取出双语的文字，再清洗）
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) expect(sameValue(applied[k], v), `${preset.key}.${k} ${locale}`).toBe(true);
      }
    }
  });

  it('T-TPL-C061-3 起止的距离：三种画幅下最陡的视线碰到云层也比雾的终点远（首末帧看不到云）；竖屏的水平视角是 FOV', () => {
    for (const aspect of [16 / 9, 1, 9 / 16]) {
      const vfov = verticalFov(aspect);
      const steepest = (Math.min(89, PITCH + vfov / 2) * Math.PI) / 180;
      const d = startDistance(vfov);
      // 从云层中间往下 d 格；视线到云层底的距离 = (d − 半厚) / sin(仰角)
      expect((d - CLOUD_HEIGHT / 2) / Math.sin(steepest), `${aspect}`).toBeGreaterThan(FOG_END);
    }
    expect(verticalFov(16 / 9)).toBe(FOV);
    expect(verticalFov(1)).toBe(FOV);
    const v = verticalFov(9 / 16);
    // 竖屏：水平视角 = 2 atan(tan(竖直 / 2) × 宽 / 高) = FOV
    expect((2 * Math.atan(Math.tan((v * Math.PI) / 360) * (9 / 16)) * 180) / Math.PI).toBeCloseTo(FOV, 9);
  });

  it('T-TPL-C061-4 镜头的路线：进入从 −D 到云层中间、越近越慢，退出从中间到 +D；白掉在正中为 1、离开云层以后为 0', () => {
    const D = 200;
    const m = CLOUD_HEIGHT / 2;
    expect(approach(0, D, m)).toBe(m - D);
    expect(approach(1, D, m)).toBe(m);
    expect(leave(0, D, m)).toBe(m);
    expect(leave(1, D, m)).toBe(m + D);
    // 越近越慢：后一半走的路比前一半短得多
    expect(approach(1, D, m) - approach(0.5, D, m)).toBeLessThan((approach(0.5, D, m) - approach(0, D, m)) / 4);
    expect(whiteout(0, m)).toBe(1);
    expect(whiteout(m + 1.5, m)).toBe(0);
    expect(whiteout(-(m + 2), m)).toBe(0);
    expect(whiteout(1, m)).toBeGreaterThan(0);
    expect(whiteout(1, m)).toBeLessThan(1);
  });

  it('T-TPL-C061-5 镜头穿过的那一团云：中心那格一定是云，离中心超过 4.42 的没有，大约 π × 3.4² 格；同一个种子结果相同。明暗噪声的格点盖住整段时长', () => {
    for (const [cx, cy, seed] of [[0.04, 0.98, 1], [3.5, -7.25, 42], [-0.5, 12, 7]] as const) {
      const f = coreCells(cx, cy, seed);
      expect(f.data).toHaveLength(CORE_SPAN * CORE_SPAN);
      let n = 0;
      for (let j = 0; j < CORE_SPAN; j++) {
        for (let i = 0; i < CORE_SPAN; i++) {
          const v = f.data[j * CORE_SPAN + i]!;
          const r = Math.hypot(f.x0 + i + 0.5 - cx, f.y0 + j + 0.5 - cy);
          if (r > 3.4 * 1.3) expect(v, `${cx},${cy} ${i},${j}`).toBe(0);
          n += v;
        }
      }
      // 中心所在的格子离中心不到 0.71，比最小半径 3.4 × 0.7 小
      expect(f.data[(Math.floor(cy) - f.y0) * CORE_SPAN + (Math.floor(cx) - f.x0)]).toBe(1);
      expect(n).toBeGreaterThan(Math.PI * 2.38 * 2.38 * 0.6);
      expect(n).toBeLessThan(Math.PI * 4.42 * 4.42);
      expect(coreCells(cx, cy, seed).data).toEqual(f.data);
    }
    // 窗口之外不会有格子在那一团里：中心在格子里的任何位置，窗口左右紧挨着的那一格都离中心超过最大半径 4.42
    for (const cx of [0, 0.001, 0.5, 0.999]) {
      const f = coreCells(cx, 0, 1);
      expect(cx - (f.x0 - 1 + 0.5)).toBeGreaterThan(3.4 * 1.3);
      expect(f.x0 + CORE_SPAN + 0.5 - cx).toBeGreaterThan(3.4 * 1.3);
    }
    for (const duration of [0.4, 1.85, 11]) {
      const m = mistLattice(duration, 3);
      expect(m.x0).toBeLessThanOrEqual(0);
      expect(m.x0 + m.cols - 1).toBeGreaterThanOrEqual(3);
      expect(m.y0).toBeLessThanOrEqual(Math.floor(-0.8 * duration));
      expect(m.y0 + m.rows - 1).toBeGreaterThanOrEqual(2);
      expect(m.data[0]).toBe(rand2(m.x0, m.y0, (3 ^ 0x3d) >>> 0));
    }
  });
});

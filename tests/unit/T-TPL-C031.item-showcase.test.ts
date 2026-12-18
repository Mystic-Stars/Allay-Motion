// 031 获得物品 allay.builtin.item-showcase 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/item-showcase.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数（稀有度颜色、版式、动作曲线、光效坐标）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';
import { overlayWindows, progress } from '../../packages/templates/_lib/src/timing';
import {
  bob,
  enterPose,
  exitPose,
  fitShrink,
  glintUv,
  maskTextureIds,
  namePop,
  RARITIES,
  RARITY_COLORS,
  rarityOf,
  rayEnvelope,
  showcaseBox,
} from '../../packages/templates/item-showcase/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/item-showcase/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const enumValues = (key: string) => {
  const d = defs.find((p) => p.key === key);
  return d?.type === 'enum' ? d.options.map((o) => o.value) : [];
};

describe('T-TPL-C031 获得物品', () => {
  it('T-TPL-C031-1 manifest 合法，默认参数清洗后不变；叠加层、分组 items、三段时间线；音效是升级；稀有度选项与代码一致', () => {
    expect(manifest.id).toBe('allay.builtin.item-showcase');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('items');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(d.sound).toBe('minecraft:entity.player.levelup');
    expect(enumValues('rarity')).toEqual([...RARITIES]);
    expect((d.font as { family: string; shadow: boolean }).family).toBe('embedded:default');
    expect((d.font as { shadow: boolean }).shadow).toBe(true);
  });

  it('T-TPL-C031-2 每个自带预设都能载入，时长在 0.1–30 秒之间；有史诗附魔、不带放射光、强制 Unicode 字体', () => {
    const presets = manifest.presets ?? [];
    expect(presets.some((p) => p.params.rarity === 'epic' && p.params.glint === true)).toBe(true);
    expect(presets.some((p) => p.params.rays === false)).toBe(true);
    expect(presets.some((p) => (p.params.font as { family?: string } | undefined)?.family === 'embedded:uniform')).toBe(true);
    for (const preset of presets) {
      for (const locale of ['zh-CN', 'en'] as const) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) {
          expect(sameValue(applied[k], v), `${preset.key}.${k} ${locale}`).toBe(true);
          if (locale === 'en' && typeof v === 'string') expect(v, `${preset.key}.${k}`).not.toMatch(/[㐀-鿿]/);
        }
        const total = (applied.inDuration as number) + (applied.hold as number) + (applied.outDuration as number);
        expect(total).toBeGreaterThanOrEqual(0.1);
        expect(total).toBeLessThanOrEqual(30);
      }
    }
  });

  it('T-TPL-C031-3 稀有度颜色：白、§e 黄、§b 青、§d 品红', () => {
    expect(RARITY_COLORS).toEqual({ common: '#FFFFFF', uncommon: '#FFFF55', rare: '#55FFFF', epic: '#FF55FF' });
    expect(rarityOf('bogus')).toBe('uncommon');
  });

  it('T-TPL-C031-4 版式：放射光在物品四周、名称在物品下面；三种画幅都放得下', () => {
    const S = 0.32 * 1080;
    const b = showcaseBox(S, 300, 90, true);
    expect(b.nameTop).toBeGreaterThan(b.itemY + S / 2);
    expect(b.height).toBeCloseTo(b.nameTop + 90, 9);
    expect(b.width).toBeCloseTo(2 * 0.95 * S, 9);
    expect(showcaseBox(S, 2000, 90, true).width).toBe(2000);
    expect(showcaseBox(S, 100, 90, false).height).toBeLessThan(b.height);
    for (const [w, h] of [[1920, 1080], [1080, 1920], [1080, 1080]] as const) {
      const big = showcaseBox(S * 2, 1500, 180, true);
      const k = fitShrink(w, h, big, 40);
      expect(big.width * k).toBeLessThanOrEqual(w - 80 + 1e-9);
      expect(big.height * k).toBeLessThanOrEqual(h - 80 + 1e-9);
    }
    expect(fitShrink(1920, 1080, b, 40)).toBe(1);
  });

  it('T-TPL-C031-5 动作：从下面升上来、回弹放大，停留时上下浮动，退出时缩没；名称在升到位后弹出', () => {
    expect(enterPose(0).scale).toBe(0);
    expect(enterPose(0.75)).toEqual({ dy: 0, scale: 1, extraTurns: 1 });
    expect(enterPose(0.3).dy).toBeLessThan(0);
    expect(Math.max(...[0.4, 0.5, 0.6].map((p) => enterPose(p).scale))).toBeGreaterThan(1);
    expect(exitPose(0).scale).toBe(1);
    expect(exitPose(1).scale).toBe(0);
    expect(bob(0)).toBe(0);
    expect(Math.abs(bob(0.6))).toBeLessThanOrEqual(0.03);
    expect(namePop(0.6, 0).scale).toBe(0);
    expect(namePop(1, 0)).toEqual({ scale: 1, alpha: 1 });
    expect(namePop(1, 0.6).alpha).toBe(0);
    expect(rayEnvelope(0, 0)).toBe(0);
    expect(rayEnvelope(1, 0)).toBe(1);
    expect(rayEnvelope(1, 1)).toBe(0);
  });

  it('T-TPL-C031-6 首末帧：时间窗首尾各让出一帧，进入进度在首帧、退出进度在末帧精确为 0 和 1', () => {
    const win = overlayWindows(60, 0.8, 2.5, 0.5);
    expect(progress(0, win.in)).toBe(0);
    expect(progress(1 / 60, win.in)).toBe(0);
    expect(progress(win.duration, win.out)).toBe(1);
    expect(progress(win.duration - 1 / 60, win.out)).toBe(1);
  });

  it('T-TPL-C031-7 附魔光效：横向 13.75 秒、纵向 3.75 秒滚过一整张；物品贴图的遮罩路径', () => {
    const [u0, v0] = glintUv(0, 0, 0);
    expect(u0).toBe(0);
    expect(v0).toBe(0);
    expect(glintUv(0, 0, 13.75)[0]).toBeCloseTo(-1, 9);
    expect(glintUv(0, 0, 3.75)[1]).toBeCloseTo(1, 9);
    expect(maskTextureIds('minecraft:nether_star')[0]).toBe('minecraft:item/nether_star');
    expect(maskTextureIds('minecraft:enchanted_golden_apple')[0]).toBe('minecraft:item/golden_apple');
    expect(maskTextureIds('minecraft:clock')).toContain('minecraft:item/clock_00');
    expect(maskTextureIds('minecraft:torch')).toContain('minecraft:block/torch');
  });
});

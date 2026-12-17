// 071 名牌 allay.builtin.nameplate 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/nameplate.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AVATAR, FACE, HAT, PAD, PLATE_ALPHA, plateLayout, plateState, skinUv, sub } from '../../packages/templates/nameplate/src/layout';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/nameplate/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C071 名牌', () => {
  it('T-TPL-C071-1 manifest 合法，默认参数清洗后不变，默认皮肤是史蒂夫、字不带阴影', () => {
    expect(manifest.id).toBe('allay.builtin.nameplate');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('text');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(d.skin).toBe('minecraft:entity/player/wide/steve');
    for (const key of ['nameFont', 'roleFont']) expect((d[key] as { shadow: boolean }).shadow).toBe(false);
  });

  it('T-TPL-C071-2 每个自带预设都能载入（含目录 1.9 的“下集预告”“嘉宾介绍”），时长在 0.1–30 秒之间', () => {
    const keys = (manifest.presets ?? []).map((p) => p.key);
    expect(keys).toEqual(expect.arrayContaining(['next-episode', 'guest', 'force-unicode']));
    for (const [preset, locale] of (manifest.presets ?? []).flatMap((p) => (['zh-CN', 'en'] as const).map((l) => [p, l] as const))) {
      const applied = applyPreset(defs, preset, { locale });
      for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) {
        expect(sameValue(applied[k], v), `${preset.key}.${k} (${locale})`).toBe(true);
        if (locale === 'en' && typeof v === 'string') expect(v, `${preset.key}.${k}`).not.toMatch(/[㐀-鿿]/);
      }
      const total = (applied.inDuration as number) + (applied.hold as number) + (applied.outDuration as number);
      expect(total).toBeGreaterThanOrEqual(0.1);
      expect(total).toBeLessThanOrEqual(30);
    }
  });

  it('T-TPL-C071-3 名称标签的底色是 25% 黑；头像取皮肤 (8, 8) 的脸和 (40, 8) 的帽子层', () => {
    expect(PLATE_ALPHA).toBeCloseTo(0.25, 2);
    expect(FACE).toEqual([8, 8, 8, 8]);
    expect(HAT).toEqual([40, 8, 8, 8]);
    expect(skinUv(FACE, 64, 64)).toEqual([0.125, 0.125, 0.25, 0.25]);
    // 旧的 64 × 32 皮肤：v 按高度换算
    expect(skinUv(HAT, 64, 32)).toEqual([0.625, 0.25, 0.75, 0.5]);
    // 高清皮肤按比例
    expect(skinUv(FACE, 128, 128)).toEqual([0.125, 0.125, 0.25, 0.25]);
  });

  it('T-TPL-C071-4 版式：头像 24 × 24 四周空 3，文字在头像右边，宽度跟着文字走', () => {
    const l = plateLayout(80, 60, true);
    expect(l.height).toBe(AVATAR + 2 * PAD);
    expect(l.textX).toBe(PAD + AVATAR + 5);
    expect(l.width).toBe(l.textX + 80 + 6);
    // 名字 16 高、空 3、说明 8 高，整块在名牌里竖直居中
    expect(l.roleTop - l.nameTop).toBe(19);
    expect(l.nameTop).toBeGreaterThanOrEqual(0);
    expect(l.roleTop + 8).toBeLessThanOrEqual(l.height);
    expect(plateLayout(80, 0, false).nameTop).toBe(Math.round((l.height - 16) / 2));
    expect(plateLayout(0, 0, false).width).toBe(l.textX + 16 + 6);
  });

  it('T-TPL-C071-5 分段：进入前、退出后什么都没有，停留时全部到位', () => {
    expect(plateState(0, 0)).toEqual({ bar: 0, plate: 0, avatar: 0, text: 0, textShift: -8 });
    const hold = plateState(1, 0);
    expect(hold).toEqual({ bar: 1, plate: 1, avatar: 1, text: 1, textShift: 0 });
    const gone = plateState(1, 1);
    expect([gone.bar, gone.plate, gone.avatar, gone.text]).toEqual([0, 0, 0, 0]);
    // 顺序：强调条先于名牌，名牌先于文字
    const early = plateState(0.25, 0);
    expect(early.bar).toBeGreaterThan(early.plate);
    expect(early.text).toBe(0);
    expect(sub(0.5, [0.2, 0.8])).toBeCloseTo(0.5);
  });
});

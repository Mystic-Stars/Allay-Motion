// 081 点赞提醒 allay.builtin.like-reminder 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/like-reminder.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { burstParticle, BURST_LIFE, enterExit, filledHalves, filledRows, HEART, heartAtlas, heartSprites, jump, stepAt, stepTimes } from '../../packages/templates/like-reminder/src/layout';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/like-reminder/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C081 点赞提醒', () => {
  it('T-TPL-C081-1 manifest 合法，默认参数清洗后不变；默认文字是“点赞”，没有视频平台的名字', () => {
    expect(manifest.id).toBe('allay.builtin.like-reminder');
    expect(manifest.tags?.[0]).toBe('channel');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(d.label).toBe('点赞');
    expect(defaultParams(defs, { locale: 'en' }).label).toBe('Like');
    expect(d.fillSound).toBe('minecraft:entity.experience_orb.pickup');
    expect(JSON.stringify(manifest)).not.toMatch(/youtube|bilibili|twitch|油管|哔哩|thumb|拇指/i);
  });

  it('T-TPL-C081-2 每个自带预设都能载入，时长在 0.1–30 秒之间', () => {
    expect((manifest.presets ?? []).map((p) => p.key)).toEqual(expect.arrayContaining(['golden-heart', 'hardcore-heal', 'heart-only', 'force-unicode']));
    for (const [preset, locale] of (manifest.presets ?? []).flatMap((p) => (['zh-CN', 'en'] as const).map((l) => [p, l] as const))) {
      const applied = applyPreset(defs, preset, { locale });
      for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) {
        expect(sameValue(applied[k], v), `${preset.key}.${k} (${locale})`).toBe(true);
        if (locale === 'en' && typeof v === 'string') expect(v).not.toMatch(/[㐀-鿿]/);
      }
      const total = (applied.inDuration as number) + (applied.hold as number) + (applied.outDuration as number);
      expect(total).toBeGreaterThanOrEqual(0.1);
      expect(total).toBeLessThanOrEqual(30);
    }
  });

  it('T-TPL-C081-3 贴图：1.20.2 起的精灵名和旧图集 gui/icons 的位置', () => {
    expect(heartSprites('normal')).toEqual({
      full: 'minecraft:gui/sprites/hud/heart/full',
      half: 'minecraft:gui/sprites/hud/heart/half',
      container: 'minecraft:gui/sprites/hud/heart/container',
      blinking: 'minecraft:gui/sprites/hud/heart/container_blinking',
    });
    expect(heartSprites('hardcore').full).toBe('minecraft:gui/sprites/hud/heart/hardcore_full');
    expect(heartSprites('hardcore').container).toBe('minecraft:gui/sprites/hud/heart/container_hardcore');
    expect(heartSprites('frozen').half).toBe('minecraft:gui/sprites/hud/heart/frozen_half');
    expect(heartAtlas('normal')).toMatchObject({ full: [52, 0, 9, 9], half: [61, 0, 9, 9], container: [16, 0, 9, 9] });
    expect(heartAtlas('hardcore').full).toEqual([52, 45, 9, 9]);
    expect(heartAtlas('withered').full[0]).toBe(124);
  });

  it('T-TPL-C081-4 填充：最后一步恰好填满 9 行；半颗、一颗；各步在停留的前 60% 里', () => {
    expect(filledRows(0, 3)).toBe(0);
    expect(filledRows(1, 3)).toBe(3);
    expect(filledRows(3, 3)).toBe(HEART);
    expect(filledRows(9, 9)).toBe(HEART);
    expect(filledRows(1, 1)).toBe(HEART);
    expect([0, 1, 2, 3].map(filledHalves)).toEqual([0, 1, 2, 2]);
    const times = stepTimes(0.5, 2.4, 3);
    expect(times).toHaveLength(3);
    expect(times[0]).toBeGreaterThan(0.5);
    expect(times[2]).toBeLessThan(0.5 + 2.4 * 0.6);
    expect(stepAt(0.4, times)).toBe(0);
    expect(stepAt(times[1]!, times)).toBe(2);
  });

  it('T-TPL-C081-5 跳一下、迸发：前后都不动；小爱心往上飞、寿命外缩没；进出两端什么都没有', () => {
    expect(jump(1, 1)).toEqual([0, 1]);
    expect(jump(1.225, 1)[0]).toBeLessThan(-3.9);
    expect(burstParticle(0, 1, 50)[2]).toBe(0);
    expect(burstParticle(BURST_LIFE, 1, 50)[2]).toBe(0);
    const [, y, s] = burstParticle(0.3, Math.PI / 2, 50);
    expect(y).toBeLessThan(0);
    expect(s).toBe(1);
    expect(enterExit(0, 0)).toMatchObject({ heart: 0, text: 0 });
    expect(enterExit(1, 0)).toEqual({ heart: 1, text: 1, textShift: 0 });
    expect(enterExit(1, 1)).toMatchObject({ heart: 0, text: 0 });
  });
});

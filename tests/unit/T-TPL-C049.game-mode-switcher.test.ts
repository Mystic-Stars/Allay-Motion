// 049 游戏模式切换 allay.builtin.game-mode-switcher 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/game-mode-switcher.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';
import { plainText } from '../../packages/templates/_lib/src/gui-kit';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import {
  ALL_SLOTS_W,
  HINT_Y,
  iconPos,
  ICONS,
  MODES,
  NAME_Y,
  PANEL_H,
  PANEL_W,
  parseLabels,
  pressCount,
  pressTimes,
  selectedAt,
  slotPos,
  TEXT_CX,
} from '../../packages/templates/game-mode-switcher/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/game-mode-switcher/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const durationMax = (key: string) => {
  const d = defs.find((p) => p.key === key);
  return d && d.type === 'duration' ? d.max : Number.NaN;
};

describe('T-TPL-C049 游戏模式切换', () => {
  it('T-TPL-C049-1 manifest 合法，默认参数清洗后不变；模式名和按键提示是游戏里的原文，默认没有声音', () => {
    expect(manifest.id).toBe('allay.builtin.game-mode-switcher');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('ui');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    const en = defaultParams(defs, { locale: 'en' });
    const zh = defaultParams(defs, { locale: 'zh-CN' });
    // gameMode.creative 等；debug.gamemodes.select_next = “%s Next” / “%s 下一个”，%s 是青色的 debug.gamemodes.press_f4 “[ F4 ]”
    expect(parseLabels(en.labels as string, [])).toEqual(['Creative Mode', 'Survival Mode', 'Adventure Mode', 'Spectator Mode']);
    expect(parseLabels(zh.labels as string, [])).toEqual(['创造模式', '生存模式', '冒险模式', '旁观模式']);
    expect(plainText(en.hint as string)).toBe('[ F4 ] Next');
    expect(plainText(zh.hint as string)).toBe('[ F4 ] 下一个');
    expect(en.hint).toMatch(/^§b\[ F4 \]/);
    expect(en.sound).toBeNull();
    // 三段时长的上限加起来不超过 30 秒：任意合法组合的总时长都 ≤ 30
    expect(durationMax('inDuration') + durationMax('hold') + durationMax('outDuration')).toBeLessThanOrEqual(30);
    expect(ICONS).toEqual({ creative: 'minecraft:grass_block', survival: 'minecraft:iron_sword', adventure: 'minecraft:map', spectator: 'minecraft:ender_eye' });
  });

  it('T-TPL-C049-2 每个自带预设都能载入：值经过清洗后不变、英文下不剩中文，总时长在 0.1–30 秒', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(3);
    for (const preset of manifest.presets ?? []) {
      for (const locale of ['zh-CN', 'en'] as const) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) {
          expect(sameValue(applied[k], v), `${preset.key}.${k} (${locale})`).toBe(true);
          if (locale === 'en' && typeof v === 'string') expect(v, `${preset.key}.${k}`).not.toMatch(/[㐀-鿿]/);
        }
        const total = (applied.inDuration as number) + (applied.hold as number) + (applied.outDuration as number);
        expect(total).toBeGreaterThanOrEqual(0.1);
        expect(total).toBeLessThanOrEqual(30);
      }
    }
    expect(manifest.presets?.some((p) => (p.params.nameFont as { family?: string } | undefined)?.family === 'embedded:uniform')).toBe(true);
  });

  it('T-TPL-C049-3 版式：底板 125 × 75 在 (w/2 − 62, h/2 − 58)，格子从 w/2 − 59 起每格 31，图标在格子里 (5, 5)，文字在 h/2 − 51 和 h/2 + 5', () => {
    // 换回游戏坐标核对（界面 480 × 270）
    const W2 = 240;
    const H2 = 135;
    const ox = W2 - 62;
    const oy = H2 - 31 - 27;
    expect([PANEL_W, PANEL_H]).toEqual([125, 75]);
    expect(ALL_SLOTS_W).toBe(119);
    for (let i = 0; i < 4; i++) {
      expect([slotPos(i)[0] + ox, slotPos(i)[1] + oy]).toEqual([W2 - 59 + 31 * i, H2 - 31]);
      expect([iconPos(i)[0] + ox, iconPos(i)[1] + oy]).toEqual([W2 - 54 + 31 * i, H2 - 26]);
    }
    expect(NAME_Y + oy).toBe(H2 - 51);
    expect(HINT_Y + oy).toBe(H2 + 5);
    expect(TEXT_CX + ox).toBe(W2);
    // 四格都在底板里面，按键提示也在
    expect(slotPos(3)[0] + 26).toBeLessThanOrEqual(PANEL_W);
    expect(HINT_Y + 9).toBeLessThanOrEqual(PANEL_H);
  });

  it('T-TPL-C049-4 F4 只往下一格走：按的次数、时刻、每个时刻选中哪格', () => {
    const c = MODES.indexOf('creative');
    const s = MODES.indexOf('survival');
    const sp = MODES.indexOf('spectator');
    expect(pressCount(s, c, 0)).toBe(3);
    expect(pressCount(c, sp, 0)).toBe(3);
    expect(pressCount(c, c, 0)).toBe(0);
    expect(pressCount(c, s, 1)).toBe(5);
    const win = overlayWindows(60, 0.2, 2.5, 0.25);
    const times = pressTimes(3, win.in.end, win.out.start, 0.6, 0.4);
    expect(times[0]).toBeCloseTo(0.8);
    expect(times[2]).toBeCloseTo(1.6);
    expect(selectedAt(0.5, s, times)).toBe(s);
    expect(selectedAt(0.85, s, times)).toBe(MODES.indexOf('adventure'));
    expect(selectedAt(2.5, s, times)).toBe(c);
    // 停留很短时压缩，最后一次不晚于退出
    const short = pressTimes(9, 0.1, 0.6, 0.6, 0.4);
    expect(short[0]).toBeGreaterThanOrEqual(0.1);
    expect(short.at(-1)!).toBeLessThanOrEqual(0.6);
  });

  it('T-TPL-C049-5 模式名不够四行时用默认名补', () => {
    expect(parseLabels('A\n\nC', ['1', '2', '3', '4'])).toEqual(['A', '2', 'C', '4']);
  });
});

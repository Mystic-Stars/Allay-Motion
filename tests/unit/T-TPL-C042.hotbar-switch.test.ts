// 042 快捷栏 allay.builtin.hotbar-switch 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/hotbar-switch.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import {
  barRect,
  groupBox,
  itemPos,
  nameAlpha,
  nameState,
  offhandItemPos,
  offhandRect,
  parseCounts,
  parseSlots,
  pathIndexAt,
  selectionRect,
  slotPath,
  staggered,
  switchTimes,
} from '../../packages/templates/hotbar-switch/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/hotbar-switch/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const durationMax = (key: string) => {
  const d = defs.find((p) => p.key === key);
  return d && d.type === 'duration' ? d.max : Number.NaN;
};

describe('T-TPL-C042 快捷栏', () => {
  it('T-TPL-C042-1 manifest 合法，默认参数清洗后不变；默认物品名是游戏里的原文，换格默认没有声音', () => {
    expect(manifest.id).toBe('allay.builtin.hotbar-switch');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('ui');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
      expect((d.nameFont as { family: string }).family).toBe('embedded:default');
    }
    const en = defaultParams(defs, { locale: 'en' });
    const zh = defaultParams(defs, { locale: 'zh-CN' });
    expect((en.names as string).split('\n').slice(0, 8)).toEqual(['§bDiamond Sword', 'Bow', 'Cobblestone', 'Golden Apple', 'Steak', 'Water Bucket', 'Torch', 'Ender Pearl']);
    expect((zh.names as string).split('\n')[0]).toBe('§b钻石剑');
    expect(en.slot1).toBe('minecraft:diamond_sword');
    // 三段时长的上限加起来不超过 30 秒：任意合法组合的总时长都 ≤ 30
    expect(durationMax('inDuration') + durationMax('hold') + durationMax('outDuration')).toBeLessThanOrEqual(30);
    expect(en.sound).toBeNull();
  });

  it('T-TPL-C042-2 每个自带预设都能载入：值经过清洗后不变、英文下不剩中文，总时长在 0.1–30 秒', () => {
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

  it('T-TPL-C042-3 版式：栏 182 × 22，选中框 24 × 23 每格挪 20，物品在 (w/2 − 88 + 20i, h − 19)，副手栏 29 × 24', () => {
    // 局部原点 = (w/2 − 91, h − 23)；换回游戏坐标核对（界面 480 × 270）
    const W = 480;
    const H = 270;
    const ox = W / 2 - 91;
    const oy = H - 23;
    const g = ([x, y, w, h]: number[]) => [x! + ox, y! + oy, w, h];
    expect(g(barRect())).toEqual([W / 2 - 91, H - 22, 182, 22]);
    expect(g(selectionRect(0))).toEqual([W / 2 - 92, H - 23, 24, 23]);
    expect(g(selectionRect(8))).toEqual([W / 2 - 92 + 160, H - 23, 24, 23]);
    for (let i = 0; i < 9; i++) expect([itemPos(i)[0] + ox, itemPos(i)[1] + oy]).toEqual([W / 2 - 88 + 20 * i, H - 19]);
    expect(g(offhandRect('left'))).toEqual([W / 2 - 120, H - 23, 29, 24]);
    expect(g(offhandRect('right'))).toEqual([W / 2 + 91, H - 23, 29, 24]);
    expect([offhandItemPos('left')[0] + ox, offhandItemPos('left')[1] + oy]).toEqual([W / 2 - 117, H - 19]);
    expect([offhandItemPos('right')[0] + ox, offhandItemPos('right')[1] + oy]).toEqual([W / 2 + 101, H - 19]);
    // 外框：副手两边各让出 29（快捷栏仍在正中）；物品名在 h − 59（创造 h − 45）
    expect(groupBox({ offhand: false, showName: false, nameRow: 'survival', nameWidth: 0 })).toEqual({ x: 0, y: 0, w: 182, h: 23 });
    expect(groupBox({ offhand: true, showName: true, nameRow: 'survival', nameWidth: 60 })).toEqual({ x: -29, y: -36, w: 240, h: 60 });
    expect(groupBox({ offhand: false, showName: true, nameRow: 'creative', nameWidth: 300 }).w).toBeGreaterThanOrEqual(300);
    expect(-36 + oy).toBe(H - 59);
  });

  it('T-TPL-C042-4 物品名 40 刻：前 30 刻不透明，最后 10 刻按 剩余 × 256 / 10 淡出，按整刻跳', () => {
    expect(nameAlpha(0)).toBe(1);
    expect(nameAlpha(30)).toBe(1);
    expect(nameAlpha(31)).toBeCloseTo(230 / 255);
    expect(nameAlpha(31.9)).toBeCloseTo(230 / 255);
    expect(nameAlpha(39)).toBeCloseTo(25 / 255);
    expect(nameAlpha(40)).toBe(0);
  });

  it('T-TPL-C042-5 换格：路径去重，时刻在停留里；换到空格名字立刻消失，同样的物品不重新计时', () => {
    expect(parseSlots('4 3,2 x 10 0')).toEqual([3, 2, 1]);
    expect(parseCounts('3:64 5×16 1:500')).toEqual([99, 1, 64, 1, 16, 1, 1, 1, 1]);
    expect(slotPath(4, [4, 3, 3, 2], 2)).toEqual([4, 3, 2]);
    const win = overlayWindows(60, 0.35, 3, 0.3);
    const times = switchTimes(3, win.in.end, win.out.start, 0.5, 0.15);
    expect(times[0]).toBeCloseTo(0.85);
    expect(times[2]).toBeCloseTo(1.15);
    // 停留很短时压缩，最后一次不晚于退出
    const short = switchTimes(8, 0.1, 0.6, 0.5, 0.3);
    expect(short[0]).toBeGreaterThanOrEqual(0.1);
    expect(short.at(-1)!).toBeLessThanOrEqual(0.6);
    expect(pathIndexAt(0.84, times)).toBe(0);
    expect(pathIndexAt(1.2, times)).toBe(3);

    const keys = ['a', 'b', null, 'a', null, null, null, null, null];
    // 0 → 1 → 2（空）→ 3：到 2 时名字消失，到 3（和开头相同的 a）重新计时（上一个是空的）
    const path = [0, 1, 2, 3];
    const ts = [1, 1.5, 2];
    expect(nameState(0.5, path, ts, keys)).toBeNull();
    expect(nameState(1.2, path, ts, keys)).toEqual({ slot: 1, alpha: 1 });
    expect(nameState(1.7, path, ts, keys)).toBeNull();
    expect(nameState(2.1, path, ts, keys)?.slot).toBe(3);
    expect(nameState(2 + 2.05, path, ts, keys)).toBeNull();
    // 同样的物品：0（a）→ 3（a）不重新计时
    expect(nameState(1.2, [0, 3], [1], keys)).toBeNull();
  });

  it('T-TPL-C042-6 进入时物品从左到右依次弹出，最后一个在进度 1 时到位', () => {
    expect(staggered(0, 0, 9)).toBe(0);
    expect(staggered(1, 8, 9)).toBe(1);
    expect(staggered(0.3, 0, 9)).toBeGreaterThan(staggered(0.3, 5, 9));
  });
});

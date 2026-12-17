// 050 玩家列表 allay.builtin.tab-player-list 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/tab-player-list.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import {
  columnsFor,
  defaultSkinIndex,
  DEFAULT_SKINS,
  displayOrder,
  joinTimes,
  MAX_PLAYERS,
  parsePlayers,
  pingLevel,
  presentAt,
  rowReveal,
  tabLayout,
} from '../../packages/templates/tab-player-list/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/tab-player-list/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const durationMax = (key: string) => {
  const d = defs.find((p) => p.key === key);
  return d && d.type === 'duration' ? d.max : Number.NaN;
};

describe('T-TPL-C050 玩家列表', () => {
  it('T-TPL-C050-1 manifest 合法，默认参数清洗后不变；三段时长的上限加起来不超过 30 秒', () => {
    expect(manifest.id).toBe('allay.builtin.tab-player-list');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('ui');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
      expect((d.nameFont as { family: string }).family).toBe('embedded:default');
    }
    const en = defaultParams(defs, { locale: 'en' });
    expect(parsePlayers(en.players as string)).toHaveLength(8);
    expect(en.skin1).toBe('');
    expect(en.sound).toBeNull();
    expect(durationMax('inDuration') + durationMax('hold') + durationMax('outDuration')).toBeLessThanOrEqual(30);
  });

  it('T-TPL-C050-2 每个自带预设都能载入：值经过清洗后不变、英文下不剩中文，总时长在 0.1–30 秒', () => {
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
    // 两列的预设确实超过 20 人
    const big = manifest.presets?.find((p) => p.key === 'big-server');
    expect(columnsFor(parsePlayers(big?.params.players as string).length).cols).toBe(2);
    expect(manifest.presets?.some((p) => (p.params.nameFont as { family?: string } | undefined)?.family === 'embedded:uniform')).toBe(true);
  });

  it('T-TPL-C050-3 玩家行：名字和延迟、信号格的档位、最多 30 人', () => {
    expect(parsePlayers('Steve 35\n\n  §cRed Team 999 \nNoPing\nWho ?')).toEqual([
      { name: 'Steve', ping: 35 },
      { name: '§cRed Team', ping: 999 },
      { name: 'NoPing', ping: 50 },
      { name: 'Who', ping: -1 },
    ]);
    expect(parsePlayers(Array.from({ length: 50 }, (_, i) => `p${i}`).join('\n'))).toHaveLength(MAX_PLAYERS);
    expect([-1, 0, 149, 150, 299, 300, 599, 600, 999, 1000].map(pingLevel)).toEqual([0, 5, 5, 4, 4, 3, 3, 2, 2, 1]);
  });

  it('T-TPL-C050-4 分列：从 1 列加到每列不超过 20 人；指定列数时照指定', () => {
    expect(columnsFor(1)).toEqual({ cols: 1, rows: 1 });
    expect(columnsFor(20)).toEqual({ cols: 1, rows: 20 });
    expect(columnsFor(21)).toEqual({ cols: 2, rows: 11 });
    expect(columnsFor(41)).toEqual({ cols: 3, rows: 14 });
    expect(columnsFor(80)).toEqual({ cols: 4, rows: 20 });
    expect(columnsFor(7, 2)).toEqual({ cols: 2, rows: 4 });
  });

  it('T-TPL-C050-5 版式：列宽 = min(列数 × (9 + 最长名字 + 13), 界面宽 − 50) / 列数，行高 9，页眉页脚和列表的底首尾相接', () => {
    // 3 人，最长名字 40，没有页眉页脚，界面 480 宽
    const a = tabLayout([30, 40, 20], [], [], 480);
    expect(a.colW).toBe(62);
    expect(a.rows).toBe(3);
    expect(a.listBg).toEqual([-32, 9, 64, 28]);
    expect(a.slots).toEqual([
      [-31, 10],
      [-31, 19],
      [-31, 28],
    ]);
    expect(a.box).toEqual({ x: -32, y: 9, w: 64, h: 28 });
    // 页眉两行（比列表宽）、页脚一行
    const b = tabLayout([30, 40, 20], [100, 50], [10], 480);
    expect(b.headerBg).toEqual([-51, 9, 102, 19]);
    expect(b.headerY).toEqual([10, 19]);
    expect(b.listBg[1]).toBe(b.headerBg![1] + b.headerBg![3]);
    expect(b.slots[0]).toEqual([-31, 29]);
    expect(b.footerBg![1]).toBe(b.listBg[1] + b.listBg[3]);
    expect(b.footerY).toEqual([b.footerBg![1] + 1]);
    expect(b.box.h).toBe(b.footerBg![1] + b.footerBg![3] - 9);
    // 两列：列间距 5；窄界面时列宽受 界面宽 − 50 限制
    const two = tabLayout(Array.from({ length: 24 }, () => 50), [], [], 480);
    expect(two.colW).toBe(72);
    expect(two.slots[12]![0] - two.slots[0]![0]).toBe(77);
    expect(tabLayout([400], [], [], 300).colW).toBe(250);
  });

  it('T-TPL-C050-6 排序和逐个加入：按名字不分大小写排，加入时刻在停留里，进入时各行从上往下出现', () => {
    expect(displayOrder(['steve', 'Alex', 'bob'], [0, 1, 2], true)).toEqual([1, 2, 0]);
    expect(displayOrder(['steve', 'Alex', 'bob'], [0, 1, 2], false)).toEqual([0, 1, 2]);
    const win = overlayWindows(60, 0.3, 3, 0.25);
    const times = joinTimes(6, win.in.end, win.out.start, 0.4, 0.35);
    expect(times).toHaveLength(5);
    expect(times[0]).toBeCloseTo(0.7);
    expect(times.at(-1)!).toBeLessThanOrEqual(win.out.start);
    expect(presentAt(0, 6, times)).toBe(1);
    expect(presentAt(0.71, 6, times)).toBe(2);
    expect(presentAt(10, 6, times)).toBe(6);
    expect(presentAt(0, 6, null)).toBe(6);
    const short = joinTimes(30, 0.1, 0.5, 0.4, 0.35);
    expect(short.at(-1)!).toBeLessThanOrEqual(0.5);
    expect(rowReveal(0, 0, 8)).toBe(0);
    expect(rowReveal(1, 7, 8)).toBe(1);
    expect(rowReveal(0.3, 0, 8)).toBeGreaterThan(rowReveal(0.3, 4, 8));
  });

  it('T-TPL-C050-7 默认皮肤：名字是默认皮肤名时用它，否则按名字固定地轮换', () => {
    expect(DEFAULT_SKINS).toHaveLength(9);
    expect(defaultSkinIndex('Steve')).toBe(0);
    expect(defaultSkinIndex('ZURI')).toBe(8);
    const i = defaultSkinIndex('SomeoneElse');
    expect(i).toBeGreaterThanOrEqual(0);
    expect(i).toBeLessThan(9);
    expect(defaultSkinIndex('SomeoneElse')).toBe(i);
  });
});

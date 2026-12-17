// 051 服务器条目 allay.builtin.server-list-entry 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/server-list-entry.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';
import { parseFormatted, plainText } from '../../packages/templates/_lib/src/gui-kit';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import {
  beats,
  BOX,
  COUNT_RIGHT,
  MOTD_Y,
  motdLines,
  NAME_Y,
  pingingFrame,
  pingLevel,
  playerCount,
  SELECT_INNER,
  SELECT_OUTER,
  STATUS_X,
  TEXT_X,
} from '../../packages/templates/server-list-entry/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/server-list-entry/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const durationMax = (key: string) => {
  const d = defs.find((p) => p.key === key);
  return d && d.type === 'duration' ? d.max : Number.NaN;
};

describe('T-TPL-C051 服务器条目', () => {
  it('T-TPL-C051-1 manifest 合法，默认参数清洗后不变；默认文字是游戏里的原文，点击有声音；三段时长上限之和 ≤ 30', () => {
    expect(manifest.id).toBe('allay.builtin.server-list-entry');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('ui');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    const en = defaultParams(defs, { locale: 'en' });
    const zh = defaultParams(defs, { locale: 'zh-CN' });
    // selectServer.defaultName、multiplayer.status.pinging、multiplayer.status.cannot_connect
    expect([en.name, en.pingingText, en.cantConnectText]).toEqual(['Minecraft Server', 'Pinging...', "Can't connect to server"]);
    expect([zh.name, zh.pingingText, zh.cantConnectText]).toEqual(['Minecraft服务器', '检测中…', '无法连接至服务器']);
    // server.properties 的默认 motd
    expect(en.motd).toBe('A Minecraft Server');
    expect(en.sound).toBe('minecraft:ui.button.click');
    expect(en.icon).toBe('');
    expect(durationMax('inDuration') + durationMax('hold') + durationMax('outDuration')).toBeLessThanOrEqual(30);
  });

  it('T-TPL-C051-2 每个自带预设都能载入：值经过清洗后不变、英文下不剩中文，总时长在 0.1–30 秒', () => {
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
    expect(manifest.presets?.some((p) => (p.params.motdFont as { family?: string } | undefined)?.family === 'embedded:uniform')).toBe(true);
  });

  it('T-TPL-C051-3 版式：行宽 305，图标 32，文字从 35 起（名字 y 1，简介 y 12、21），信号格在 290，人数右对齐到 285；选中框外 305 × 36、里 303 × 34', () => {
    expect(TEXT_X).toBe(35);
    expect(NAME_Y).toBe(1);
    expect(MOTD_Y).toEqual([12, 21]);
    expect(STATUS_X).toBe(290);
    expect(COUNT_RIGHT).toBe(285);
    expect(SELECT_OUTER).toEqual([-2, -2, 305, 36]);
    expect(SELECT_INNER).toEqual([-1, -1, 303, 34]);
    expect(BOX).toEqual({ x: -2, y: -2, w: 305, h: 36 });
    // 第二行简介的下边（21 + 8）在内容的 32 高里面
    expect(MOTD_Y[1] + 8).toBeLessThanOrEqual(32);
  });

  it('T-TPL-C051-4 信号格档位和检测中的动画：每 100 毫秒一帧，1 2 3 4 5 4 3 2 来回', () => {
    expect([-1, 0, 149, 150, 299, 300, 599, 600, 999, 1000].map(pingLevel)).toEqual([0, 5, 5, 4, 4, 3, 3, 2, 2, 1]);
    expect(Array.from({ length: 9 }, (_, i) => pingingFrame(i * 0.1 + 0.01))).toEqual([1, 2, 3, 4, 5, 4, 3, 2, 1]);
    expect(pingingFrame(0.01, 1)).toBe(3);
  });

  it('T-TPL-C051-5 人数是灰色的数字、深灰的斜杠；简介最多两行', () => {
    const segs = parseFormatted(playerCount(7, 20), { color: '#808080', bold: false, italic: false, underline: false, strikethrough: false });
    expect(segs.map((s) => [s.text, s.color])).toEqual([
      ['7', '#AAAAAA'],
      ['/', '#555555'],
      ['20', '#AAAAAA'],
    ]);
    expect(plainText(playerCount(1342, 5000))).toBe('1342/5000');
    expect(motdLines('a\nb\nc\n')).toEqual(['a', 'b']);
  });

  it('T-TPL-C051-6 节拍：先检测，再悬停，箭头变亮后点击，点击不晚于退出', () => {
    const win = overlayWindows(60, 0.3, 3.5, 0.25);
    const b = beats(win.in.end, win.out.start, 0.8, true, true);
    expect(b.loadAt).toBeCloseTo(1.1);
    expect(b.hoverAt).toBeCloseTo(1.8);
    expect(b.clickAt).toBeCloseTo(win.out.start - 0.15);
    expect(b.highlightAt).toBeCloseTo(b.clickAt! - 0.35);
    expect(beats(win.in.end, win.out.start, 0.8, true, false).clickAt).toBeNull();
    expect(beats(win.in.end, win.out.start, 0.8, false, true).hoverAt).toBeNull();
    for (const hold of [0.5, 1, 2]) {
      const w = overlayWindows(30, 0.05, hold, 0.05);
      const s = beats(w.in.end, w.out.start, 8, true, true);
      expect(s.loadAt).toBeLessThanOrEqual(w.in.end + hold * 0.4 + 1e-9);
      expect(s.hoverAt!).toBeGreaterThanOrEqual(s.loadAt);
      expect(s.highlightAt!).toBeGreaterThanOrEqual(s.hoverAt!);
      expect(s.clickAt!).toBeGreaterThanOrEqual(s.highlightAt!);
      expect(s.clickAt!).toBeLessThanOrEqual(w.out.start);
    }
  });
});

// C156 晶门接入 allay.builtin.crystal-lobby 的验收测试（docs/templates/crystal-lobby.md）。
// 整帧的 alpha 扫描（首末帧全透明、剪辑点完全不透明、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
// 节奏的期望值来自参考片逐帧量出的覆盖面积（docs/decisions.md“ccleaf-234 任务包的三张样板”）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { transitionWindows } from '../../packages/templates/_lib/src/timing';
import { beats, cardScale, cardSelected, COVER_DROP, coverAt, coverRadius, CUT_AT, EDGE_PX, holeAt, holeRadius, holdTime, lobbyMotion, lobbyPose, percentAt, refTime } from '../../packages/templates/crystal-lobby/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type ParamValue } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/crystal-lobby/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const ALLOWED_SOUNDS = new Set<ParamValue>([null, 'minecraft:ui.button.click']);
const ASPECTS = [[1920, 1080], [1080, 1920], [1080, 1080]] as const;
const win = transitionWindows(60, 0.6, 2.24, 0.46, CUT_AT);
const b = beats(win);

describe('T-TPL-C156 晶门接入', () => {
  it('T-TPL-C156-FONT 只给界面字提示授权，保留游戏字体与本地选择，拒绝模板指定网址', () => {
    const ui = defs.find((d) => d.key === 'uiFont')!;
    expect(ui.referenceFont).toBe('minecraft-five-bold');
    expect(defs.filter((d) => d.referenceFont)).toEqual([ui]);
    const defaults = defaultParams(defs, { locale: 'en' });
    expect(defaults.uiFont).toMatchObject({ family: 'embedded:default', shadow: true });
    for (const family of ['minecraft:default', 'system:sans', `user:${'1'.repeat(32)}`]) {
      expect(sanitizeParams(defs, { ...defaults, uiFont: { family } }).uiFont).toMatchObject({ family });
    }
    const params = defs.map((d) => d === ui ? { ...ui, referenceFont: 'https://example.invalid/font' } : d);
    expect(parseManifest({ ...manifest, params }).ok).toBe(false);
  });

  it('manifest 合法：真转场，保留 3.3 s 配置，剪辑点在参考片的 1.6 s；两种语言的文案', () => {
    expect(manifest.category).toBe('transition');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
      expect(d.server).toBe(locale === 'en' ? 'Server Name' : '服务器名称');
      expect(d.address).toBe('allay.mysticstars.cn');
    }
    expect(ALLOWED_SOUNDS.has(defaultParams(defs, { locale: 'en' }).sound!)).toBe(true);
    expect(win.duration).toBeCloseTo(3.3);
    expect(win.cutTime).toBeCloseTo(1.6);
  });

  it('T-TPL-C156-1 三种画幅：遮盖圆在进入段末盖过上面两角、揭幕洞在退出段末开过四角（各多两级台阶）', () => {
    for (const [W, H] of ASPECTS) {
      expect(coverRadius(W, H)).toBeGreaterThanOrEqual(Math.hypot(W / 2, H * (1 + COVER_DROP)) + EDGE_PX);
      expect(holeRadius(W, H)).toBeGreaterThanOrEqual(Math.hypot(W / 2, H / 2) + EDGE_PX);
    }
    const [W, H] = [1920, 1080];
    const R = coverRadius(W, H);
    const RH = holeRadius(W, H);
    expect(coverAt(win.in.end, win, R, H)).toBe(R);
    expect(holeAt(win.out.end, win, RH, H)).toBe(RH);
    // 半径单调不减；参考片 0.25 s 时约 1.16 画高、0.15 s 时约 0.71 画高
    let prev = 0;
    for (let t = 0; t <= win.in.end; t += 1 / 240) {
      const r = coverAt(t, win, R, H);
      expect(r).toBeGreaterThanOrEqual(prev);
      prev = r;
    }
    const atRef = (refT: number) => win.in.start + ((refT - 1 / 60) / (0.6 - 1 / 60)) * (win.in.end - win.in.start);
    expect(coverAt(atRef(0.25), win, R, H) / H).toBeCloseTo(1.164, 2);
    expect(coverAt(atRef(0.15), win, R, H) / H).toBeCloseTo(0.71, 2);
    // 揭幕先快后慢：参考片洞开始后 0.11 s 约半个画高、0.2 s 约 0.86 个画高
    const outRef = (dt: number) => win.out.start + (dt / (3.27 - 2.84)) * (win.out.end - win.out.start);
    expect(holeAt(outRef(177 / 60 - 2.84), win, RH, H) / H).toBeCloseTo(0.5, 1);
    expect(holeAt(outRef(186 / 60 - 2.84), win, RH, H) / H).toBeCloseTo(0.863, 1);
  });

  it('T-TPL-C156-2 点击音效只登记一次，在按下的时刻；跳到后半段不会再算一次', () => {
    const src = readFileSync(join(import.meta.dirname, '../../packages/templates/crystal-lobby/src/index.ts'), 'utf8');
    expect(src.match(/audio\.cue\(/g)).toHaveLength(1);
    expect(src).toMatch(/audio\.cue\(params\.sound, b\.press\[0\]/);
    expect(src.indexOf('audio.cue(')).toBeLessThan(src.indexOf('update(t'));
    expect(b.press[0]).toBeGreaterThan(win.in.end);
    expect(b.press[0]).toBeLessThan(win.out.start);
  });

  it('T-TPL-C156-3 两个预设能载入，没有未知键；停留里的各拍跟着停留时长伸缩', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map((p) => p.key)).toEqual(['standard', 'emerald']);
    const keys = new Set(defs.map((p) => p.key));
    for (const p of presets) for (const k of Object.keys(p.params)) expect(keys.has(k)).toBe(true);
    expect(applyPreset(defs, presets[1]!, { locale: 'en' }).icon).toBe('minecraft:emerald');
    // 参考片的停留起点、终点对上停留段的两端
    expect(holdTime(win, 0.6)).toBeCloseTo(win.in.end, 6);
    expect(holdTime(win, 2.84)).toBeCloseTo(win.out.start, 6);
    const long = transitionWindows(60, 0.6, 4.48, 0.46, CUT_AT);
    const lb = beats(long);
    expect(lb.press[0] - long.in.end).toBeCloseTo(2 * (b.press[0] - win.in.end), 6);
  });

  it('T-TPL-C156-4 剪辑点 ±1/fps 内遮盖满、没有洞；首尾余量里圆和洞都为 0 / 满（24/30/60 fps）', () => {
    for (const fps of [24, 30, 60]) {
      const w = transitionWindows(fps, 0.6, 2.24, 0.46, CUT_AT);
      const pad = 1 / fps;
      for (const t of [w.cutTime - pad, w.cutTime, w.cutTime + pad]) {
        expect(coverAt(t, w, 100, 50)).toBe(100);
        expect(holeAt(t, w, 100, 50)).toBe(0);
      }
      expect(coverAt(0, w, 100, 50)).toBe(0);
      expect(holeAt(w.duration, w, 100, 50)).toBe(100);
    }
  });

  it('界面的各拍：按下时卡片缩到 0.53、弹大到 1.48、回落 1.10、停在 1.24；进度百分比是 0–100 的整数、单调', () => {
    expect(cardScale(b.press[0] - 0.01, b)).toBe(1);
    expect(cardScale(b.press[1], b)).toBeCloseTo(0.53, 2);
    expect(cardScale(b.grow[1], b)).toBeCloseTo(1.48, 2);
    expect(cardScale(b.settle[1], b)).toBeCloseTo(1.1, 2);
    expect(cardScale(win.out.start, b)).toBeCloseTo(1.24, 2);
    expect(cardSelected(b.press[0], b)).toBe(false);
    expect(cardSelected(b.press[1], b)).toBe(true);
    let prev = 0;
    for (let t = 0; t <= win.duration; t += 0.01) {
      const p = percentAt(t, b);
      expect(Number.isInteger(p)).toBe(true);
      expect(p).toBeGreaterThanOrEqual(prev);
      expect(p).toBeLessThanOrEqual(100);
      prev = p;
    }
  });
});

it('T-TPL-C156-5 默认完整 220 帧，低覆盖刷入、穿透卡片和末段空场', () => {
  const d = defaultParams(defs, { locale: 'en' });
  const w = lobbyMotion(transitionWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration), CUT_AT));
  expect(d.motionBlur).toBe(true);
  expect(w.duration * 60).toBeCloseTo(219);
  expect(w.cutTime * 60).toBeCloseTo(96);
  expect(w.out.end * 60).toBeCloseTo(199.5);
  for (const f of [4, 44, 96, 150, 170, 171, 178, 199]) expect(refTime(f / 60, w) * 60).toBeCloseTo(f);
  const r = coverRadius(1920, 1080), h = holeRadius(1920, 1080);
  expect(coverAt(3 / 60, w, r, 1080)).toBe(0);
  expect(coverAt(4 / 60, w, r, 1080)).toBeGreaterThan(1080 * COVER_DROP);
  expect(holeAt(169 / 60, w, h, 1080)).toBe(0);
  for (const [f, radius] of [[170, 6], [171, 17.7], [178, 200.3], [186, 307.2], [199, 369]] as const) {
    expect(holeAt(f / 60, w, h, 1080) / 3).toBeCloseTo(radius);
  }
  expect(holeAt(200 / 60, w, h, 1080)).toBe(h);
});

it('T-TPL-C156-6 分开量上下栏、弹起、填充和读数', () => {
  const timing = beats(lobbyMotion(transitionWindows(60, .6, 2.24, .81, CUT_AT)));
  expect(timing.cardIn[0] * 60).toBeCloseTo(44);
  expect([22, 24, 36, 46, 135, 138].map(f => lobbyPose(f).button)).toEqual([347, 337, 311, 306, 314, 327]);
  expect(cardSelected(96 / 60, timing)).toBe(false);
  expect(cardSelected(97 / 60 + 1e-9, timing)).toBe(true);
  expect(cardScale(104 / 60, timing)).toBeCloseTo(.668);
  expect(cardScale(110 / 60, timing)).toBeCloseTo(1.48);
  expect([150, 160, 171, 172, 173, 175].map(f => lobbyPose(f).width)).toEqual([400, 414, 269, 197, 117, 0]);
  for (const [f, width] of [[150, 20], [160, 81], [165, 167], [168, 213], [170, 204], [171, 182]] as const) {
    const p = lobbyPose(f);
    expect(Math.abs(p.fill * p.width * .7275 - width)).toBeLessThan(1);
  }
  expect([150, 170, 171, 172].map(f => percentAt(f / 60, timing))).toEqual([19, 85, 90, 95]);
});

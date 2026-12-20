// C305 器物验造单 allay.builtin.makers-seal-plan 的验收测试（docs/templates/makers-seal-plan.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测按参考片 234 量的事件帧、两组预设和纯函数性质。
// 任务卡写的“工匠印盖在页角”参考片里没有：参考片是属性页的读数条边增长边翻到能力页、再翻到配方页。
// 按计划以参考片为准，四条验收按参考片里的事件改写（见文档第 3 节）。
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { frameCount } from '../../packages/engine/src/frames';
import { refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import {
  abilityTypeAt, bladeAt, haloAt, cornerAt, CUES, GRID, guardAt, headingScaleAt, ICON_START, iconPopAt, irisAt, page1ShiftAt, page2ShiftAt, page3OffsetAt, SEG, SLOT_START, slotPopAt, statBarAt, statTypeAt, sunAt, tiltAt,
} from '../../packages/templates/makers-seal-plan/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/makers-seal-plan/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C305-8 圆窗展开后太阳白芯外扩，收尾时先收圆窗再收太阳', () => {
  expect(sunAt(11)).toBe(273);
  for (const f of [30, 70, 348, 440]) expect(sunAt(f) / 3).toBeCloseTo(95.5);
  expect(irisAt(443)).toBe(0);
  expect(sunAt(443) / 3).toBe(46);
  expect(sunAt(447)).toBe(0);
});

it('T-TPL-C305-7 圆窗到达时前三行已有字，末行延迟展开，长标签翻页前显示完整', () => {
  const labels = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const visible = (f: number) => [0, 1, 2, 3].map((i) => String(labels[`stat${i + 1}`]).slice(0, Math.floor(statTypeAt(f, i))));
  expect(visible(30)).toEqual(['Attack Damage - 攻', 'Ability', 'Attack S', '']);
  expect(visible(36)).toEqual(['Attack Damage - 攻撃力', 'Ability -', 'Attack Spe', 'Def']);
  expect(visible(42)[3]).toBe('Defe');
  expect(visible(55)[3]).toBe('Defense -');
  for (let i = 0; i < 4; i++) expect(statTypeAt(76, i)).toBeGreaterThanOrEqual(40);
});

it('T-TPL-C305-1 读数条在页面上滑时继续增长，提示音独立，白条不超出内框', () => {
  expect(CUES.seal).toBe(56);
  const scores = [100, 18, 47, 19];
  for (const [f, widths] of [[36, [138, 18, 19, 0]], [56, [248, 42, 96, 30]], [70, [323, 59, 151, 63]], [80, [378, 73, 187, 87]]] as const) {
    widths.forEach((width, i) => expect(Math.abs(statBarAt(f, i, scores[i]!) - width)).toBeLessThan(6));
  }
  expect(statBarAt(84, 0, 100)).toBeGreaterThan(statBarAt(76, 0, 100));
  expect(statBarAt(90, 2, 0)).toBe(0);
  expect(statBarAt(110, 3, 100)).toBe(458);
  expect(page1ShiftAt(76)).toBe(0);
  expect(page1ShiftAt(84)).toBe(27);
  expect(page1ShiftAt(90)).toBe(191);
  // 开场先只有太阳，第 12 帧圆窗才张开
  expect(sunAt(10)).toBeGreaterThan(250);
  expect(irisAt(11)).toBe(0);
  expect(irisAt(12)).toBeGreaterThan(sunAt(12));
});

it('T-TPL-C305-2 物品落位后停在面板右边，不压住读数；三页依次换，配方格在第二页滑走时才上来', () => {
  for (let f = 60; f <= 420; f += 10) {
    const g = guardAt(f);
    // 面板右边在 x = -324，物品护手始终在它右边 250 以上
    expect(g.x).toBeGreaterThan(-324 + 250);
    expect(tiltAt(f)).toBeGreaterThan(70);
    expect(tiltAt(f)).toBeLessThan(90);
  }
  expect(page1ShiftAt(100)).toBe(489);
  expect(page1ShiftAt(108)).toBeGreaterThanOrEqual(520);
  expect(page2ShiftAt(272)).toBe(0);
  expect(page2ShiftAt(330)).toBe(101);
  expect(page3OffsetAt(360)).toBe(34);
  expect(page3OffsetAt(369)).toBe(0);
  for (let k = 1; k < 9; k++) expect(SLOT_START[k]!).toBeGreaterThan(SLOT_START[k - 1]!);
  for (let k = 1; k < 4; k++) expect(ICON_START[k]!).toBeGreaterThan(ICON_START[k - 1]!);
});

it('T-TPL-C305-3 两组预设：标准演示和高低验造，第二组实际传入 score1=30、score2=90；默认 448 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, contrast] = manifest.presets!.map((p) => applyPreset(manifest.params!, p, { locale }));
    expect(contrast!.score1).toBe(30);
    expect(contrast!.score2).toBe(90);
    expect(contrast!.score3).toBe(standard!.score3);
    expect(contrast!.result).toBe(standard!.result);
    for (const p of [standard!, contrast!]) {
      const saved = { ...p, motionBlur: false };
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(saved)), { locale })).toEqual(saved);
    }
  }
  const d = Object.fromEntries(manifest.params!.map((p) => [p.key, p.default]));
  const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));
  expect(Math.round(win.duration * 60)).toBe(SEG.outEnd + 1);
  expect(frameCount(win.duration, 60)).toBe(448);
  for (const f of [1, 12, 60, 108, 330, 420, 431, 443, 446]) {
    expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 9);
  }
});

it('T-TPL-C305-4 事件前、当、后一帧可复现，乱序回取结果一样', () => {
  const events = [2, 10, 12, 40, 56, 84, 100, ...ICON_START, 300, ...SLOT_START, 422, 440, 443, 446];
  const snap = (f: number) => JSON.stringify([
    sunAt(f), irisAt(f), cornerAt(f), guardAt(f), tiltAt(f), [0, 1, 2, 3].map((i) => statBarAt(f, i, 100)), page1ShiftAt(f), page2ShiftAt(f), page3OffsetAt(f),
    ICON_START.map((s) => iconPopAt(f, f, s)), SLOT_START.map((s) => slotPopAt(f, f, s)),
  ]);
  const frames = events.flatMap((e) => [e - 1, e, e + 1]);
  const forward = frames.map(snap);
  expect([...frames].reverse().map(snap).reverse()).toEqual(forward);
  expect(sunAt(SEG.outEnd)).toBeGreaterThan(0);
  expect(sunAt(SEG.outEnd + 1)).toBe(0);
  expect(irisAt(SEG.outEnd)).toBe(0);
});

it('T-TPL-C305-5 白角标连续往返，页头左右相向、正文上下相向，换页时不跳角', () => {
  for (const [f, x, y] of [[60, 138, 917], [75, 160, 888], [90, 363, 632], [120, 553, 391], [210, 388, 600], [330, 410, 571]] as const) {
    const t = cornerAt(f);
    expect(Math.abs(138 + 417 * t - x)).toBeLessThan(9);
    expect(Math.abs(917 - 526 * t - y)).toBeLessThan(10);
    expect(cornerAt(f + 119)).toBeCloseTo(t, 8);
  }
});

it('T-TPL-C305-6 三段说明起字、配方滑入和九格内间距', () => {
  [109, 158, 208].forEach((f, i) => {
    expect(abilityTypeAt(f - 1, i)).toBe(0);
    expect(abilityTypeAt(f, i)).toBeGreaterThanOrEqual(1);
  });
  expect(headingScaleAt(25, 1)).toBe(0);
  expect(headingScaleAt(30, 0)).toBe(1);
  expect(headingScaleAt(30, 1)).toBeCloseTo(0.48);
  expect(headingScaleAt(70, 1)).toBe(1);
  expect(GRID.pitch - GRID.slot).toBe(7);
  expect(540 + GRID.y - GRID.pitch - GRID.slot / 2).toBe(451);
  for (const [f, n] of [[342, 2], [348, 4], [360, 7], [366, 9]] as const) {
    expect(SLOT_START.filter((start) => slotPopAt(f, f, start) > 0)).toHaveLength(n);
  }
});

it('T-TPL-C305-9 圆窗与白芯分别收束，展示剑以刀刃为轴，末帧保留白点', () => {
  expect(sunAt(0)).toBe(0);
  expect(sunAt(1)).toBe(24);
  expect(haloAt(11) / 3).toBe(117);
  for (const [f, r] of [[12,139], [20,288], [423,448], [430,388], [431,376], [436,284], [440,151], [441,105]] as const) {
    expect(irisAt(f) / 3).toBeCloseTo(r, 4);
  }
  expect(sunAt(446)).toBe(30);
  expect(sunAt(447)).toBe(0);
  const blade = bladeAt(380);
  expect(Math.abs(320 + blade.x / 3 - 461)).toBeLessThan(1);
  expect(Math.abs(180 + blade.y / 3 - 208)).toBeLessThan(1);
  expect(blade.width).toBeLessThan(bladeAt(300).width);
});

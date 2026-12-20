// C184 全幅修复工位 allay.builtin.repair-bay 的验收测试（docs/templates/repair-bay.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测按参考片 347 量的事件帧、耐久条规则、两组预设和纯函数性质。
// 任务卡写的“前后两根耐久尺”参考片里是原版物品格子下沿的耐久条：受损的工具带一条，修好的工具（满耐久）不带。
// 按计划以参考片为准，before / after 驱动这两条耐久条（见文档第 3 节）。
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { armorLight, ARROW, BAR, barTint, COUNT, durabilityBar, EDGE, FIELD, HAMMER, HAMMER_ART, HAMMER_INK, hsvHex, ICONS, ITEM, offsetAt, POP_START, popAt, repairedOf, SEG, SLOT, slotCenter, SLOTS, TITLE } from '../../packages/templates/repair-bay/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/repair-bay/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C184-5 锤子可见区域在 640×360 下宽高各约 94，握柄延伸到左下角', () => {
  expect(HAMMER_ART).toHaveLength(15);
  for (const row of HAMMER_ART) {
    expect(row).toHaveLength(15);
    for (const ch of row) if (ch !== '.') expect(Object.hasOwn(HAMMER_INK, ch)).toBe(true);
  }
  const pixels = HAMMER_ART.flatMap((row, y) => Array.from(row, (c, x) => ({ x, y, c })).filter(p => p.c !== '.'));
  for (const axis of ['x', 'y'] as const) {
    const positions = pixels.map(p => p[axis]);
    const span = Math.max(...positions) - Math.min(...positions) + 1;
    expect(Math.round(span * HAMMER.px / 3)).toBe(94);
  }
  expect(pixels.some(p => p.x === 0 && p.y === 14)).toBe(true);
});

it('T-TPL-C184-10 受光边、背光边和柄的亮纹分开，条面随耐久变色', () => {
  expect(HAMMER_INK.K).toBe('#414141');
  expect(HAMMER_INK.S).toBe('#151515');
  expect(HAMMER_ART[9]!.indexOf('H')).toBe(5);
  expect(HAMMER_ART[10]!.indexOf('B')).toBe(4);
  expect(HAMMER_ART[11]!.indexOf('H')).toBe(3);
  expect(barTint(durabilityBar(24)!.hue)).toBe('#806531');
  expect(barTint(0)).toBe('#802431');
  expect(barTint(1 / 3)).toBe('#2eab31');
});

it('T-TPL-C184-1 修后低于修前时钳到修前，不倒扣耐久；耐久条按原版规则', () => {
  expect(repairedOf(60, 30)).toBe(60);
  expect(repairedOf(24, 100)).toBe(100);
  expect(repairedOf(-5, 200)).toBe(100);
  // 满耐久不画；24% 是 3 格、偏橙；0% 只剩黑底
  expect(durabilityBar(100)).toBeNull();
  expect(durabilityBar(24)).toEqual({ width: 3, hue: 0.08 });
  expect(durabilityBar(0)!.width).toBe(0);
  expect(hsvHex(0)).toBe('#ff0000');
  expect(hsvHex(1 / 3)).toBe('#00ff00');
  // 修好的那条不会比修前短
  for (const [b, a] of [[24, 10], [5, 95], [50, 50]] as const) {
    const before = durabilityBar(b), after = durabilityBar(repairedOf(b, a));
    expect(after === null || after.width >= before!.width).toBe(true);
  }
});

it('T-TPL-C184-2 三件依次弹进三格，从左到右；竖屏同一套比例（界面整体等比缩放）', () => {
  expect(POP_START[0]!).toBeLessThan(POP_START[1]!);
  expect(POP_START[1]!).toBeLessThan(POP_START[2]!);
  for (const s of POP_START) {
    expect(popAt(s - 1, s - 1, s)).toBe(0);
    expect(popAt(s + 7, s + 7, s)).toBeGreaterThan(1);
    expect(popAt(s + 13, s + 13, s)).toBe(1);
  }
  expect(slotCenter(0).x).toBeLessThan(slotCenter(1).x);
  expect(slotCenter(1).x).toBeLessThan(slotCenter(2).x);
  // 两条耐久条在同一行、同一个比例尺上（都是 13 格），竖屏只是整体缩小
  expect(slotCenter(0).y).toBe(slotCenter(2).y);
});

it('T-TPL-C184-6 第 170 帧耐久底条与数量字分别锚定在格子下沿', () => {
  const tool = slotCenter(0), part = slotCenter(1);
  const left = (960 + tool.x + BAR.x) / 1.5, top = (540 + tool.y + BAR.y) / 1.5;
  expect([left, top, left + BAR.width / 1.5, top + BAR.height / 1.5]).toEqual([272, 477, 340, 487]);
  // 右对齐原点含一格字距。第 170 帧字面右沿约 x=658，字的中线比含投影的原点高半格。
  const right = (960 + part.x + COUNT.right - COUNT.size) / 1.5;
  const center = (540 + part.y + COUNT.y - COUNT.size / 2) / 1.5;
  expect(Math.round(right) - 1).toBe(658);
  expect(Math.round(center)).toBe(465);
  expect(Math.round(7 * COUNT.size / 1.5)).toBe(38);
});

it('T-TPL-C184-3 两组预设：标准演示和濒坏大修，第二组实际传入 before=5、after=95；默认 234 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, near] = manifest.presets!.map((p) => applyPreset(manifest.params!, p, { locale }));
    expect(standard!.before).toBe(24);
    expect(near!.before).toBe(5);
    expect(near!.after).toBe(95);
    expect(near!.tool).toBe(standard!.tool);
    for (const p of [standard!, near!]) {
      const saved = { ...p, motionBlur: false };
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(saved)), { locale })).toEqual(saved);
    }
  }
  const d = Object.fromEntries(manifest.params!.map((p) => [p.key, p.default]));
  const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));
  expect(Math.round(win.duration * 60)).toBe(SEG.outEnd + 1);
  expect(Math.ceil(win.duration * 60 - 1e-6) + 1).toBe(234);
  for (let frame = 0; frame < 234; frame++) expect(timeAtRef(frame, win, SEG) * 60).toBeCloseTo(frame, 7);
});

it('T-TPL-C184-4 事件前、当、后一帧可复现，乱序回取结果一样；首末都在画外', () => {
  const events = [2, 29, ...POP_START, 197, 231];
  const snap = (f: number) => JSON.stringify([offsetAt(f), POP_START.map((s) => popAt(f, f, s))]);
  const frames = events.flatMap((e) => [e - 1, e, e + 1]);
  const forward = frames.map(snap);
  expect([...frames].reverse().map(snap).reverse()).toEqual(forward);
  expect(offsetAt(SEG.inStart)).toBeGreaterThanOrEqual(1080);
  expect(offsetAt(SEG.outEnd)).toBeGreaterThanOrEqual(1080);
  expect(offsetAt(29)).toBe(0);
});

it('T-TPL-C184-7 空棋盘、推入及退出快门覆盖与三次弹出峰值', () => {
  for (const [frame, top] of [[2, 249.56], [10, 89.99], [28, .46], [198, .51], [220, 92.65], [228, 217.01], [230, 283.84], [231, 350.72]] as const) {
    const mean = Array.from({ length: 8 }, (_, i) => offsetAt(frame + (i - 3.5) / 16) / 3).reduce((a, b) => a + b) / 8;
    expect(Math.abs(mean - top), `f${frame}`).toBeLessThan(1);
  }
  expect(offsetAt(1.49)).toBe(1080);
  expect(offsetAt(29 - .21875)).toBe(0);
  expect(offsetAt(197 + .21875)).toBe(0);
  expect(offsetAt(232 - .49)).toBe(1080);
  expect(POP_START).toEqual([34, 83, 131]);
  expect(POP_START.map(start => {
    const sizes = Array.from({ length: 14 }, (_, i) => popAt(start + i, start + i, start));
    return start + sizes.indexOf(Math.max(...sizes));
  })).toEqual([41, 90, 138]);
});

it('T-TPL-C184-12 名字和木槽的默认色、右缘及耐久条上下黑边', () => {
  const params = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  expect(params.nameColor).toBe('#EE4AF0');
  expect(params.fieldColor).toBe('#504230');
  expect(Math.round((960 + FIELD.x + FIELD.w) / 1.5)).toBe(1143);
  expect((960 + FIELD.textX) / 1.5).toBe(481);
  const top = 540 + slotCenter(0).y + BAR.y;
  expect(Math.floor((top - BAR.lip) / 1.5)).toBe(476);
  expect(Math.floor((top + BAR.height + BAR.lip) / 1.5)).toBe(487);
  expect([0, 5, 24, 75, 95, 100].map(p => durabilityBar(p)?.width)).toEqual([0, 1, 3, 10, 12, undefined]);
});

it('T-TPL-C184-13 末段快门覆盖逐渐减小，最后一帧关模糊时已退出', () => {
  for (const [frame, expected] of [[230, [277, 284, 291]], [231, [337, 360, 360]]] as const) {
    const top = Array.from({ length: 8 }, (_, i) => offsetAt(frame + (i - 3.5) / 16) / 3);
    expect(top).toEqual([...top].sort((a, b) => a - b));
    // 左侧棋盘约 12，底板 197。用连续像素覆盖估算三档绿通道阈值的位置。
    const levels = Array.from({ length: 360 }, (_, y) => 12 + (197 - 12) * top.reduce(
      (sum, edge) => sum + Math.max(0, Math.min(1, y + 1 - edge)), 0) / top.length);
    for (const [i, v] of [50, 105, 160].entries()) {
      const edge = levels.filter(g => g < v).length;
      expect(Math.abs(edge - expected[i]!), `f${frame} G=${v}`).toBeLessThanOrEqual(1);
    }
  }
  expect(offsetAt(231)).toBe(1080);
});

it('T-TPL-C184-8 720p 停留段的槽口、图标、箭肩和英文排版', () => {
  expect(SLOTS.map(s => Math.round((960 + s.x) / 1.5))).toEqual([250, 558, 923]);
  expect(Math.round((540 + SLOTS[0]!.y) / 1.5)).toBe(385);
  expect((SLOT + EDGE) / 1.5).toBe(114);
  expect(Math.round(ITEM * 14 / 16 / 1.5)).toBe(92);
  expect((960 + ARROW.x1) / 1.5).toBe(816);
  expect(Math.round((960 + TITLE.x + 34 * TITLE.size) / 1.5)).toBe(683);
  expect(Math.round((960 + FIELD.textX + 40 * FIELD.size) / 1.5)).toBe(714);
});

it('T-TPL-C184-14 格内补光随各自弹入年龄变化，角标不随物品留白移动', () => {
  const centers = ICONS.map(({ dx, dy }, i) => [
    (960 + slotCenter(i).x + dx) / 3,
    (540 + slotCenter(i).y - dy) / 3,
  ]);
  expect(centers[0]![0]).toBe(153);
  expect(centers[1]![0]).toBeCloseTo(307.333, 3);
  expect(centers[2]![1]).toBe(220);
  expect(armorLight(44)).toBeGreaterThan(armorLight(87));
  expect(armorLight(170 - POP_START[2]!)).toBeGreaterThan(armorLight(170 - POP_START[0]!));
  expect(armorLight(44)).toBeCloseTo(.14);
  for (const f of [232, 233]) expect(offsetAt(f - .49)).toBe(1080);
});

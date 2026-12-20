// C115 环台装配 allay.builtin.assembly-orbit 的验收测试（docs/templates/assembly-orbit.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测按参考片 207 量的事件帧、两组预设和纯函数性质。
// 任务卡写的“三件原料立在三角形顶点”参考片里没有：参考片是九格原料平放在立体工作台台面上，收向中心后成品平躺着长出来。
// 按计划以参考片为准，arc 改作合成时原料绕中心转过的角度（见文档第 3 节）。
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import {
  assembleAt, cameraAt, CUES, floorFadeAt, glintAt, letterAt, lightAt, MERGE, mergeAt, metalAt, mistAt, overlayAt, PICK, PLACE_ORDER, PLACE_START, placePopAt, RESULT_FROM, resultAt, ringAt, SEG, shatterAt, smoothKeys,
} from '../../packages/templates/assembly-orbit/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/assembly-orbit/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C115-1 合成结束时只余一个成品：九件原料都已收拢熄灭，成品到原大', () => {
  // 九格各放一件、各放一次
  expect([...PLACE_ORDER].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  for (let j = 1; j < 9; j++) expect(PLACE_START[j]!).toBeGreaterThan(PLACE_START[j - 1]!);
  // 放料全部在合成之前完成（最后一件第 44 帧起，14 帧落定）
  for (const s of PLACE_START) expect(placePopAt(MERGE.start, MERGE.start, s)).toBe(1);
  expect(mergeAt(MERGE.end)).toBe(1);
  expect(resultAt(140, 140)).toBe(1);
});

it('T-TPL-C115-2 原料熄灭早于成品完全显现；成品出现时一声', () => {
  expect(RESULT_FROM).toBe(125);
  expect(mergeAt(123)).toBeCloseTo(0.29);
  expect(mergeAt(125)).toBeGreaterThan(0.5);
  expect(mergeAt(127)).toBeLessThan(1);
  expect(mergeAt(128)).toBe(1);
  expect(resultAt(RESULT_FROM - 1, RESULT_FROM - 1)).toBe(0);
  expect(resultAt(RESULT_FROM, RESULT_FROM)).toBeGreaterThan(0);
  expect(resultAt(MERGE.end, MERGE.end)).toBeGreaterThan(0);
  expect(resultAt(MERGE.end, MERGE.end)).toBeLessThan(1);
  expect(CUES.result).toBe(RESULT_FROM);
  // 冲击环只在成品长出后的 22 帧里
  expect(ringAt(RESULT_FROM - 1).glow).toBe(0);
  expect(ringAt(RESULT_FROM + 5).glow).toBeGreaterThan(0.5);
  expect(ringAt(RESULT_FROM + 23).glow).toBe(0);
  // 标题在成品之后逐字出现
  expect(letterAt(127, 0)).toBe(0);
  expect(letterAt(128, 0)).toBeGreaterThan(0);
  expect(letterAt(129, 0)).toBeGreaterThan(0);
  expect(letterAt(130, 1)).toBe(0);
  expect(letterAt(131, 1)).toBeGreaterThan(0);
  expect(ringAt(140).radius).toBeCloseTo(0.4275);
});

it('T-TPL-C115-3 两组预设：标准演示和低弧装配，第二组实际传入 arc=24；默认 297 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, low] = manifest.presets!.map((p) => applyPreset(manifest.params!, p, { locale }));
    expect(standard!.arc).toBe(58);
    expect(low!.arc).toBe(24);
    expect(low!.result).toBe(standard!.result);
    expect(low!.slot5).toBe(standard!.slot5);
    for (const p of [standard!, low!]) {
      const saved = { ...p, motionBlur: false };
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(saved)), { locale })).toEqual(saved);
    }
  }
  const d = Object.fromEntries(manifest.params!.map((p) => [p.key, p.default]));
  const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));
  expect(Math.round(win.duration * 60)).toBe(SEG.outEnd + 1);
});

it('T-TPL-C115-4 事件前、当、后一帧可复现，乱序回取结果一样；镜头曲线过关键帧', () => {
  const events = [1, 14, ...PLACE_START, MERGE.start, MERGE.end, RESULT_FROM, 128, 140, 180, 278, 282, 286, 290, 291, 292, 294];
  const snap = (f: number) => JSON.stringify([
    cameraAt(f), assembleAt(f), shatterAt(f), floorFadeAt(f), overlayAt(f), mergeAt(f), resultAt(f, f), ringAt(f), PLACE_START.map((s) => placePopAt(f, f, s)), letterAt(f, 3),
  ]);
  const frames = events.flatMap((e) => [e - 1, e, e + 1]);
  const forward = frames.map(snap);
  expect([...frames].reverse().map(snap).reverse()).toEqual(forward);
  // 平滑插值经过关键点
  const keys = [[0, 1], [10, 3], [30, 2]] as const;
  expect(smoothKeys(keys, 10)).toBeCloseTo(3, 9);
  expect(cameraAt(100).azimuth).toBeCloseTo(29.02, 6);
  expect(cameraAt(180).elevation).toBeCloseTo(35.13, 6);
  expect(assembleAt(14)).toBe(1);
  expect(shatterAt(SEG.outEnd)).toBe(1);
});

it('T-TPL-C115-5 先露台脚亮块，退场远景先消失，亮角和标题保留到第 291 帧', () => {
  expect(assembleAt(1)).toBe(0);
  expect(assembleAt(2)).toBeGreaterThan(0);
  expect(assembleAt(10)).toBeGreaterThan(0.9);
  expect(overlayAt(10).backdrop).toBeCloseTo(.08);
  expect(overlayAt(15).backdrop).toBe(1);
  expect(overlayAt(282).backdrop).toBeLessThan(.1);
  expect(shatterAt(282)).toBeLessThan(0.06);
  expect(overlayAt(284).backdrop).toBe(0);
  expect(mistAt(10)).toBeGreaterThan(overlayAt(10).backdrop);
  expect(mistAt(200)).toBe(0);
  expect(mistAt(284)).toBeGreaterThan(mistAt(286));
  expect(mistAt(286)).toBeGreaterThan(0);
  expect(mistAt(292)).toBe(0);
  expect(floorFadeAt(286)).toBeGreaterThan(shatterAt(286));
  expect(overlayAt(290).product).toBeGreaterThan(0.5);
  expect(overlayAt(291).title).toBeGreaterThan(0);
  expect(overlayAt(291.75)).toEqual({ backdrop: 0, product: 0, title: 0 });
  expect(shatterAt(291.75)).toBe(1);
  expect(floorFadeAt(291.75)).toBe(1);
});

it('T-TPL-C115-7 台脚金光先退，紫色雾光跟着标题逐渐亮起，倒放不留光', () => {
  const times = [8, 10, 30, 43, 100, 128, 140, 180, 200, 282];
  const samples = times.map(lightAt);
  expect(lightAt(10)).toEqual({ pool: 1, spill: 0, violet: 0 });
  expect(lightAt(30).pool).toBeLessThan(.2);
  expect(lightAt(43 - .03125).pool).toBeGreaterThan(0);
  expect(lightAt(43).pool).toBe(0);
  expect(lightAt(43 + .03125).pool).toBe(0);
  expect(lightAt(128).violet).toBe(0);
  expect(lightAt(140).spill).toBeGreaterThan(lightAt(100).spill);
  expect(lightAt(140).violet).toBeLessThan(.1);
  expect(lightAt(200).violet).toBeGreaterThan(.9);
  expect([...times].reverse().map(lightAt).reverse()).toEqual(samples);
  expect(letterAt(135, 1)).toBeCloseTo(.36);
  expect(letterAt(140, 2)).toBeCloseTo(.54);
  expect(letterAt(142, 0)).toBeGreaterThan(1);
});

it('T-TPL-C115-8 后幕两侧在第 12、14 帧逐渐压暗，灰雾和后幕相叠不超过全遮盖', () => {
  for (const [f, green] of [[12, 65], [14, 15]] as const) {
    expect(214 * (1 - overlayAt(f).backdrop)).toBeCloseTo(green, 0);
  }
  for (const f of [4, 10, 12, 14, 15, 276, 280, 282, 284, 286, 288, 290, 291]) {
    for (const t of [f - .21875, f, f + .21875]) {
      const base = overlayAt(t).backdrop;
      const center = base + (1 - base) * mistAt(t);
      expect(center).toBeGreaterThanOrEqual(base);
      expect(center).toBeLessThanOrEqual(1);
    }
  }
});

// 把台面上一点投到参考片的 640×360 画幅。
function projectTable(f: number, worldX: number, worldZ: number) {
  const cam = cameraAt(f);
  const deg = Math.PI / 180;
  const a = cam.azimuth * deg, e = cam.elevation * deg, r = cam.roll * deg;
  const dx = worldX - cam.tx, dz = worldZ - cam.tz;
  const depth = dx * Math.sin(a) + dz * Math.cos(a);
  const scale = 180 / Math.tan(17.5 * deg) / (cam.distance - depth * Math.cos(e));
  const u = scale * (dx * Math.cos(a) - dz * Math.sin(a)), v = scale * depth * Math.sin(e);
  return { x: 320 + u * Math.cos(r) - v * Math.sin(r), y: 180 + u * Math.sin(r) + v * Math.cos(r) };
}

it('T-TPL-C115-9 亮芯外角沿台面滑动，退场仍留在深木框以内', () => {
  for (const [f, x, y] of [[180, 439, 324], [200, 438, 332], [230, 431, 344], [276, 432, 351], [291, 431, 351]] as const) {
    const glint = glintAt(f);
    const corner = projectTable(f, glint.x / 16, glint.z / 16);
    expect(Math.round(corner.x)).toBe(x);
    expect(Math.round(corner.y)).toBe(y);
  }
  for (let f = 140; f < 292; f += .25) {
    const { x, z } = glintAt(f);
    expect(Math.max(x, z)).toBeLessThan(8);
  }
});

it('T-TPL-C115-6 在 640×360 画幅把前角投回原片，约束镜头推进和横滚', () => {
  for (const [f, x, y] of [[10, 336, 177], [30, 356, 212], [60, 420, 303], [100, 438, 317], [140, 463, 354], [180, 469, 365], [230, 465, 369], [275, 461, 372]] as const) {
    const corner = projectTable(f, .5, .5);
    expect(Math.abs(corner.x - x)).toBeLessThan(7);
    expect(Math.abs(corner.y - y)).toBeLessThan(7);
  }
});

it('T-TPL-C115-10 前排宝石先放，棒与薄片交错落下，横放的镐柄朝右下', () => {
  expect(PLACE_ORDER).toEqual([6, 3, 0, 7, 4, 1, 8, 5, 2]);
  expect(PLACE_START).toEqual([15, 19, 24, 28, 30, 32, 38, 39, 44]);
  for (const f of PLACE_START) {
    expect(placePopAt(f - 1, f - 1, f)).toBe(0);
    expect(placePopAt(f, f, f)).toBeGreaterThan(0);
    expect(placePopAt(f + 1, f + 1, f)).toBeGreaterThan(placePopAt(f, f, f));
  }
  expect(placePopAt(24, 24, 15)).toBeGreaterThan(placePopAt(24, 24, 24));
  expect(sanitizeParams(manifest.params!, {}).result).toBe('minecraft:diamond_pickaxe');
  const axis = (45 + PICK.yaw) * Math.PI / 180;
  const tip = projectTable(200, PICK.x - .57 * PICK.size * Math.cos(axis), PICK.z + .57 * PICK.size * Math.sin(axis));
  expect(tip.x).toBeGreaterThan(425);
  expect(tip.x).toBeLessThan(465);
  expect(tip.y).toBeGreaterThan(230);
  expect(tip.y).toBeLessThan(275);
  expect(PICK.size * PICK.thickness / 32).toBeLessThan(.025);
});

it('T-TPL-C115-11 f154 镐的双轴投影和金属亮度按实拍拟合，接触层不移位', () => {
  expect(PICK.modelX).toBeCloseTo(.568);
  expect(PICK.modelY).toBeCloseTo(.86);
  expect(PICK.turn).toBe(93);
  expect(metalAt(154)).toMatchObject({ amount: .79, base: 1.037, reflected: 1.002 });
  expect(metalAt(180).amount).toBeLessThan(metalAt(154).amount);
  expect(metalAt(265).amount).toBe(1);
});

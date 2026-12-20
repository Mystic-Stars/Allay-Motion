import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import { createGui } from '../../packages/templates/_lib/src/gui-kit';
import { CUES, SEG, curtainVisible, focus, forestZoom, letterPose, notesLayout, pose, toolPose } from '../../packages/templates/pocket-tool-label/src/layout';
import { rank } from '../../packages/templates/pocket-tool-label/src/rank';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/pocket-tool-label/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C273-1 入场弧顶从底部上推', () => {
  expect([16, 18, 20, 28, 30, 36, 40].map(f => pose(f).top)).toEqual([341, 324, 300, 144, 111, 41, 10]);
  expect([24, 32, 40, 48, 60, 63].map(f => pose(f).top)).toEqual([225, 83, 10, -31, -64, -70]);
  expect([24, 32, 40, 48, 63].map(f => pose(f).arc)).toEqual([106, 84, 77, 72, 68]);
});
it('T-TPL-C273-2 说明分批出现，退场从中心挖空', () => {
  for (const [i, f] of [30, 43, 55, 67].entries()) {
    expect(pose(f, i).reveal).toBe(0);
    expect(pose(f + 14, i).reveal).toBeCloseTo(.21404, 4);
    expect(pose(f + 28, i).reveal).toBe(1);
  }
  expect(pose(82).gold).toBe(0);
  expect(pose(96)).toMatchObject({ tagY: 9, gold: 1 });
  expect(pose(84)).toMatchObject({ tilt: -12, y: 215 });
  expect(pose(193).tilt).toBe(-15);
  expect([346, 347, 350, 354, 360, 365, 372].map(f => pose(f).hole)).toEqual([0, 23, 112, 228, 310, 347, 375.5]);
});
it('T-TPL-C273-5 八个字母的首笔和上下沿分别对齐，单字不除零', () => {
  for (const [i, start] of [48, 51, 54, 58, 61, 64, 67, 70, 74].entries()) {
    if (i === 4) continue;
    expect(letterPose(start - 1, i, 9).scale).toBe(0);
    expect(letterPose(start, i, 9).scale).toBeGreaterThan(0);
  }
  for (const [f, top, bottom] of [[48, 79, 81], [52, 57, 73], [60, 34, 64], [64, 31, 62], [84, 36, 64]] as const) {
    const p = letterPose(f, 0, 1);
    expect(p.y - p.scale * 14).toBeCloseTo(top);
    expect(p.y + p.scale * 14).toBeCloseTo(bottom);
  }
});
it('T-TPL-C273-6 金签位置与线性透明度同时改变', () => {
  expect(pose(84)).toMatchObject({ gold: .04, tagY: 1.5 });
  expect(pose(90)).toMatchObject({ gold: .39, tagY: 6 });
  expect(pose(95).gold).toBe(1);
  expect(pose(193).tagY).toBe(9);
  expect(pose(345).tagY).toBeCloseTo(11.27);
});
it('T-TPL-C273-7 林地推近时两边林窗向外分开，草坡随之下移', () => {
  expect(forestZoom(193)).toEqual({ x: 1, y: 1 });
  for (const [x, y, startX, startY, endX, endY] of [
    [455, 231, -6, -1, 6, 1], [240, 134, 4, 1, -4, -1],
    [53, 270, 10, -4, -10, 3], [183, 285, 6, -4, -6, 4]
  ] as const) {
    for (const [f, dx, dy] of [[36, startX, startY], [345, endX, endY]] as const) {
      expect(Math.abs((forestZoom(f).x - 1) * (x - focus.x) - dx)).toBeLessThan(1);
      expect(Math.abs((forestZoom(f).y - 1) * (y - focus.y) - dy)).toBeLessThan(1);
    }
  }
});
it('T-TPL-C273-8 说明框与符号独立定位，标题左右摆动后归位', () => {
  expect(notesLayout.map(n => Math.round(n.stripY))).toEqual([106, 106, 302, 302]);
  expect(notesLayout.map(n => n.badgeY)).toEqual([114.4, 114.4, 307, 307]);
  for (const [f, x, y] of [[140, 227.67, 49.38], [193, 229, 50], [240, 229.98, 51.06], [320, 227.68, 51.78]] as const) {
    const letter = letterPose(f, 0, 9);
    expect(Math.abs(letter.x + 229 - x)).toBeLessThan(.3);
    expect(Math.abs(letter.y - y)).toBeLessThan(.3);
  }
});
it('T-TPL-C273-9 金签字面有五层，A 的中孔和 I 的衬线各自留空', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = (await import(pathToFileURL(resolve('three')).href)) as SetupContext['THREE'];
  const gui = createGui({ THREE, scene: new THREE.Scene() } as SetupContext, 1);
  const stamp = rank(gui);
  if (!(stamp.object instanceof THREE.Mesh)) throw new Error('缺少金签网格');
  const attr = stamp.object.geometry.getAttribute('position')!;
  function ink(x: number, y: number) {
    for (let j = 0; j < attr.count; j += 4) {
      if (attr.getX(j) <= x - 320 && attr.getX(j + 2) > x - 320 && attr.getY(j) >= 18 - y && attr.getY(j + 2) < 18 - y) return true;
    }
    return false;
  }
  expect(ink(302, 16)).toBe(false);
  expect(ink(302, 19)).toBe(true);
  expect(ink(323, 14)).toBe(true);
  expect(ink(323, 18)).toBe(false);
  expect(ink(326, 18)).toBe(true);
  expect(ink(356, 14)).toBe(true);
  expect(ink(356, 24)).toBe(false);
  stamp.dispose();
});
it('T-TPL-C273-3 双语预设可往返，默认总帧数和参考片一致', () => {
  for (const locale of ['zh-CN', 'en']) {
    const values = manifest.presets!.map(p => applyPreset(manifest.params!, p, {
      locale
    }));
    expect(values[0]).not.toEqual(values[1]);
    for (const p of values) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), {
        locale
      })).toEqual(p);
      const duration = Number(p.inDuration) + Number(p.hold) + Number(p.outDuration);
      expect(duration * 60).toBeCloseTo(385, 9);
      expect(1 + Math.round(duration * 60)).toBe(386);
    }
  }
});
it('T-TPL-C273-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});

it('T-TPL-C273-10 默认按解码序号对齐，两端各留一帧', () => {
  const p = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  for (let frame = 384; frame >= 1; frame--) {
    expect(refFrameAt(frame / 60, win, SEG)).toBeCloseTo(frame, 8);
    expect(timeAtRef(frame, win, SEG) * 60).toBeCloseTo(frame, 8);
  }
});

it('T-TPL-C273-11 空底与角注边界按实拍帧定位，替换物品不压扁', () => {
  expect([12, 13, 372, 373, 385].map(curtainVisible)).toEqual([false, true, true, false, false]);
  expect(notesLayout.map(note => note.textY)).toEqual([114.7, 114.7, 309.65, 309.65]);
  expect(toolPose(70, true).x).toBe(325);
  expect(toolPose(193, true)).toMatchObject({ x: 329.5, sx: .334, sy: 1.123 });
  expect(toolPose(193, false)).toMatchObject({ x: 326, sx: 1, sy: 1 });
  expect(toolPose(345, true).y).toBeCloseTo(206.6);
});

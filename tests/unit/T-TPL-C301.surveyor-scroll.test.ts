import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, pose, CUES, locations, paperSpan, tubeWidth, labelAlpha, reveal } from '../../packages/templates/surveyor-scroll/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/surveyor-scroll/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C301 测绘长卷', () => {
  it('T-TPL-C301-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('overlay');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      expect(p.region).toBe('Samurai Scroll');
      expect(p).not.toHaveProperty('heading');
      for (let i = 1; i <= 8; i++) expect(p['name' + i]).toBe('Location ' + i);
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({ roll: 25 });
  });
  it('T-TPL-C301-4 默认时间轴的事件和前后帧可按原片帧号逆向定位', () => {
    const d = refDurations(SEG);
    const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
    for (const event of [...CUES, ...reveal, 46, 54, 77, 81, 101, 122, 185, 215, 231].reverse()) {
      for (const frame of [event + 1, event - 1, event]) {
        const index = frame + 1 - SEG.inStart;
        expect(timeAtRef(frame, win, SEG) * 60).toBeCloseTo(index);
        expect(refFrameAt(index / 60, win, SEG)).toBeCloseTo(frame);
      }
    }
  });
  it('改变时长后仍按原片节拍换算', () => {
    const win = overlayWindows(30, .35, 2, .25);
    for (const frame of [SEG.inStart, SEG.inEnd, (SEG.inEnd + SEG.outStart) / 2, SEG.outStart, SEG.outEnd]) {
      expect(refFrameAt(timeAtRef(frame, win, SEG), win, SEG)).toBeCloseTo(frame);
    }
  });
  it('按两侧卷端定位，逆向跳帧不改变纸窗宽度与纵向位置', () => {
    expect(CUES).toEqual([21, 52, 221]);
    for (const [f, half, y] of [[216,61.5,27],[46,32.5,27],[52,116.5,15],[81,202,0],
      [77,200,0],[185,201,0],[207,166,6],[215,77.5,24],[231,0,161]] as const) {
      expect(pose(f)).toMatchObject({ half, y });
    }
    for (let f = 3; f <= 81; f++) expect(pose(f).half).toBeGreaterThanOrEqual(pose(f - 1).half);
    for (let f = 185; f <= 244; f++) expect(pose(f).half).toBeLessThanOrEqual(pose(f - 1).half);
  });
  it('木板先露左上角，回摆后整板向下退，默认卷端直径约 65', () => {
    const start = pose(10);
    expect(start.wood - 308 * start.angle + 180).toBeCloseTo(40.48);
    expect(pose(18).y).toBe(217);
    expect(pose(30).wood).toBeLessThan(pose(20).wood);
    expect(pose(230).offset).toBe(32);
    const first = pose(242 - 7 / 32);
    expect(Math.abs(first.offset - 308)).toBeLessThan(1);
    const last = pose(18 + 7 / 32);
    expect(Math.abs(last.wood + 180 - 308 * last.angle - 227)).toBeLessThan(2);
    expect(tubeWidth(18)).toBeCloseTo(64.8);
    expect(tubeWidth(32) + 202).toBeLessThanOrEqual(300);
    for (let r = 9; r <= 32; r++) expect(tubeWidth(r)).toBeGreaterThan(tubeWidth(r - 1));
  });
  it('T-TPL-C301-2 窄口到全展只裁剪，宽图和竖图的地图比例不变', () => {
    for (const aspect of [.25,1,16/9,3]) for (const f of [35,46,52,81,215]) {
      const span = paperSpan(aspect);
      expect(span).toBeGreaterThanOrEqual(pose(f).half * 2);
      expect(span / aspect).toBeGreaterThanOrEqual(266);
      expect(Math.min(span / 404, span / aspect / 266)).toBeCloseTo(1);
    }
  });
  it('河谷和冰湖先于纸页中央显影，牌匾渐显', () => {
    expect(pose(52).ink).toBeGreaterThan(50);
    expect(pose(52).ink).toBeLessThan(75);
    expect(pose(50).title).toBe(0);
    expect(pose(58).title).toBeLessThan(1);
    expect(pose(216).title).toBe(0);
    expect(pose(89).title).toBe(1);
    for (let f = 39; f <= 194; f++) expect(pose(f).ink).toBeGreaterThanOrEqual(pose(f - 1).ink);
  });
  it('T-TPL-C301-4 八处标记按各自的显影时序渐入', () => {
    expect(reveal).toEqual([38,47,52,63,73,85,99,113]);
    reveal.forEach((f, i) => {
      expect(labelAlpha(f, i)).toBe(0);
      expect(labelAlpha(f + 5, i)).toBe(.53);
      expect(labelAlpha(f + 11, i)).toBe(1);
      for (let j = 0; j < 11; j++) expect(labelAlpha(f+j+1,i)).toBeGreaterThan(labelAlpha(f+j,i));
    });
  });
  it('T-TPL-C301-1 八处地名和旗帜在最大字宽下不重叠，收卷时保留半露的名称', () => {
    expect(locations).toHaveLength(8);
    for (const [i, [x, y]] of locations.entries()) {
      expect(Math.abs(x - 319) + 46).toBeLessThan(202);
      for (const [xx, yy] of locations.slice(i + 1)) {
        expect(Math.abs(x - xx) >= 92 || Math.abs(y - yy) >= 8).toBe(true);
      }
      for (const [xx, yy] of locations) {
        if (x === xx && y === yy) continue;
        expect(Math.abs(x - xx) >= 52 || y + 4 <= yy + 4 || y - 4 >= yy + 20).toBe(true);
      }
    }
    const edge = 319 - pose(215).half;
    expect(edge).toBeGreaterThan(locations[1][0] - 20);
    expect(edge).toBeLessThan(locations[1][0]);
  });
});

it('T-TPL-C301-5 原片含端点共 259 帧，卷口、提示音和退场空拍不移位', () => {
  const p = defaultParams(defs, { locale: 'en' });
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  expect(win.duration * 60).toBeCloseTo(258, 9);
  expect(frameCount(win.duration, 60)).toBe(259);
  for (let i = 0; i <= 258; i++) expect(refFrameAt(i / 60, win, SEG)).toBeCloseTo(i, 9);
  for (const f of CUES) expect(timeAtRef(f, win, SEG) * 60).toBeCloseTo(f, 9);
  expect(pose(243).offset).toBeLessThan(360);
  for (let f = 244; f <= 258; f++) {
    expect(pose(f).offset).toBeGreaterThan(360);
    expect(pose(f).half).toBe(0);
  }
});

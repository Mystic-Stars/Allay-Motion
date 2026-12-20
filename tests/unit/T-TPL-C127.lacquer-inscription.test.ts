import { frameCount, subframeTimes } from '../../packages/engine/src/frames';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { descriptionSpans, inscription, SEG, pose, exitScale, secondScale, shineX, projectFace, visibleAt } from '../../packages/templates/lacquer-inscription/src/layout';
import { brushRows } from '../../packages/templates/lacquer-inscription/src/letters';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/lacquer-inscription/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C127 漆木双行铭文', () => {
  it('T-TPL-C127-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('title');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'depth': 3});
  });
  it('T-TPL-C127-4 默认时间轴的事件和前后帧可按原片帧号逆向定位', () => {
    const d = refDurations(SEG);
    const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
    for (const event of [11, 18, 31, 108, 121].reverse()) {
      for (const frame of [event + 1, event - 1, event]) {
        const index = frame + 1 - SEG.inStart;
        expect(timeAtRef(frame, win, SEG) * 60).toBeCloseTo(index);
        expect(refFrameAt(index / 60, win, SEG)).toBeCloseTo(frame);
      }
    }
  });
  it('T-TPL-C127-8 双端点共 144 帧，第一帧即展开，129 至 143 保持透明', () => {
    const p = defaultParams(defs, { locale: 'en' });
    const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
    expect(frameCount(win.duration, 60)).toBe(144);
    expect(SEG).toEqual({ inStart: 1, inEnd: 49, outStart: 106, outEnd: 142 });
    for (let i = 143; i >= 0; i--) {
      const f = refFrameAt(i / 60, win, SEG);
      expect(f).toBeCloseTo(i, 9);
      expect(visibleAt(i / 60, 60, win.duration, f)).toBe(i >= 1 && i <= 128);
      for (const t of subframeTimes(i / 60, 8, 360, 60, win.duration)) {
        expect(visibleAt(t, 60, win.duration, refFrameAt(t, win, SEG))).toBe(i >= 1 && i <= 128);
      }
    }
    expect([11, 18, 121].map(f => Math.round(timeAtRef(f, win, SEG) * 60))).toEqual([11, 18, 121]);
  });
  it('T-TPL-C127-9 方笔从上到下展开，顶沿、腰线与下沿按实测透视投影', () => {
    const top = projectFace(-170.5, 39.47);
    const bottom = projectFace(-170.5, -39.47);
    expect(160 - top.y).toBeCloseTo(120.76, 1);
    expect(160 - projectFace(0, 0).y).toBeCloseTo(159.26, 2);
    expect(160 - bottom.y).toBeCloseTo(199.7, 1);
    expect(317.5 + bottom.x).toBeCloseTo(143.67, 2);
    expect(317.5 + top.x).toBeCloseTo(150.33, 2);
    expect(projectFace(170.5, 39.47).x).toBeCloseTo(-top.x, 8);
  });
  it('改变时长后仍按原片节拍换算', () => {
    const win = overlayWindows(30, 0.35, 2, 0.25);
    for (const frame of [SEG.inStart, SEG.inEnd, (SEG.inEnd + SEG.outStart) / 2, SEG.outStart, SEG.outEnd]) {
      expect(refFrameAt(timeAtRef(frame, win, SEG), win, SEG)).toBeCloseTo(frame);
    }
  });
  it('T-TPL-C127-5 固定粗黑边，字面从第 1 帧展开到第 52 帧，第 128 帧只余小点', () => {
    for (const [frame, width] of [[1,102],[6,200],[11,255],[49,359],[52,360],[107,360],[114,344],[124,158],[125,95],[126,47],[127,22],[128,12]] as const) {
      expect(11+349*pose(frame)*exitScale(frame)).toBeCloseTo(width);
    }
    expect(pose(0)).toBe(0);
    expect(exitScale(SEG.outEnd)).toBe(0);
    expect(secondScale(1)).toBeLessThan(secondScale(11));
    expect(secondScale(21)).toBe(1);
    expect(secondScale(125)).toBe(1);
  });
  it('T-TPL-C127-6 斜向高光由左到右穿过四个字，倒序取样不改变位置', () => {
    for (let f=47;f<87;f++) expect(shineX(f+1)).toBeGreaterThan(shineX(f));
    expect(shineX(86)).toBeGreaterThan(174+30+42);
    expect(shineX(64)).toBeCloseTo(-19);
    expect(shineX(47)).toBeLessThan(-174-30-40);
  });
  it('T-TPL-C127-7 两种语言用同一组日文字，双引号中的说明保留黄色，换字体和多行文字可用', () => {
    const font={family:'embedded:default'};
    for (const locale of ['zh-CN','en'] as const) {
      expect(defaultParams(defs,{locale})).toMatchObject({headline:'最高の店',detail:'Means "Best Store" in Japanese',motionBlur:false,plaque:false});
    }
    for(const char of '最高の店') {
      const rows=brushRows(char,font)!;
      expect(rows).toHaveLength(10);
      expect(rows.every(line=>line.length===9)).toBe(true);
      expect(brushRows(char,{...font,bold:true})).toBeUndefined();
      expect(brushRows(char,{family:'embedded:uniform'})).toBeUndefined();
    }
    expect(brushRows('春',font)).toBeUndefined();
    expect(descriptionSpans('Means "Best Store" in Japanese')).toEqual([
      {text:'Means ',color:'#FFFFFF'},{text:'"Best Store"',color:'#FFDB45'},{text:' in Japanese',color:'#FFFFFF'},
    ]);
    expect(descriptionSpans('一行\n"第二行"').map(span=>span.text).join('')).toBe('一行\n"第二行"');
    expect(descriptionSpans('')).toEqual([]);
  });
  it('T-TPL-C127-1/2 无说明时立体字块居中，长说明避开侧墙',()=>{
    const empty=inscription(8,0), long=inscription(8,64);
    expect(empty.bottom-empty.top).toBeLessThan(long.bottom-long.top);
    expect(empty.top+empty.bottom).toBeCloseTo(0);
    expect(inscription(18,64).bottom).toBeLessThan(180);
    expect(inscription(8,0).titleY).toBeCloseTo(22.64/2);
    expect(inscription(18,80).detailY-40).toBeGreaterThan(40+18*3.4*.88-20);
  });
});

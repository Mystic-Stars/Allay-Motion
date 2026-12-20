import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { transitionWindows } from '../../packages/templates/_lib/src/timing';
import { gardenPixels } from '../../packages/templates/atlas-leaf-wipe/src/garden';
import { CUT, SEG, atlas } from '../../packages/templates/atlas-leaf-wipe/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/atlas-leaf-wipe/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C263 图页换镜', () => {
  it('T-TPL-C263-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('transition');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'axis': 'right', 'rim': 14});
  });
  it('T-TPL-C263-4 不同帧率下，三段独立伸缩，剪辑点前后一帧仍处于满幕段', () => {
    for (const fps of [24, 30, 60]) {
      const win = transitionWindows(fps, 0.2, 0.11, 2.4, (CUT - SEG.inEnd) / (SEG.outStart - SEG.inEnd));
      expect(timeAtRef(CUT, win, SEG)).toBeCloseTo(win.cutTime);
      expect(refFrameAt(win.cutTime - 1 / fps, win, SEG)).toBeGreaterThanOrEqual(SEG.inEnd - 1e-6);
      expect(refFrameAt(win.cutTime + 1 / fps, win, SEG)).toBeLessThanOrEqual(SEG.outStart + 1e-6);
    }
  });
  it('近处缩回的地图始终正读，反向仅改变退出位置', () => {
    expect(atlas(51,1).opacity).toBeCloseTo(.055);
    expect(atlas(52,1).scale).toBeGreaterThan(atlas(56,1).scale);
    expect(atlas(90,1).scale).toBe(1);
    expect(atlas(178,1).dx).toBeCloseTo(-274);
    expect(atlas(178,-1).dx).toBeCloseTo(274);
    expect(atlas(178,-1).scale).toBeGreaterThan(0);
    expect(atlas(30,1).edge).toBeGreaterThan(360);
  });
  it('板缝在第 43 帧回平，第 51 帧反摆，近处纸面虚化随回缩减弱', () => {
    const seam = (f: number, x: number) => {
      const pose=atlas(f,1);
      return 180 + pose.seam + Math.tan(pose.angle)*(x-320);
    };
    expect(Math.abs(seam(37,119)-217)).toBeLessThan(1);
    expect(seam(43,119)).toBe(seam(43,538));
    expect(Math.abs(seam(45,119)-209)).toBeLessThan(1);
    expect(Math.abs(seam(45,538)-211)).toBeLessThan(1);
    expect(atlas(47,1).angle).toBeGreaterThan(0);
    expect(atlas(51,1).angle).toBeLessThan(0);
    expect(atlas(55,1).blur).toBeGreaterThan(atlas(58,1).blur);
    expect(atlas(58,1).blur).toBeGreaterThan(atlas(96,1).blur);
    expect(atlas(171,1).plank).toBeLessThan(atlas(45,1).plank);
  });
  it('按第 90 帧地貌复核两处浅湖、半环河、恶地、雪谷与庭园', () => {
    const data=gardenPixels();
    expect(data).toHaveLength(432*244*4);
    const color=(x:number,y:number)=>{
      const k=4*((301-y)*432+x-104);
      return { r:data[k]!,g:data[k+1]!,b:data[k+2]! };
    };
    for (const [x,y] of [[301,96],[260,230]] as const) {
      const c=color(x,y);
      expect(c.b).toBeGreaterThan(c.g);
      expect(c.g-c.r).toBeGreaterThan(34);
    }
    for (const [x,y] of [[397,154],[484,69]] as const) {
      const c=color(x,y);
      expect(c.b-c.r).toBeGreaterThan(49);
    }
    for (const [x,y] of [[209,198],[121,164]] as const) {
      const c=color(x,y);
      expect(c.r-c.b).toBeGreaterThan(110);
    }
    expect(color(277,161).b).toBeGreaterThan(211);
    expect(color(114,214).g).toBeLessThan(80);
    expect(color(319,180).r).toBeGreaterThan(color(319,180).g);
    expect(color(330,194).g).toBeGreaterThan(color(330,194).r);
    expect(color(310,145).r).toBeGreaterThan(color(310,145).g);
    expect(data.every((value,i)=>i%4!==3 || value===255)).toBe(true);
  });
});

it('T-TPL-C263-6 完整 192 帧，前后空场、纸页、剪辑和退场逐帧同序', () => {
  const p = defaultParams(defs, { locale: 'en' });
  const win = transitionWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration),
    (CUT - SEG.inEnd) / (SEG.outStart - SEG.inEnd));
  expect(win.duration * 60).toBeCloseTo(191, 10);
  expect(win.cutTime * 60).toBeCloseTo(96, 10);
  for (let i = 0; i < 192; ++i) {
    const f = refFrameAt(i / 60, win, SEG);
    expect(f).toBeCloseTo(i, 9);
    expect(atlas(f, 1).visible).toBe(i >= 16 && i <= 183);
  }
  expect(atlas(50.25, 1).opacity).toBe(0);
  expect(atlas(51, 1).opacity).toBeCloseTo(.055);
  expect(atlas(90, 1)).toMatchObject({ pageX: 319.5, pageY: 179.5, plank: 239 });
  expect(atlas(170, 1).pageX).toBeGreaterThan(atlas(90, 1).pageX);
  expect(atlas(183, 1).dx).toBe(-632);
});

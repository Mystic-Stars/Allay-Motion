import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { frameCount, frameTime, subframeTimes } from '../../packages/engine/src/frames';
import { titleInk } from '../../packages/templates/skill-sockets/src/letters';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { bounce, CUES, letterPose, meter, pose, SEG } from '../../packages/templates/skill-sockets/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/skill-sockets/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C125-1 角色横身后转正，洞壁晚入早退', () => {
  expect(pose(13)).toMatchObject({roll:91,height:99});
  expect(pose(21).spread).toBe(57);
  expect(pose(78).roll).toBe(0);
  expect([5,6,9,24,376,379].map(f=>[pose(f).cave,pose(f).fade])).toEqual([[0,0],[0,1],[0,1],[1,1],[0,.25],[0,0]]);
});
it('T-TPL-C125-2 两条引线、标签和充能各有起点', () => {
  const sample=(f:number,i:number)=>meter(f,i,2,100,82);
  expect(sample(48,0).line).toBeGreaterThan(.8);
  expect(sample(48,1).line).toBe(0);
  expect(sample(48,0).label).toBeGreaterThan(0);
  expect(sample(48,0).panel).toBe(0);
  expect(sample(76,0).amount).toBeGreaterThan(0);
  expect(sample(85,1).amount).toBe(0);
  expect(sample(280,0).amount).toBeCloseTo(.82);
  expect(sample(280,1).amount).toBeLessThan(1);
  expect(sample(300,1).amount).toBe(1);
  expect(meter(300,1,2,0,100).amount).toBe(0);
});
it('T-TPL-C125-3 重点技能对调时图标与皮肤保持不变',()=>{
  const [a,b]=manifest.presets!.map(p=>applyPreset(manifest.params!,p,{locale:'en'}));
  expect(a).toMatchObject({active:2,charge:100,secondary:82,skin:{source:'default',model:'wide'},ability1:'SHIELD',ability2:'ABILITY'});
  expect(b).toEqual({...a,active:1});
  expect(meter(300,0,1,100,82).amount).toBe(1);
});
it('T-TPL-C125-4 字母错时越过基线，音画事件随窗口伸缩',()=>{
  expect(bounce(29,0)).toBe(-6);
  expect(bounce(29,5)).toBe(97);
  expect(bounce(55,5)).toBe(0);
  for(const fps of [24,30,60]){
    const win=overlayWindows(fps,.63,2.5,.8);
    for(const frame of CUES)expect(refFrameAt(timeAtRef(frame,win,SEG),win,SEG)).toBeCloseTo(frame,8);
  }
});

it('T-TPL-C125-5 默认 389 帧逐帧对应，f378 保留亮部，末尾不另加帧', () => {
  const d = refDurations(SEG);
  expect(SEG).toEqual({ inStart: 1, inEnd: 90, outStart: 365, outEnd: 387 });
  for (const locale of ['zh-CN', 'en'] as const) {
    const params = applyPreset(manifest.params!, manifest.presets![0]!, { locale });
    expect(params).toMatchObject({ ...d, lighting: 1 });
  }
  const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
  expect(frameCount(win.duration, 60)).toBe(389);
  for (let i = 388; i >= 0; i--) {
    const t = frameTime(i, 60, win.duration);
    const f = refFrameAt(t, win, SEG);
    expect(f).toBeCloseTo(i, 10);
    expect(timeAtRef(i, win, SEG)).toBeCloseTo(t, 10);
    expect(pose(f).fade > 0).toBe(i >= 6 && i <= 378);
  }
  for (const i of [0, 5, 6, 378, 379, 388]) {
    for (const t of subframeTimes(i / 60, 8, 360, 60, win.duration)) {
      expect(pose(refFrameAt(t, win, SEG)).fade > 0).toBe(i === 6 || i === 378);
    }
  }
  expect(pose(378).cave).toBe(0);
  expect(pose(378).fade).toBeCloseTo(.15, 9);
  expect(pose(13).roomScale).toBeGreaterThan(pose(13).scale);
  expect(pose(230).roomScale).toBe(pose(230).scale);
});

it('T-TPL-C125-6 标题六次起跳、左右引线和实际亮段分别对齐', () => {
  for (let i = 0; i < 6; i++) {
    const first = 22 + 3 * i;
    expect(letterPose(first - 1, i, 6).scale).toBe(0);
    expect(letterPose(first, i, 6).scale).toBeGreaterThan(0);
  }
  expect(letterPose(55, 14, 15).scale).toBe(1);
  for (const [side, first] of [[0, 29], [1, 54]] as const) {
    expect(meter(first - 1, side, 2, 100, 82).line).toBe(0);
    expect(meter(first, side, 2, 100, 82).line).toBeGreaterThan(0);
  }
  for (const [f, side, pixels] of [[76,0,7],[145,0,53],[230,0,105],[280,0,130],
    [88,1,2],[145,1,49],[230,1,112],[280,1,147]] as const) {
    const scale = pose(f).scale * (side ? 197 / 209 : 1);
    expect(Math.abs(scale * meter(f, side, 2, 100, 82).fillPixels - pixels)).toBeLessThanOrEqual(1);
  }
});

it('T-TPL-C125-7 加厚只取当前字形的墨迹，不覆盖原字形或改写中文', () => {
  const ink = { width: 2, height: 2, data: Uint8Array.of(1, 0, 0, 0) };
  expect(titleInk(ink, '字')).toBe(ink);
  const pixel = titleInk(ink, 'A');
  expect(pixel.width).toBe(5);
  expect(pixel.data.reduce((sum, x) => sum + x, 0)).toBe(16);
  expect(ink.data).toEqual(Uint8Array.of(1, 0, 0, 0));
});

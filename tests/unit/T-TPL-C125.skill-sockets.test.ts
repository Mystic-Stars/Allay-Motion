import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { bounce, CUES, meter, pose, SEG } from '../../packages/templates/skill-sockets/src/layout';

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

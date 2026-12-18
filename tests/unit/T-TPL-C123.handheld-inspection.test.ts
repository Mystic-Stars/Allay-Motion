import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { CUES, exposure, letterScale, pose, SEG } from '../../packages/templates/handheld-inspection/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/handheld-inspection/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C123-1 角色转向时双脚分开，腕部保留相对抬角', () => {
  expect(pose(18).head).toBe(60);
  expect(pose(103).turn).toBe(9);
  expect(pose(180)).toMatchObject({head:24, turn:15, x:345, stride:20, wrist:21});
  expect(Math.round(pose(180).y)).toBe(335);
  expect(pose(39,50).wrist-pose(39).wrist).toBe(18);
});
it('T-TPL-C123-2 粗手臂默认皮肤和三叉戟，标线先于逐字放大', () => {
  const values = applyPreset(manifest.params!,manifest.presets![0]!,{locale:'zh-CN'});
  expect(values).toMatchObject({skin:{source:'default',model:'wide'},held:'minecraft:trident',title:'ITEM',subtitle:'NAME'});
  expect(pose(89).line).toBe(0);
  expect(pose(90).line).toBe(.18);
  expect(letterScale(exposure(111),0)).toBe(0);
  expect(letterScale(exposure(112),0)).toBe(.4);
  expect(letterScale(exposure(150),3)).toBe(1);
});
it('T-TPL-C123-3 近手检物只改变握持角度', () => {
  const [a,b] = manifest.presets!.map(p=>applyPreset(manifest.params!,p,{locale:'en'}));
  expect(b).toEqual({...a,liftAngle:50});
});
it('T-TPL-C123-4 同帧回取、分段拉伸与首末透明', () => {
  expect([8,9,294,295].map(f=>pose(f).show)).toEqual([false,true,true,false]);
  expect([8,9,12,13,17,18,21,22].map(exposure)).toEqual([5,9,9,13,13,18,18,22]);
  for (const fps of [24,30,60]) {
    const win=overlayWindows(fps,.51,4.3,.72);
    for(const event of CUES)for(const frame of [event-1,event,event+1]){
      const at=timeAtRef(frame,win,SEG);
      expect(refFrameAt(at,win,SEG)).toBeCloseTo(frame,9);
      expect(pose(refFrameAt(at,win,SEG))).toEqual(pose(frame));
    }
  }
});

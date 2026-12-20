import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/arena-swing/src/index';
import { expect, it } from 'vitest';
import { applyPreset, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { CUES, inspect, SEG, swing } from '../../packages/templates/arena-swing/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/arena-swing/manifest.json', import.meta.url),'utf8')));

it('T-TPL-C149-5 两个预设均创建三人两件模型，武器随手臂倒序回取',async()=>{
  const resolve=createRequire(new URL('../../packages/engine/package.json',import.meta.url)).resolve;
  const THREE=(await import(pathToFileURL(resolve('three')).href)) as SetupContext['THREE'];
  const poses: number[][]=[];
  for(const preset of manifest.presets!) {
    const params=applyPreset(manifest.params!,preset,{locale:'en'});
    const scene=new THREE.Scene();
    const skins: unknown[]=[],models: InstanceType<typeof THREE.Group>[]=[];
    const post = { enabled: true };
    const inst=await template.setup({THREE,scene,stage:{width:640,height:360,fps:60},params,
      post: () => post,
      audio:{cue(){}},text:{rasterize:()=>({width:2,height:2,data:new Uint8Array(4).fill(1)})},
      resources:{
        player:async(skin:unknown)=>{skins.push(skin);return {object:new THREE.Group(),setPose(){}};},
        item:async()=>({single(opts:unknown){expect(opts).toMatchObject({view:'model'});const model=new THREE.Group();models.push(model);return model;}}),
      },
    } as unknown as SetupContext);
    expect(skins).toEqual([null,null,null]);
    expect(models).toHaveLength(2);
    const sample=(f:number)=>{
      inst.update(f/60);
      return models[0]!.localToWorld(new THREE.Vector3()).toArray();
    };
    expect(inst.duration * 60).toBeCloseTo(126);
    if (params.sweep === 72) {
      sample(79);
      for (const [index, x, y] of [[0, 156, 34], [1, 558, 73]] as const) {
        const grip = models[index]!.parent!;
        const placed = scene.children[0]!.children[index + 1]!;
        const hand = placed.children[0]!.children[1]!.children[0]!;
        const wrist = hand.localToWorld(new THREE.Vector3());
        expect(grip.position.distanceTo(wrist)).toBeLessThan(1e-8);
        const end = grip.localToWorld(new THREE.Vector3(1.075, 0, 0));
        expect(end.x + 320).toBeCloseTo(x);
        expect(180 - end.y).toBeCloseTo(y);
      }
    }
    const mid=sample(80);
    sample(35);
    expect(sample(80)).toEqual(mid);
    poses.push(mid);
    // 参考片末格时武器已出画，根节点到输出时间轴的终点才隐藏。
    inst.update(inst.duration);
    expect(scene.children[0]!.visible).toBe(false);
    expect(post.enabled).toBe(false);
    expect(sample(80)).toEqual(mid);
    expect(post.enabled).toBe(true);
    inst.dispose?.();
  }
  expect(poses[0]).not.toEqual(poses[1]);
});

it('T-TPL-C149-1 先出现前景，再从两侧入镜，标题在两肩后方亮起', () => {
  expect(inspect(8).front).toMatchObject({x:150,y:169,unit:18.3});
  expect(inspect(27).left.x).toBeLessThan(0);
  expect(inspect(25).right.x).toBeGreaterThan(640);
  expect(inspect(33).title).toBe(0);
  expect(inspect(53).title).toBeCloseTo(.9);
  expect(inspect(79)).toMatchObject({width:464,front:{x:314},left:{x:191},right:{x:459}});
  expect(inspect(118).front.y).toBe(1);
});

it('T-TPL-C149-2 挥剑的抬角和握姿同时定格，人物仍跟随镜头', () => {
  expect(swing(75).lift).toBeLessThan(swing(76).lift);
  expect(swing(76)).toEqual(swing(86));
  expect(swing(87).lift).toBeGreaterThan(swing(86).lift);
  expect(swing(76,44,.32)).toEqual(swing(95,44,.32));
  expect(swing(96,44,.32)).not.toEqual(swing(95,44,.32));
  expect(inspect(86).front.unit).toBeLessThan(inspect(76).front.unit);
});

it('T-TPL-C149-3 两个预设只改变挥动角和定格时长，左右武器独立', () => {
  const [a,b] = manifest.presets!.map(p=>applyPreset(manifest.params!,p,{locale:'en'}));
  expect(a).toMatchObject({...refDurations(SEG),solidBackdrop:false,title:'text',prop:'minecraft:diamond_sword',lance:'minecraft:trident',sweep:72,freeze:.18});
  expect(b).toEqual({...a,sweep:44,freeze:.32});
  expect(swing(80,44,.32).lift).toBe(117);
});

it('T-TPL-C149-4 原片 127 帧，音效事件变速后仍能乱序回取', () => {
  const d=refDurations(SEG);
  expect((d.inDuration+d.hold+d.outDuration)*60 + 1).toBeCloseTo(127);
  for (const fps of [24,30,60]) {
    const win=overlayWindows(fps,.63,2.2,.45);
    for (const at of CUES) for (const f of [at-1,at,at+1]) {
      const t=timeAtRef(f,win,SEG);
      expect(refFrameAt(t,win,SEG)).toBeCloseTo(f,9);
      const first=inspect(f);
      inspect(125-f);
      expect(inspect(f)).toEqual(first);
    }
  }
});

it('T-TPL-C149-6 边框独立扩张，镜头纵向拖影和透明边缘各自对齐', () => {
  expect(inspect(6).wipe).toBe(324);
  expect(inspect(53).sword).toMatchObject({ x: 102, y: 62 });
  expect(inspect(53).fork).toMatchObject({ x: 592, y: 51 });
  expect(inspect(96)).toMatchObject({ rise: 0, expand: 0, streak: 0 });
  expect(inspect(103)).toMatchObject({ rise: 14.5, expand: 3.3 });
  expect(inspect(118)).toMatchObject({ streak: 43, exit: 352 });
  expect(inspect(122).exit).toBe(213);
  expect(inspect(125).exit).toBeLessThan(-142);
});

it('T-TPL-C149-7 入场抬起亮带，拉远时收臂，起跳再收紧，拖回近景位置不变', () => {
  expect(inspect(22)).toMatchObject({ visor: -1.59, spread: 22 });
  expect(inspect(49).title).toBeCloseTo(.58);
  expect(inspect(79)).toMatchObject({ visor: -1.22, front: { x: 314, y: 222 } });
  expect(inspect(96).spread).toBe(17);
  expect(inspect(120).spread).toBe(6);
  expect(inspect(22).visor).toBeCloseTo(-1.59);
  expect(inspect(125).exit).toBeLessThan(-142);
});

it('T-TPL-C149-8 R4 校准：标题收窄、白化受限，主角和右翼保持可见姿态', () => {
  expect(inspect(79).width * .94).toBeCloseTo(436.16, 2);
  expect(inspect(79).height * .94).toBeCloseTo(146.64, 2);
  expect(Math.min(.86, inspect(79).white)).toBe(.86);
  expect(inspect(79).front).toMatchObject({ x: 314, y: 222 });
  expect(inspect(79).right).toMatchObject({ x: 459, y: 118 });
});

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/folding-screen-portrait/src/index';
import { paper } from '../../packages/templates/folding-screen-portrait/src/paper';
import { expect, it, vi } from 'vitest';
import { applyPreset, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { CUES, inspect, matOpacity, pose, SEG, vertical } from '../../packages/templates/folding-screen-portrait/src/layout';

const manifest=TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/folding-screen-portrait/manifest.json',import.meta.url),'utf8')));

async function mount(params: SetupContext['params']) {
  const resolve=createRequire(new URL('../../packages/engine/package.json',import.meta.url)).resolve;
  const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
  const scene = new THREE.Scene();
  const calls: string[] = [], poses: unknown[] = [];
  const opacity: number[] = [], blur: number[] = [];
  const portrait = {
    object: new THREE.Group(), scene: new THREE.Scene(),
    setOpacity(value: number) { opacity.push(value); },
    setEffects(effects: { blur: number }) { blur.push(effects.blur); },
  };
  const texture = new THREE.DataTexture(new Uint8Array(8 * 4 * 4), 8, 4);
  const player = vi.fn(async () => ({ object: new THREE.Group(), setPose(p: unknown) { poses.push(p); } }));
  const inst = await template.setup({
    THREE, scene, stage: { width: 640, height: 360, fps: 60 }, params,
    audio: { cue() {} }, compositions: { create: () => portrait },
    text: {
      create: () => ({ object: new THREE.Group(), width: 20, height: 7, setOpacity() {} }),
      rasterize: () => ({ width: 4, height: 3, data: new Uint8Array(12).fill(1) }),
    },
    resources: {
      player,
      texture: async (id: string) => { calls.push(id); return texture; },
    },
  } as unknown as SetupContext);
  return { THREE, scene, inst, player, calls, poses, opacity, blur, texture };
}

it('T-TPL-C259-6 两个预设默认使用玩家和金头盔，空图不读资源，换图按框比例居中裁切',async()=>{
  for(const [i,preset] of manifest.presets!.entries()) {
    const params=applyPreset(manifest.params!,preset,{locale:'en'});
    const picture = i ? 'fixture:photo' : '';
    const { THREE, scene, inst, player, calls, poses, opacity, blur, texture } = await mount({ ...params, picture });
    expect(player).toHaveBeenCalledWith(null, expect.objectContaining({ armor: { head: 'gold' } }));
    expect(calls).toEqual(i?[picture]:[]);
    const crops:number[]=[];
    scene.traverse(o=>{
      if(o instanceof THREE.Mesh && o.material instanceof THREE.ShaderMaterial && o.material.uniforms.loaded?.value){
        crops.push(o.material.uniforms.deltaUv!.value.x);
      }
    });
    expect(crops).toHaveLength(i ? 1 : 0);
    if (i) expect(crops[0]).toBeCloseTo(190 / 134 / 2, 14);
    for(const frame of [128,60,128])inst.update(frame/60);
    expect(poses[0]).toEqual(poses[2]);
    expect(poses[0]).toMatchObject({bodyYaw:pose(128,Number(params.foldAngle)).yaw});
    expect(Math.ceil(inst.duration*60-1e-6)+1).toBe(300);
    inst.update(10/60);
    expect(opacity.at(-1)).toBeCloseTo(.32);
    expect(blur.at(-1)).toBeCloseTo(3.5);
    inst.update(60/60);
    expect(opacity.at(-1)).toBe(1);
    expect(blur.at(-1)).toBe(0);
    inst.update(175/60);
    expect(poses.at(-1)).toMatchObject({parts:{rightArm:{y:76},leftArm:{y:-7}}});
    inst.update(291/60);
    expect(scene.children[0]!.visible).toBe(true);
    inst.update(292/60);
    expect(scene.children[0]!.visible).toBe(false);
    inst.update(299/60);
    expect(scene.children[0]!.visible).toBe(false);
    inst.dispose?.();texture.dispose();
  }
});

it.each([
  [true, 'minecraft:golden_helmet', 'gold'],
  [false, 'minecraft:golden_helmet', null],
  [true, 'minecraft:iron_chestplate', null],
  [true, 'minecraft:stick', null],
  [true, 'minecraft:turtle_helmet', 'turtle_scute'],
] as const)('T-TPL-C259-7 显示头盔=%s、物品=%s 时帽檐投影跟随头部装备', async (helmet, helmetItem, head) => {
  const params = applyPreset(manifest.params!, { params: { helmet, helmetItem } });
  const { THREE, scene, inst, player, texture } = await mount(params);
  try {
    expect(player).toHaveBeenCalledWith(null, expect.objectContaining({ armor: head ? { head } : {} }));
    const sheets: InstanceType<typeof THREE.ShaderMaterial>[] = [];
    scene.traverse(o => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.ShaderMaterial && o.material.fragmentShader === paper) {
        sheets.push(o.material);
      }
    });
    expect(sheets).toHaveLength(1);
    const { uniforms } = sheets[0]!;
    for (const frame of [175, 10, 60]) {
      inst.update(frame / 60);
      expect(uniforms.hasHelmet?.value).toBe(head !== null);
      expect(uniforms.alpha?.value).toBeCloseTo(pose(frame).alpha);
      expect(uniforms.lean?.value).toBeCloseTo(pose(frame).lean);
    }
  } finally {
    inst.dispose?.();
    texture.dispose();
  }
});

it('T-TPL-C259-1 外圆先展开，内圆与人物和信息栏留足读帧',()=>{
  expect([1,2,5,10,17,36,60,265,285,291,292].map(f=>inspect(f).aperture))
    .toEqual([0,2.2,47.8,190.2,316.2,462.7,507.5,432.3,196,4.5,0]);
  expect([10,35,60,175,285].map(f=>inspect(f).radius)).toEqual([63.2,135.1,142.5,144.8,92.6]);
  for(const f of [60,116,175,235]) {
    expect(inspect(f)).toMatchObject({heading:1,note:1,tag:1,picture:1});
    expect(pose(f).alpha).toBe(1);
  }
  expect(inspect(15).line).toBe(0);
  expect(inspect(16).line).toBe(10);
  expect(inspect(25).outline).toBeGreaterThan(0);
  expect(inspect(30)).toMatchObject({line:149,photoOffset:22});
  expect(inspect(260)).toMatchObject({heading:0,line:51,photoOffset:9});
  expect(inspect(267).picture).toBeCloseTo(.11);
  expect(inspect(269).picture).toBe(0);
  expect(inspect(275).outline).toBeGreaterThan(0);
  expect(inspect(276).outline).toBe(0);
});

it('T-TPL-C259-2 短日文竖排，长名或英文保持横排',()=>{
  expect(['ソラ','渡川','旅の人','旅の使者','A','Chuan','旅B',''].map(vertical)).toEqual([true,true,true,false,false,false,false,false]);
});

it('T-TPL-C259-3 浅角预设只改变转身角，不改变手臂和图片空槽',()=>{
  const [a,b]=manifest.presets!.map(p=>applyPreset(manifest.params!,p,{locale:'en'}));
  expect(a).toMatchObject({...refDurations(SEG),picture:'',name:'ルート',font:{family:'minecraft:default'},helmet:true,skin:{source:'default',model:'wide'},foldAngle:22,solidBackdrop:false});
  expect(b).toEqual({...a,foldAngle:10});
  const shallow = pose(128, 10);
  expect(shallow.yaw - pose(128).yaw).toBeCloseTo(12, 12);
  expect(shallow).toEqual({...pose(128),yaw:shallow.yaw});
});

it('T-TPL-C259-4 三个帧率下，声画事件可逆且跳帧不改变手势',()=>{
  for(const fps of [24,30,60]) {
    const win=overlayWindows(fps,.65,2.7,.81);
    for(const cue of [...CUES, 25, 60, 116, 175, 260, 291])for(const f of [cue-1,cue,cue+1]){
      expect(refFrameAt(timeAtRef(f,win,SEG),win,SEG)).toBeCloseTo(f,9);
      const first=pose(f);
      pose(299-f);
      expect(pose(f)).toEqual(first);
    }
  }
});

it('T-TPL-C259-5 先伸左臂，再双手举到头侧，腰向两边摆动',()=>{
  expect(pose(60)).toMatchObject({rightArm:{x:-8},leftArm:{x:-101,y:-38}});
  expect(pose(128)).toMatchObject({rightArm:{x:-141},leftArm:{x:-140}});
  expect(pose(143).lean).toBe(-4);
  expect(pose(175).lean).toBe(10);
  expect(pose(270).leftArm.x).toBe(-51);
});

it('T-TPL-C259-8 无图底纸单独退场，圆幕、脚底与抬臂倒拖时按原帧恢复', () => {
  expect([21, 33, 60, 248, 260, 269, 60].map(matOpacity)).toEqual([0, .88, 1, .96, .68, 0, 1]);
  expect(inspect(260).aperture).toBeCloseTo(458.9);
  expect(inspect(289).aperture).toBe(72);
  expect(inspect(290).aperture).toBeCloseTo(32.8);
  expect(pose(60).yaw).toBe(-11);
  expect(pose(128)).toMatchObject({ x: 177, foot: 280 });
  expect(pose(175).rightArm).toMatchObject({ x: -140, y: 76, z: 5 });
  expect(pose(287).alpha).toBeCloseTo(.51);
});

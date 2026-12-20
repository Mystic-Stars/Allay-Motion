import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { frameCount, frameTime, subframeTimes } from '../../packages/engine/src/frames';
import type { ParamValues, SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/standard-bearing-party/src/index';
import { expect, it } from 'vitest';
import { applyPreset, defaultParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { arrival, CUES, formation, helmetY, plumes, SEG, smoke } from '../../packages/templates/standard-bearing-party/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/standard-bearing-party/manifest.json',import.meta.url),'utf8')));

const defaults = defaultParams(manifest.params!, { locale: 'en' });

async function mount(params: ParamValues, fps = 60) {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
  const scene = new THREE.Scene();
  const models: InstanceType<typeof THREE.Group>[] = [];
  const skins: unknown[] = [];
  const charm = new THREE.Group();
  const cues: number[] = [];
  const labels: { object: InstanceType<typeof THREE.Group>; opacity: number }[] = [];
  const effects: { fragment: string; uniforms: Parameters<SetupContext['post']>[1]; enabled: boolean }[] = [];
  const post: SetupContext['post'] = (fragment, uniforms) => {
    const result = { fragment, uniforms, enabled: true };
    effects.push(result);
    return result;
  };
  const inst = await template.setup({
    THREE, scene, params, post, stage: { width: 640, height: 360, aspect: 16 / 9, pixelScale: 1, fps },
    audio: { cue: (_id: string, t: number) => cues.push(t) },
    text: {
      create() {
        const label = { object: new THREE.Group(), opacity: 1 };
        labels.push(label);
        return { object: label.object, width: 20, height: 7, setOpacity(a: number) { label.opacity = a; } };
      },
    },
    compositions: { create: () => ({
      scene: new THREE.Scene(), object: new THREE.Group(), setEffects() {}, dispose() {},
    }) },
    resources: {
      player: async (skin: unknown, opts: unknown) => {
        const armor = { head: 'diamond', chest: 'diamond', legs: 'diamond', feet: 'diamond' };
        expect(opts).toEqual({ optional: true, armor: params.armor ? armor : {} });
        const object = new THREE.Group();
        models.push(object);
        skins.push(skin);
        return { object, setPose() {} };
      },
      item: async (id: string) => {
        expect(id).toBe(params.charm);
        return { single(opts: unknown) { expect(opts).toEqual({ view: 'model' }); return charm; } };
      },
    },
  } as unknown as SetupContext);
  expect(scene.children).toHaveLength(1);
  const root = scene.children[0]!;
  const figures = models.map(m => m.parent!);
  const planes: { node: InstanceType<typeof THREE.Mesh>; material: InstanceType<typeof THREE.ShaderMaterial> }[] = [];
  root.traverse(node => {
    if (node instanceof THREE.Mesh && node.material instanceof THREE.ShaderMaterial) {
      planes.push({ node, material: node.material });
    }
  });
  const icons = planes.filter(p => p.material.uniforms.fade);
  expect(icons).toHaveLength(figures.length);
  const mask = planes.find(m => m.material.depthWrite)!;
  const feather = planes.filter(p => p.material.uniforms.feather?.value === 1);
  if (params.solidBackdrop) {
    expect(feather).toHaveLength(1);
    expect(feather[0]!.material.uniforms.plume).toBe(mask.material.uniforms.plume);
    expect(feather[0]!.material.depthTest).toBe(false);
    expect(effects).toHaveLength(0);
  } else {
    expect(feather).toHaveLength(0);
    expect(effects).toHaveLength(1);
    for (const name of ['plume', 'size', 'closing', 'enter', 'leave']) {
      expect(effects[0]!.uniforms![name]).toBeDefined();
      expect(effects[0]!.uniforms![name]).toBe(mask.material.uniforms[name]);
    }
    expect(effects[0]!.fragment).toContain('return texture(sceneColor,uv)*a;');
  }
  const back = planes.find(m => m.material.uniforms.front?.value === 0)!;
  const front = planes.find(m => m.material.uniforms.front?.value === 1)!;
  expect(mask.material.colorWrite).toBe(params.solidBackdrop);
  expect(back.material.uniforms.glow?.value).toEqual(new THREE.Color(String(params.glow)));
  expect(front.material.uniforms.frame).toBe(back.material.uniforms.frame);
  expect(front.material.uniforms.glow).toBe(back.material.uniforms.glow);
  for (const figure of figures) {
    expect(figure.position.z).toBeGreaterThan(back.node.position.z);
    expect(figure.position.z).toBeLessThan(front.node.position.z);
  }
  function take(t: number) {
    inst.update(t);
    return {
      postEnabled: effects[0]?.enabled,
      visible: root.visible,
      frame: back.material.uniforms.frame!.value as number,
      plumes: (mask.material.uniforms.plume!.value as InstanceType<typeof THREE.Vector4>).toArray(),
      helmets: Array.from(back.material.uniforms.helmets!.value as Float32Array),
      enter: mask.material.uniforms.enter!.value as number,
      leave: mask.material.uniforms.leave!.value as number,
      figures: figures.map(g => ({ visible: g.visible, position: g.position.toArray() })),
      icons: icons.map(({ node, material }) => ({
        visible: node.visible, fade: material.uniforms.fade!.value as number, angle: material.uniforms.angle!.value as number,
      })),
      labels: labels.map(l => [l.object.parent!.position.y, l.opacity]),
      charm: charm.getWorldPosition(new THREE.Vector3()),
    };
  }
  return { inst, figures, skins, charm, cues, take };
}

it('T-TPL-C176-6 两个预设均为 303 帧，队员、手持物、逆光与文字随时间轴回拖复原', async () => {
  for (const preset of manifest.presets!) {
    const params = applyPreset(manifest.params!, preset, { locale: 'en' });
    const skin2 = { source: 'user', id: 'a'.repeat(64), model: 'slim' } as const;
    const { inst, figures, skins, charm, cues, take } = await mount({ ...params, skin2 });
    expect(frameCount(inst.duration, 60)).toBe(303);
    expect(inst.duration).toBeCloseTo(302 / 60, 12);
    expect(inst.cutTime).toBeNull();
    expect(skins).toHaveLength(Number(params.count));
    expect(skins[0]).toBeNull();
    expect(skins[1]).toEqual(skin2);
    expect(charm.parent).toBe(figures[1]);
    const seats = formation(Number(params.count), Number(params.leader));
    expect(figures.map(g => [g.position.x + 320, g.position.z])).toEqual(seats.map(s => [s.x, s.z]));
    const at = (f: number) => take(frameTime(f, 60, inst.duration));
    const frames = Array.from({ length: 303 }, (_, f) => at(f));
    for (let f = 302; f >= 0; f--) {
      const state = at(f);
      expect(state).toEqual(frames[f]);
      expect(state.frame).toBeCloseTo(f, 9);
      expect(state.visible).toBe(f > 0 && f < 302);
      if (state.visible) {
        expect(state.figures.map(g => g.visible)).toEqual(seats.map(s => f >= 50 + s.delay));
        expect(state.icons.map(icon => icon.visible)).toEqual(seats.map(s => f < 63 + s.delay));
      }
    }
    for (const t of [0, inst.duration]) {
      for (const sub of subframeTimes(t, 16, 360, 60, inst.duration)) expect(take(sub).visible).toBe(false);
    }
    const middle = at(151);
    expect(320 + middle.charm.x).toBeCloseTo(seats[1]!.x - 42);
    expect(180 - middle.charm.y).toBeCloseTo(213);
    expect(at(227).figures).toEqual(middle.figures);
    expect(at(76).figures.filter(g => g.visible)).toHaveLength(Math.min(4, seats.length));
    expect(at(52).figures.filter(g => g.visible)).toHaveLength(1);
    expect(cues).toHaveLength(CUES.length);
    CUES.forEach((f, i) => expect(cues[i]).toBeCloseTo(f / 60, 10));
    inst.dispose?.();
  }
});

it('T-TPL-C176-1 切换队长保留每人的栏位和入场延迟，只把指定的人提到前景',()=>{
  const first=formation(5,1), last=formation(5,5);
  expect(first.map(r=>r.x)).toEqual([92,206,320,434,548]);
  expect(first.map(r=>r.delay)).toEqual([0,11,16,24,30]);
  expect(last.map(r=>[r.x,r.delay])).toEqual(first.map(r=>[r.x,r.delay]));
  expect(last.map(r=>r.z)).toEqual([0,0,0,0,32]);
  expect(first.map(r=>r.z)).toEqual([32,0,0,0,0]);
});

it('T-TPL-C176-2 最小队伍只生成两位成员，六人时保持栏间空隙',()=>{
  expect(formation(2,6).map(r=>[r.index,r.leader])).toEqual([[0,false],[1,true]]);
  const six=formation(6,1);
  expect(six[1]!.x-six[0]!.x-six[0]!.width).toBe(10);
  expect(six[5]!.x+six[5]!.width/2).toBe(600);
});

it('T-TPL-C176-3 默认按实片五人穿戴钻石甲，双人预设只改人数和队长',()=>{
  const [a,b]=manifest.presets!.map(p=>applyPreset(manifest.params!,p,{locale:'en'}));
  expect(a).toMatchObject({...refDurations(SEG),count:5,leader:1,armor:true,solidBackdrop:false});
  expect(b).toEqual({...a,count:2,leader:2});
  for (let i=1;i<=6;i++) expect(a![`skin${i}`]).toEqual({source:'default',model:'wide'});
});

it('T-TPL-C176-4 三段分界、烟幕和提示音对齐零起始帧号，调时后也可回取事件前后帧', async () => {
  expect(SEG).toEqual({ inStart: 1, inEnd: 120, outStart: 230, outEnd: 301 });
  expect(manifest.timeline!.segments.map(s => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
  expect(defaults).toMatchObject({ inDuration: 120 / 60, hold: 110 / 60, outDuration: 72 / 60 });
  const normal = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
  expect(frameCount(normal.duration, 60)).toBe(303);
  for (let f = 0; f <= 302; f++) {
    const t = frameTime(f, 60, normal.duration);
    expect(timeAtRef(f, normal, SEG)).toBeCloseTo(t, 10);
    expect(refFrameAt(t, normal, SEG)).toBeCloseTo(f, 9);
  }
  expect(CUES).toEqual([7, 42, 61, 257, 284]);
  expect(smoke(0).enter).toBeLessThan(0);
  expect(smoke(1).enter).toBeGreaterThan(0);
  expect(smoke(2).enter).toBeGreaterThan(smoke(1).enter);
  expect(smoke(120)).toEqual({ enter: 533, leave: -35 });
  expect(smoke(252).leave).toBe(123);

  const timing = { inDuration: .56, hold: 2.2, outDuration: .75 };
  const win = overlayWindows(30, timing.inDuration, timing.hold, timing.outDuration);
  const { inst, cues, take } = await mount({ ...defaults, ...timing, solidBackdrop: true, armor: false }, 30);
  expect(inst.duration).toBeCloseTo(win.duration, 10);
  for (const event of [...CUES, 50, 76, 120, 151, 227, 230, 236, 252, 268, 283, 295]) {
    for (const f of [event - 1, event, event + 1]) {
      const t = timeAtRef(f, win, SEG);
      const state = take(t);
      expect(state.frame).toBeCloseTo(f, 9);
      expect(state.enter).toBeCloseTo(smoke(f).enter, 8);
      expect(state.leave).toBeCloseTo(smoke(f).leave, 8);
      take(inst.duration);
      take(0);
      expect(take(t)).toEqual(state);
    }
  }
  expect(cues).toHaveLength(CUES.length);
  CUES.forEach((f, i) => expect(cues[i]).toBeCloseTo(timeAtRef(f, win, SEG), 10));
  for (const edge of [0, inst.duration]) {
    for (const t of subframeTimes(edge, 16, 360, 30, inst.duration)) expect(take(t).visible).toBe(false);
  }
  inst.dispose?.();
});

it('T-TPL-C176-5 头盔顶边和加号交替，最后一栏晚三十帧',()=>{
  expect([52,56,60,64,80,92].map(f=>109+arrival(f,0).dy)).toEqual([267,209,175,155,117,109]);
  expect(arrival(61 - 1e-12, 11)).toEqual(arrival(61, 11));
  expect(arrival(60.99, 11).show).toBe(false);
  expect(arrival(61.5, 11).dy).toBe(185);
  expect(arrival(78,30)).toMatchObject({show:false,icon:1});
  expect(arrival(82,30)).toEqual(arrival(52,0));
  expect(arrival(126,30)).toMatchObject({dy:0,icon:0,role:1,name:1});
});

it('T-TPL-C176-7 皮肤、姓名和职业按实际队形开放，双人仍可选队长和第二席手持物', () => {
  const rule = (key: string) => manifest.params!.find(d => d.key === key)!.visibleWhen;
  const sizes = [2, 3, 4, 5, 6];
  for (let seat = 1; seat <= 6; seat++) {
    const active = sizes.filter(count => formation(count, 6).length >= seat);
    const when = seat <= 2 ? undefined : { key: 'count', in: active };
    for (const field of ['skin', 'name', 'role']) expect(rule(`${field}${seat}`)).toEqual(when);
  }
  expect(rule('leader')).toBeUndefined();
  expect(rule('charm')).toBeUndefined();
  expect(rule('backdropColor')).toEqual({ key: 'solidBackdrop', equals: true });
});

it('T-TPL-C176-8 三处烟沿分别起动，最后十二帧仍有逐渐淡去的顶光', async () => {
  expect(plumes(7)).toMatchObject({ bottom: 120, left: 0, right: 0 });
  expect(plumes(12)).toMatchObject({ left: 10, right: 0 });
  expect(plumes(14).right).toBe(16);
  expect(plumes(235).bottom).toBe(27);
  expect(plumes(252).bottom).toBe(164);
  expect(plumes(254).left).toBeGreaterThan(0);
  for (let f = 290; f < 302; f++) expect(plumes(f).fill).toBeGreaterThan(plumes(f + 1).fill);
  const { inst, take } = await mount(defaults);
  expect(take(12 / 60).postEnabled).toBe(true);
  expect(take(151 / 60).postEnabled).toBe(false);
  expect(take(290 / 60).postEnabled).toBe(true);
  expect(take(302 / 60).postEnabled).toBe(false);
  expect(take(151 / 60).helmets).toEqual([108, 108, 107, 105, 108, 0]);
  expect(take(52 / 60).helmets).toEqual([helmetY(0) + 158, 500, 500, 500, 500, 0]);
  expect(take(290 / 60).plumes[3]).toBeGreaterThan(.6);
  expect(take(302 / 60).visible).toBe(false);
  inst.dispose?.();
});

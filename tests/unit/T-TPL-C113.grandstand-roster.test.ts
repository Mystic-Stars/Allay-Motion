import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { frameCount, frameTime, subframeTimes } from '../../packages/engine/src/frames';
import {
  applyPreset, defaultParams, sanitizeParams, TemplateManifestSchema, type PlayerPose, type SetupContext,
} from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/grandstand-roster/src/index';
import { CUES, SEG, shot, slot } from '../../packages/templates/grandstand-roster/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/grandstand-roster/manifest.json', import.meta.url), 'utf8')));
const defaults = defaultParams(manifest.params!, { locale: 'en' });

it('T-TPL-C113-1 九人离相机的距离不同，最前一人比两翼高', () => {
  expect(slot(190,4,9)).toMatchObject({x:348,height:134,z:52});
  expect(slot(190,0,9).x).toBe(129);
  expect(slot(190,8,9).x).toBe(537);
  expect(slot(190,4,9).y + slot(190,4,9).height/2).toBe(270);
});
it('T-TPL-C113-2 变更人数时队员按列站立，无空位和非有限坐标',()=>{
  for(let n=1;n<=12;n++){
    const row=Array.from({length:n},(_,i)=>slot(190,i,n));
    for(const [i,m] of row.entries()){
      expect(m.x).toBeGreaterThan(i?row[i-1]!.x:0);
      expect(m.x+m.height/4).toBeLessThan(640);
      expect(m.visible).toBe(true);
    }
  }
});
it('T-TPL-C113-3 全席预设只改人数，十二个皮肤和姓名槽均可替换',()=>{
  const [a,b]=manifest.presets!.map(v=>applyPreset(manifest.params!,v,{locale:'en'}));
  expect(a).toMatchObject({team:'X IMPOSTERS',memberCount:9,name12:'',skin12:{source:'default',model:'wide'}});
  expect(b).toEqual({...a,memberCount:12});
});
it('T-TPL-C113-4 字幕写完后剪影才显色，烟雾在结尾包围画面',()=>{
  expect(shot(50)).toMatchObject({title:1,subtitle:1,color:0});
  expect(shot(66).color).toBeCloseTo(.28);
  expect(shot(80).color).toBe(1);
  expect([197,205,219,220,221].map(f=>shot(f).smoke)).toEqual([0,.34,.98,.995,1]);
  expect([0,1,2,55,110,165,218,219,220,221].map(f=>shot(f).opacity)).toEqual([0,.244,.497,1,1,1,.55,.32,.2,0]);
});

it('T-TPL-C113-5 皮肤和姓名随队员数成对收起，缩编后仍保留末席内容', () => {
  const defs = manifest.params!;
  const rule = (key: string) => defs.find(d => d.key === key)!.visibleWhen;
  const sizes = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  for (const seat of sizes) {
    const when = seat === 1 ? undefined : { key: 'memberCount', in: sizes.slice(seat - 1) };
    expect(rule(`skin${seat}`)).toEqual(when);
    expect(rule(`name${seat}`)).toEqual(when);
  }
  const last = { name12: '末席', skin12: { source: 'default', model: 'slim' } };
  const solo = sanitizeParams(defs, { memberCount: 1, ...last });
  expect(sanitizeParams(defs, { ...solo, memberCount: 12 })).toMatchObject(last);
});

it('T-TPL-C113-6 首尾均计帧，默认逐帧对齐，变速后分段与提示音仍能回取', () => {
  expect(SEG).toEqual({ inStart: 1, inEnd: 80, outStart: 197, outEnd: 220 });
  expect(manifest.defaultOutput?.fps).toBe(60);
  expect(defaults).toMatchObject({ inDuration: 80 / 60, hold: 117 / 60, outDuration: 24 / 60 });
  expect(defaults).toMatchObject(refDurations(SEG));
  const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
  expect(win.duration).toBeCloseTo(221 / 60, 12);
  expect(frameCount(win.duration, 60)).toBe(222);
  for (let f = 0; f <= 221; f++) {
    const t = frameTime(f, 60, win.duration);
    expect(timeAtRef(f, win, SEG)).toBeCloseTo(t, 12);
    expect(refFrameAt(t, win, SEG)).toBeCloseTo(f, 10);
  }
  const adjusted = overlayWindows(30, 1.3, 2.5, .7);
  expect(timeAtRef(1, adjusted, SEG)).toBeCloseTo(1 / 30, 12);
  expect(timeAtRef(80, adjusted, SEG)).toBeCloseTo(1.3, 12);
  expect(timeAtRef(197, adjusted, SEG)).toBeCloseTo(3.8, 12);
  expect(timeAtRef(220, adjusted, SEG)).toBeCloseTo(4.5 - 1 / 30, 12);
  expect(CUES).toEqual([7, 49, 75, 197]);
  for (const event of [...CUES, 38, 46, 66, 80, 110, 165, 205, 218]) {
    for (const f of [event - 1, event, event + 1]) {
      expect(refFrameAt(timeAtRef(f, adjusted, SEG), adjusted, SEG)).toBeCloseTo(f, 10);
    }
  }
});

it('T-TPL-C113-7 三画幅首尾子帧隐藏整场，回拖可复现队员、标题和烟幕', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
  type Actor = { object: InstanceType<typeof THREE.Group>; pose: PlayerPose };
  type Uniforms = Record<string, { value: unknown }>;
  for (const [width, height] of [[1920, 1080], [1080, 1920], [1080, 1080]] as const) {
    const scene = new THREE.Scene();
    const players: Actor[] = [];
    const cues: number[] = [];
    const post = { enabled: true };
    let uniforms: Uniforms = {};
    const instance = await template.setup({
      THREE, scene, params: defaults, stage: { width, height, aspect: width / height, fps: 60, pixelScale: 1 },
      resources: {
        player() {
          const player: Actor = { object: new THREE.Group(), pose: {} };
          players.push(player);
          return { object: player.object, setPose(pose: PlayerPose) { player.pose = pose; } };
        },
      },
      audio: { cue: (_id: string, time: number) => cues.push(time) },
      random: () => ({ range: (lo: number, hi: number) => (lo + hi) / 2 }),
      text: { rasterize: () => ({ width: 2, height: 2, data: new Uint8Array([1, 0, 1, 1]) }) },
      post(_shader: string, values: Uniforms) { uniforms = values; return post; },
    } as unknown as SetupContext);
    expect(instance.cutTime).toBeNull();
    expect(instance.duration).toBeCloseTo(221 / 60, 12);
    expect(frameCount(instance.duration, 60)).toBe(222);
    expect(cues).toHaveLength(CUES.length);
    CUES.forEach((f, i) => expect(cues[i]).toBeCloseTo(f / 60, 12));
    expect(players).toHaveLength(9);
    const root = scene.children[0]!;
    const title = root.children.find(o => o.children.length === String(defaults.team).length)!;
    const caption = root.children.find(o => o.children.length === String(defaults.caption).length)!;
    const shade = root.children.find(o => o instanceof THREE.Mesh &&
      o.material instanceof THREE.ShaderMaterial && o.material.depthFunc === THREE.GreaterDepth)!;
    if (!(shade instanceof THREE.Mesh) || !(shade.material instanceof THREE.ShaderMaterial)) throw new Error('缺少人物剪影层');
    const shadowUniforms: Uniforms = shade.material.uniforms;
    function take(f: number) {
      instance.update(frameTime(f, 60, instance.duration));
      scene.updateMatrixWorld(true);
      expect(uniforms.frame!.value).toBeCloseTo(f, 10);
      return {
        visible: root.visible, post: post.enabled, opacity: uniforms.opacity!.value, smoke: uniforms.smoke!.value,
        shade: shade.visible, amount: shadowUniforms.amount!.value,
        actors: players.map(({ object, pose }) => [object.parent!.visible, object.matrixWorld.toArray(), pose]),
        lines: [title, caption].map(line => line.children.map(g => [g.visible, g.matrixWorld.toArray()])),
      };
    }
    const events = [...CUES, 4, 8, 13, 38, 46, 56, 66, 80, 205];
    const frames = [...new Set([1, 2, 110, 165, 218, 219, 220, ...events.flatMap(f => [f - 1, f, f + 1])])].sort((a, b) => a - b);
    const forward = frames.map(f => {
      const state = take(f);
      expect(state.visible).toBe(true);
      expect(state.post).toBe(f < 13 || f > 197);
      expect(state.opacity).toBeCloseTo(shot(f).opacity, 10);
      expect(state.smoke).toBeCloseTo(shot(f).smoke, 10);
      expect(state.shade).toBe(f < 80);
      expect(state.amount).toBeCloseTo(1 - shot(f).color, 10);
      expect(title.children[0]!.visible).toBe(f > 4);
      expect(caption.children[0]!.visible).toBe(f > 8);
      if (f === 37) expect(title.children.at(-1)!.scale.x).toBeLessThan(1);
      if (f >= 38) expect(title.children.at(-1)!.scale.x).toBeCloseTo(1, 10);
      if (f === 45) expect(caption.children.at(-1)!.scale.x).toBeLessThan(1);
      if (f >= 46) expect(caption.children.at(-1)!.scale.x).toBeCloseTo(1, 10);
      if (f === 55 || f === 110 || f === 165) {
        const bounds = new THREE.Box3().setFromObject(title);
        expect((bounds.max.x - bounds.min.x) / root.scale.x).toBeCloseTo(shot(f).titleWidth, 8);
        expect(caption.position.y).toBe(-127);
        for (const [i, { object }] of players.entries()) {
          const at = slot(f, i, 9);
          expect(object.parent!.visible).toBe(true);
          expect(object.parent!.position.x).toBeCloseTo(at.x - 320, 8);
          expect(object.parent!.position.y).toBeCloseTo(180 - at.y - at.height / 2, 8);
        }
      }
      return state;
    });
    for (const t of [instance.duration, 0]) {
      for (const sample of [t, ...subframeTimes(t, 16, 360, 60, instance.duration)]) {
        instance.update(sample);
        expect(scene.children.every(child => !child.visible)).toBe(true);
        expect(post.enabled).toBe(false);
      }
    }
    for (let i = frames.length - 1; i >= 0; i--) expect(take(frames[i]!)).toEqual(forward[i]);
    instance.dispose?.();
  }
});

it('T-TPL-C113-8 九人交替弹入，近景展开之前保持分开的头部，末帧薄烟单独保留', () => {
  const seats = (f: number) => Array.from({ length: 9 }, (_, i) => slot(f, i, 9));
  expect(defaults.stageLights).toBe(true);
  expect(seats(10).filter(m => m.visible).map(m => m.x)).toEqual([272, 296, 320, 343]);
  expect(seats(25).filter(m => m.visible).map(m => m.x)).toEqual([255, 272, 296, 320, 343, 364, 386]);
  for (const [i, f] of [27, 18, 9, 1, 1, 5, 13, 22, 31].entries()) {
    expect(slot(f - 1, i, 9).visible).toBe(false);
    expect(slot(f, i, 9).visible).toBe(true);
    expect(slot(f + 4, i, 9).height).toBeGreaterThan(slot(f + 10, i, 9).height);
  }
  expect([30, 31, 32].map(f => seats(f).filter(m => m.visible).length)).toEqual([8, 9, 9]);
  expect([3, 4, 5].map(f => shot(f).aperture)).toEqual([316, 350, 372]);
  expect([205, 211, 220].map(f => shot(f).smokeAge)).toEqual([7.5, 13.7, 23]);
  expect(shot(220).opacity).toBeGreaterThan(0);
  expect(shot(221).opacity).toBe(0);
});

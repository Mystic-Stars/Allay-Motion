import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { frameCount, frameTime, subframeTimes } from '../../packages/engine/src/frames';
import { applyPreset, defaultParams, TemplateManifestSchema, type PlayerOptions, type SetupContext } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/armor-fit-check/src/index';
import { CUES, KEYS, letter, pose, SEG, wearable } from '../../packages/templates/armor-fit-check/src/layout';

const manifest=TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/armor-fit-check/manifest.json',import.meta.url),'utf8')));
const defaults = defaultParams(manifest.params!, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));

it('T-TPL-C267-1 装备按槽位识别，染色只传给皮革',()=>{
  expect(wearable('minecraft:netherite_helmet','head','#FFFFFF')).toBe('netherite');
  expect(wearable('minecraft:leather_leggings','legs','#CB48BA')).toEqual({material:'leather',color:'#CB48BA'});
  expect(wearable('minecraft:elytra','chest','#FFFFFF')).toBe('elytra');
  expect(wearable('minecraft:diamond_boots','head','#FFFFFF')).toBeUndefined();
  expect(wearable('minecraft:apple','legs','#FFFFFF')).toBeUndefined();
});
it('T-TPL-C267-2 先出现字牌和格子，再右移、露出玩家和粉色底',()=>{
  expect(letter(19,0,0).opacity).toBe(0);
  expect(letter(22,0,0).opacity).toBeCloseTo(.2);
  expect([15,20,22,30].map(f=>pose(f).bottom)).toEqual([122,139,156,230]);
  expect(letter(30,0,0).opacity).toBe(1);
  expect(letter(28,0,1).opacity).toBe(0);
  expect(letter(50,0,1).drop).toBe(8);
  expect(letter(69,0,1).drop).toBe(0);
  expect(pose(120).borderShift).toBeCloseTo(2.4);
  expect(pose(150).slotShift).toBeCloseTo(-1.4);
  expect([78,82,90,110].map(f=>pose(f).spread)).toEqual([7,26,34,36]);
  expect([78,82,86,90].map(f=>pose(f).reveal)).toEqual([302,216,154,129]);
  expect([89,90,95,110,118].map(f=>pose(f).base)).toEqual([0,4,96,216,223]);
});
it('T-TPL-C267-3 上半护具预设不更改其他参数',()=>{
  const [a,b]=manifest.presets!.map(p=>applyPreset(manifest.params!,p,{locale:'en'}));
  expect(a).toEqual(defaults);
  expect(a).toMatchObject({
    layers: 4, title: 'Exclusive', subtitle: 'Armor Set',
    helm: 'minecraft:netherite_helmet', chest: 'minecraft:netherite_chestplate',
    legs: 'minecraft:leather_leggings', feet: 'minecraft:netherite_boots',
  });
  expect(b).toEqual({...a,layers:2});
});
it('T-TPL-C267-4 默认 f0–239 逐帧对时，调时后分界和事件前后仍可回取', () => {
  expect(manifest.defaultOutput?.fps).toBe(60);
  expect(SEG).toEqual({ inStart: 1, inEnd: 75, outStart: 200, outEnd: 238 });
  expect(defaults).toMatchObject({ inDuration: 75 / 60, hold: 125 / 60, outDuration: 39 / 60 });
  expect(defaults).toMatchObject(refDurations(SEG));
  expect(frameCount(win.duration, 60)).toBe(240);
  expect(win.duration).toBeCloseTo(239 / 60, 12);
  for (let f = 0; f < 240; f++) {
    const t = frameTime(f, 60, win.duration);
    expect(timeAtRef(f, win, SEG)).toBeCloseTo(t, 12);
    expect(refFrameAt(t, win, SEG)).toBeCloseTo(f, 9);
  }
  const changed = overlayWindows(24, .4, 2.7, .36);
  for (const event of [...CUES, 12, 14, 19, 22, 28, 34, 75, 77, 90, 100, 200, 237]) {
    for (const f of [event - 1, event, event + 1]) {
      expect(refFrameAt(timeAtRef(f, changed, SEG), changed, SEG)).toBeCloseTo(f, 8);
    }
  }
});

it('T-TPL-C267-5 装备按头到脚逐层开放，零层保留玩家，单层皮盔也能染色', () => {
  const rule = (key: string) => manifest.params!.find(d => d.key === key)!.visibleWhen;
  for (const [index, key] of KEYS.entries()) {
    expect(rule(key)).toEqual({ key: 'layers', in: [1, 2, 3, 4].slice(index) });
  }
  expect(rule('skin')).toBeUndefined();
  expect(rule('layers')).toBeUndefined();
  expect(wearable('minecraft:leather_helmet', 'head', '#CB48BA')).toEqual({ material: 'leather', color: '#CB48BA' });
  for (const key of ['dye', 'sound', 'sound2', 'sound3', 'sound4', 'volume']) {
    expect(rule(key), key).toEqual({ key: 'layers', not: 0 });
  }
});

it('T-TPL-C267-6 退出波浪向下推进，f237、238 粉色背板仍露出下沿', () => {
  expect([0, 7, 8, 237, 238, 239].map(f => pose(f).visible)).toEqual([false, false, true, true, true, false]);
  expect([205, 210, 220, 230, 237, 238].map(f => pose(f).cut)).toEqual([50, 68, 125, 221, 253, 255]);
  expect(pose(238.5).visible).toBe(false);
});

it('T-TPL-C267-7 公开入口按帧显露护具、两行字与人物，回拖后保持遮罩和首尾透明', async () => {
  const { resolve } = createRequire(new URL('../../packages/engine/package.json', import.meta.url));
  const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
  const scene = new THREE.Scene();
  const player = new THREE.Group();
  const metal = new THREE.Group();
  const fittings: PlayerOptions[] = [];
  const icons: InstanceType<typeof THREE.Group>[] = [];
  const cues: number[] = [];
  function icon() {
    const object = new THREE.Group();
    icons.push(object);
    return object;
  }
  const instance = await template.setup({
    THREE, scene, params: defaults, stage: { width: 640, height: 360, aspect: 16 / 9, fps: 60 },
    audio: { cue: (_id: string, t: number) => cues.push(t) },
    text: { rasterize: () => ({ width: 1, height: 1, data: Uint8Array.of(1) }) },
    resources: {
      player: (_skin: unknown, opts: PlayerOptions) => {
        fittings.push(opts);
        return { object: !opts.hideBody ? player : opts.armor?.chest ? metal : icon() };
      },
      item: () => ({ single: icon }),
    },
  } as unknown as SetupContext);
  try {
    expect(frameCount(instance.duration, 60)).toBe(240);
    expect(instance.cutTime).toBeNull();
    expect(CUES).toEqual([10, 25, 55, 220]);
    expect(cues).toHaveLength(CUES.length);
    cues.forEach((t, i) => expect(t).toBeCloseTo(CUES[i]! / 60, 12));
    expect(icons).toHaveLength(4);
    expect(fittings).toEqual([
      { hideBody: true, armor: { head: 'netherite' }, pose: { bodyYaw: 44 } },
      { armor: { legs: { material: 'leather', color: '#CB48BA' } }, pose: { bodyYaw: 39 } },
      { hideBody: true, armor: { head: 'netherite', chest: 'netherite', feet: 'netherite' }, pose: { bodyYaw: 39 } },
    ]);
    expect(metal.parent).toBe(player.parent);
    expect(metal.scale.toArray()).toEqual([100, 100, 100]);
    expect(metal.scale.toArray()).toEqual(player.scale.toArray());
    expect(icons[0]!.scale.x).toBe(46);
    expect(icons[1]!.scale.x).toBe(45);
    const slots = icons.map(obj => obj.parent!);
    const panel = slots[0]!.parent!;
    const stand = player.parent!;
    const card = stand.parent!;
    const root = card.parent!;
    const mask = (key: string) => root.children.find(node =>
      node instanceof THREE.Mesh && node.material instanceof THREE.ShaderMaterial && key in node.material.uniforms,
    ) as InstanceType<typeof THREE.Mesh>;
    const wipe = mask('reveal');
    const reveal = (wipe.material as InstanceType<typeof THREE.ShaderMaterial>).uniforms.reveal!;
    const exit = (mask('cut').material as InstanceType<typeof THREE.ShaderMaterial>).uniforms;
    const back = card.getObjectByProperty('renderOrder', -99)!;
    const lines = card.children.filter(node => node.position.z === 170);
    expect(lines).toHaveLength(2);
    const opacity = lines.map(line => {
      const glyph = line.children[0]!.children[0] as InstanceType<typeof THREE.Mesh>;
      return (glyph.material as InstanceType<typeof THREE.ShaderMaterial>).uniforms.uOpacity!;
    });
    function stateAt(t: number) {
      instance.update(t);
      return {
        visible: root.visible, panel: panel.visible, x: panel.position.x,
        back: back.visible, cut: exit.cut!.value, frame: exit.frame!.value,
        slots: slots.map(slot => slot.visible), scales: slots.map(slot => slot.scale.x),
        title: opacity.map(u => u.value), player: stand.visible, wipe: wipe.visible, reveal: reveal.value,
      };
    }
    const sample = (f: number) => stateAt(frameTime(f, 60, instance.duration));
    expect(sample(11).panel).toBe(false);
    expect(sample(12).panel).toBe(true);
    for (const [i, [start, end]] of ([[22, 32], [14, 25], [25, 35], [34, 44]] as const).entries()) {
      expect(sample(start).slots[i]).toBe(false);
      expect(sample(start + 1).slots[i]).toBe(true);
      expect(sample(end - 1).scales[i]).toBeLessThan(1);
      expect(sample(end).scales[i]).toBe(1);
    }
    expect(stateAt(14.5 / 60).scales[1]).toBeCloseTo(.5 / 11, 10);
    expect(sample(19).title).toEqual([0, 0]);
    expect(sample(20).title[0]).toBeGreaterThan(0);
    expect(sample(28).title[1]).toBe(0);
    expect(sample(29).title[1]).toBeGreaterThan(0);
    expect(sample(60)).toMatchObject({ scales: [1, 1, 1, 1], title: [1, 1], player: false });
    expect(sample(76)).toMatchObject({ player: false, wipe: false });
    expect(sample(77)).toMatchObject({ player: true, wipe: true, reveal: 320 });
    expect(sample(78).reveal).toBeCloseTo(302);
    expect(sample(99).wipe).toBe(true);
    expect(sample(100).wipe).toBe(false);
    expect(sample(89).back).toBe(false);
    expect(sample(90).back).toBe(true);
    for (const f of [237, 238]) {
      const state = sample(f);
      // 以场景中的背板变换回算实色下沿，扣除着色器预留的 7 个单位阴影。
      const edge = back.localToWorld(new THREE.Vector3(0, -.5 + 7 / back.scale.y, 0));
      const bottom = 180 - edge.y;
      expect(Math.round(bottom)).toBe(257);
      expect(bottom - state.cut).toBeGreaterThan(2);
    }
    for (let f = 0; f < 240; f++) {
      const before = sample(f);
      expect(before.visible).toBe(f >= 8 && f <= 238);
      expect(before.frame).toBe(f);
      sample(f < 120 ? 239 : 0);
      expect(stateAt(timeAtRef(f, win, SEG)), `回拖至 f${f}`).toEqual(before);
    }
    for (const t of [0, instance.duration]) {
      for (const sub of subframeTimes(t, 16, 360, 60, instance.duration)) {
        instance.update(sub);
        expect(root.visible).toBe(false);
      }
    }
  } finally {
    instance.dispose?.();
  }
});

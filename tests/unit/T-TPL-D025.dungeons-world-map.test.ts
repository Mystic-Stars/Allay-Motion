// D025。按公开入口载入假资源，核实路程、镜头、三画幅、资源降级以及定向重放。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  applyPreset, defaultParams, sanitizeParams, TemplateManifestSchema, type ParamValues, type SetupContext, type TextureAnimation,
} from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/dungeons-world-map/src/index';
import { journey, locationAt, nearest, parseLocations, worldSize } from '../../packages/templates/dungeons-world-map/src/route';
import { mapLayout, project, stationAt, travelAt, travelTiming, viewAt } from '../../packages/templates/dungeons-world-map/src/layout';
import { joinAt } from '../../packages/templates/dungeons-world-map/src/railway';
import { outpostScale, placeStops } from '../../packages/templates/dungeons-world-map/src/stations';
import { randomParamSets } from '../engine/random-params';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/dungeons-world-map/manifest.json', import.meta.url), 'utf8',
)));
const defs = manifest.params!;
const defaults = defaultParams(defs, { locale: 'zh-CN' });
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
const stages = [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }];

async function mount(changes: ParamValues, stage = stages[0]!, missing = false) {
  const params = { ...defaults, ...changes };
  const scene = new THREE.Scene();
  const image = new THREE.DataTexture(new Uint8Array(8 * 4 * 4), 8, 4);
  const release = vi.spyOn(image, 'dispose');
  const texture = vi.fn(async () => missing ? null : image);
  const animation = vi.fn((): TextureAnimation | null => params.mapImage === 'demo:animated' ? {
    frameWidth: 4, frameHeight: 4, frameCount: 2, repeat: [0.5, 1], interpolate: true,
    offset: (i: number) => [i * 0.5, 0],
    frameAt: (t: number) => ({ index: Math.floor(t * 2) % 2, next: 1 - Math.floor(t * 2) % 2, mix: 0.25 }),
  } : null);
  const single = vi.fn(() => new THREE.Group());
  const item = vi.fn(async () => missing ? null : { kind: 'item', single });
  const outpost = { object: new THREE.Group(), setOpacity: vi.fn(), commit: vi.fn(), dispose: vi.fn() };
  const structure = vi.fn(async () => missing ? null : { size: [8, 3, 5], mesh: () => outpost });
  const cue = vi.fn<SetupContext['audio']['cue']>();
  const create = vi.fn(({ text, size }: { text: string; size: number }) => ({
    object: new THREE.Group(), width: [...text].length * size * 7, height: size * 10, setOpacity: vi.fn(),
  }));
  const instance = await template.setup({
    THREE, scene, params, stage: { ...stage, fps: 60, pixelScale: 1, aspect: stage.width / stage.height },
    resources: { texture, item, structure, animation }, text: { create }, audio: { cue },
  } as unknown as SetupContext);
  const root = scene.children[0]!;
  const sheet = root.children[0]!;
  if (!(sheet instanceof THREE.Mesh) || !(sheet.material instanceof THREE.ShaderMaterial)) throw new Error('缺少地图图面');
  const uniforms = sheet.material.uniforms;
  function sample(t: number) {
    instance.update(t);
    scene.updateMatrixWorld(true);
    const result: unknown[] = [];
    scene.traverse(node => {
      result.push(node.visible, node.matrixWorld.toArray());
      if (!(node instanceof THREE.Mesh)) return;
      if (node.material instanceof THREE.ShaderMaterial) {
        for (const key of Object.keys(node.material.uniforms)) {
          const value: unknown = node.material.uniforms[key]!.value;
          if (!(value instanceof THREE.Texture)) result.push(JSON.stringify(value));
        }
      }
      if (node.material instanceof THREE.MeshBasicMaterial) {
        result.push(Array.from(node.geometry.getAttribute('color').array));
      }
    });
    return result;
  }
  function dispose() {
    instance.dispose?.();
    expect(scene.children).toHaveLength(0);
    expect(release).not.toHaveBeenCalled();
    image.dispose();
  }
  return { instance, root, sheet, uniforms, params, item, single, cue, texture, structure, create, sample, dispose, outpost };
}

describe('T-TPL-D025 世界地图', () => {
  it('T-TPL-D025-1 二代专属转场的两种语言、全部预设、矿车图例和队友名字都可加载', async () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-world-map');
    expect(manifest.tags).toContain('dungeons');
    expect(manifest.category).toBe('transition');
    expect(defs.some(p => p.key === 'generation')).toBe(false);
    expect(manifest.timeline?.segments.map(s => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(manifest.presets!.map(p => p.key)).toEqual(expect.arrayContaining(['expedition', 'friend', 'force-unicode']));
    for (const locale of ['zh-CN', 'en'] as const) {
      for (const def of defs) expect(def.label).toHaveProperty(locale);
      for (const preset of manifest.presets!) {
        const values = applyPreset(defs, preset, { locale });
        expect(sanitizeParams(defs, values)).toEqual(values);
        const take = await mount(values);
        take.sample(take.instance.cutTime!);
        expect(take.item).toHaveBeenCalledWith(values.stationIcon, { optional: true });
        expect(take.single).toHaveBeenCalledWith({ view: 'gui' });
        if (values.friend) expect(take.create.mock.calls.map(([p]) => p.text)).toContain(values.friendName);
        if (preset.key === 'force-unicode') {
          for (const [p] of take.create.mock.calls) expect(p).toMatchObject({ font: { family: 'embedded:uniform' } });
        }
        take.dispose();
      }
    }
  });

  it('T-TPL-D025-2 跳过非法坐标，处理重复点、空路线、越界索引、中文标点和折返', () => {
    expect(parseLocations('，5,坏；0，a；-2,120,甲，乙\nNaN,2；Infinity,0；7,9,尾', 1)).toEqual([
      { x: 0, y: 100, name: '甲,乙' },
    ]);
    const size = worldSize(16 / 9);
    expect(size).toEqual({ width: 1920, height: 1080 });
    const empty = journey({}, size);
    expect(empty.length).toBe(0);
    expect(locationAt(empty, 0.5)).toEqual({ x: 960, y: 540 });
    const trip = journey({ route: '5,50\n5,50\n90,50', stations: '15,50,甲\n60,50,乙', target: 88 }, size);
    expect(trip.destination.name).toBe('乙');
    expect(trip.length).toBeCloseTo(1056);
    expect(locationAt(trip, 0.5).x).toBeCloseTo(624);
    expect(trip.distances.every((d, i) => !i || d > trip.distances[i - 1]!)).toBe(true);
    const reverse = [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 0, y: 0 }];
    expect(nearest(reverse, reverse[0]!).distance).toBe(0);
    expect(nearest(reverse, reverse[0]!, true).distance).toBe(6);
    expect(Math.hypot(joinAt(reverse, 1).x, joinAt(reverse, 1).y)).toBe(1);
    const direct = journey({ stations: '20,50,甲\n40,50,乙', target: 2 }, size);
    expect(direct.length).toBeCloseTo(384);
  });

  it('T-TPL-D025-3 按实际路程依次点灯，远离路线的站保持暗色，队友支路精确落点', () => {
    const size = worldSize(1);
    const trip = journey({ route: '0,50;100,50', stations: '70,50,B;20,50,A;5,90,C;100,50,D', target: 4 }, size);
    expect(trip.stops.map(p => p.name)).toEqual(['A', 'B', 'C', 'D']);
    const plan = travelTiming(60, defaults);
    const frame = travelAt(plan, (plan.travel.start + plan.travel.end) / 2);
    expect(trip.stops.map(s => stationAt(s.distance, trip, frame, s.destination).visited)).toEqual([true, false, false, false]);
    const cut = travelAt(plan, plan.cutTime);
    expect(trip.stops.map(s => stationAt(s.distance, trip, cut, s.destination).light)).toEqual([1, 1, 0, 1]);
    const friend = journey({ route: '0,50;100,50', friend: true, friendName: '青', friendX: 60, friendY: 25 }, size);
    expect(friend.destination).toMatchObject({ name: '青', friend: true, x: 1152, y: 480 });
    expect(locationAt(friend, 1)).toEqual({ x: 1152, y: 480 });
    expect(friend.length).toBeCloseTo(1152 + 480);
  });

  it('T-TPL-D025-4 三画幅的四角终点、重叠站名及超宽和超高图，实际投影保持在安全区', async () => {
    for (const stage of stages) {
      for (const ratio of [16 / 9, 1 / 40, 40]) {
        for (const coord of ['0,0', '100,0', '0,100', '100,100']) {
          const options = { ...defaults, scale: 1.6, margin: 0, stations: coord + ',甲;' + coord + ',乙', target: 2, anchor: 'bottomRight' };
          const trip = journey(options, worldSize(ratio));
          const layout = mapLayout(stage, options, trip, true);
          const plan = travelTiming(60, options);
          const view = viewAt(layout, travelAt(plan, plan.cutTime));
          const boxes = placeStops(layout, view, [292, 292], true);
          const last = boxes[1]!;
          expect(last.amount).toBe(1);
          expect(boxes[0]!.amount).toBe(0);
          expect(Math.abs(last.x) + last.half).toBeLessThanOrEqual(stage.width / 2);
          expect(last.y + last.above).toBeLessThanOrEqual(stage.height / 2);
          expect(last.y - last.below).toBeGreaterThanOrEqual(-stage.height / 2);
        }
      }
      const take = await mount({ showOutpost: true, anchor: 'topLeft' }, stage);
      const plan = travelTiming(60, take.params);
      const trip = journey(take.params, worldSize(16 / 9));
      const layout = mapLayout(stage, take.params, trip, false);
      const view = viewAt(layout, travelAt(plan, plan.cutTime));
      take.sample(plan.cutTime);
      const aim = project(view, trip.destination);
      const actual = take.outpost.object.localToWorld(new THREE.Vector3(4, 1.5, 2.5));
      expect(actual.x).toBeCloseTo(aim.x);
      expect(actual.y).toBeCloseTo(aim.y + 125 * layout.scale);
      expect(take.outpost.setOpacity).toHaveBeenLastCalledWith(1);
      expect(take.structure).toHaveBeenCalledWith(defaults.structure, { optional: true, shading: true });
      expect(outpostScale([1, 1024, 1])).toBeLessThan(0.18);
      take.dispose();
      expect(take.outpost.dispose).toHaveBeenCalledOnce();
    }
  });

  it('T-TPL-D025-5 图像透明或资源缺失仍有满屏纸背，动画取单帧比例，剪辑前后各留一帧', async () => {
    for (const stage of stages) {
      for (const id of ['demo:missing', 'demo:animated', 'demo:transparent']) {
        const missing = id === 'demo:missing';
        const take = await mount({ mapImage: id, showOutpost: true }, stage, missing);
        expect(take.texture).toHaveBeenCalledWith(id, { filter: 'linear', optional: true });
        expect(take.uniforms.uCustom!.value).toBe(!missing);
        const size = take.uniforms.uWorld!.value as InstanceType<typeof THREE.Vector2>;
        expect(size.x / size.y).toBeCloseTo(missing ? 16 / 9 : id === 'demo:animated' ? 1 : 2);
        if (missing) expect(take.single).not.toHaveBeenCalled();
        const cut = take.instance.cutTime!;
        for (const at of [cut - 1 / 60, cut, cut + 1 / 60]) {
          take.sample(at);
          expect(take.uniforms.uOpen!.value).toBe(1);
          expect(take.root.visible).toBe(true);
        }
        const bounds = new THREE.Box3().setFromObject(take.sheet);
        expect(bounds.max.x).toBeGreaterThan(stage.width / 2);
        expect(bounds.max.y).toBeGreaterThan(stage.height / 2);
        if (id === 'demo:animated') {
          expect(take.uniforms.uMix!.value).toBe(0.25);
          take.sample(0.6);
          expect(take.uniforms.uOff!.value).toMatchObject({ x: 0.5, y: 0 });
          take.sample(0.1);
          expect(take.uniforms.uOff!.value).toMatchObject({ x: 0, y: 0 });
        }
        take.dispose();
      }
    }
  });

  it('T-TPL-D025-6 声音与展开和到站同步，乱序重放的图面、轨道和站点状态一致', async () => {
    const take = await mount({ friend: true, showOutpost: true });
    const plan = travelTiming(60, defaults);
    expect(plan.cutTime).toBeCloseTo(4.328);
    expect(plan.duration).toBeCloseTo(5.76);
    const first = take.sample(2.66);
    for (const at of [0, 1 / 60, plan.duration - 1 / 60, plan.duration]) {
      take.sample(at);
      expect(take.root.visible).toBe(false);
    }
    take.sample(plan.cutTime);
    take.sample(0.17);
    expect(take.sample(2.66)).toEqual(first);
    expect(take.cue.mock.calls).toEqual([
      [defaults.panSound, plan.roll.start, { gain: defaults.volume }],
      [defaults.travelSound, plan.travel.end, { gain: defaults.travelVolume }],
    ]);
    take.dispose();
    const silent = await mount({ route: '', stations: '', panSound: null, travelVolume: 0 });
    silent.sample(2);
    expect(silent.structure).not.toHaveBeenCalled();
    expect(silent.cue).not.toHaveBeenCalled();
    silent.dispose();
  });

  it('T-TPL-D025-7 五十组固定随机参数、极值及三种帧率不超长，终点先于剪辑', () => {
    const min: ParamValues = {};
    const max: ParamValues = {};
    for (const def of defs) {
      if (def.type !== 'duration') continue;
      min[def.key] = def.min;
      max[def.key] = def.max;
    }
    for (const values of [min, max, ...randomParamSets(defs, 50, 250025)]) {
      const params = sanitizeParams(defs, values);
      for (const fps of [24, 30, 60]) {
        const plan = travelTiming(fps, params);
        const pad = 1 / fps;
        expect(plan.duration).toBeLessThanOrEqual(30);
        expect(plan.travel.end).toBeLessThan(plan.cutTime - pad);
        expect(travelAt(plan, pad).visible).toBe(false);
        expect(travelAt(plan, plan.duration - pad).visible).toBe(false);
        for (const t of [plan.cutTime - pad, plan.cutTime, plan.cutTime + pad]) {
          expect(travelAt(plan, t)).toMatchObject({ open: 1, show: 1, distance: 1 });
        }
      }
    }
  });
});

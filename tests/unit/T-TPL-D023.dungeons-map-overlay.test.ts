import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  applyPreset, defaultParams, sanitizeParams, TemplateManifestSchema,
  type ParamValues, type SetupContext, type TextOptions,
} from '../../packages/template-sdk/src/index';
import { randomParamSets } from '../engine/random-params';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/dungeons-map-overlay/src/index';
import { roundRectDistance } from '../../packages/templates/_lib/src/dungeons/mask';
import { cellAt, dungeonTiles, SIDE } from '../../packages/templates/dungeons-map-overlay/src/dungeon';
import { fogPixels, visibilityAt } from '../../packages/templates/dungeons-map-overlay/src/fog';
import { symbolPixels } from '../../packages/templates/dungeons-map-overlay/src/markers';
import {
  DEFAULT_ROUTE, mapLayout, mapView, parseMarkers, parseRoute, projectMarker, trace, walkAt, walker,
} from '../../packages/templates/dungeons-map-overlay/src/route';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/dungeons-map-overlay/manifest.json', import.meta.url), 'utf8',
)));
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
const stages = [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }];
const defs = manifest.params!;
const defaults = defaultParams(defs, { locale: 'zh-CN' });
const windows = (params: ParamValues, fps = 60) => overlayWindows(fps, Number(params.inDuration), Number(params.hold), Number(params.outDuration));

async function replay(params: ParamValues, stage = stages[0]!, missing = false) {
  const scene = new THREE.Scene();
  const reads: string[] = [];
  const cues: { id: string; t: number; gain: number }[] = [];
  const image = new THREE.DataTexture(new Uint8Array(4 * 16 * 10), 16, 10);
  let released = false;
  image.addEventListener('dispose', () => { released = true; });
  const ctx = {
    THREE, scene, stage: { ...stage, fps: 60 }, params,
    resources: {
      async texture(id: string, opts: unknown) {
        expect(opts).toEqual({ optional: true, filter: 'linear' });
        reads.push(id);
        return missing ? null : image;
      },
    },
    text: {
      create(opts: TextOptions) {
        const node = new THREE.Group();
        node.name = String(opts.text);
        return {
          object: node, width: node.name.length * opts.size * 6, height: opts.size * 9,
          setOpacity(a: number) { node.userData.alpha = a; },
        };
      },
    },
    audio: { cue(id: string, t: number, { gain }: { gain: number }) { cues.push({ id, t, gain }); } },
  };
  const instance = await template.setup(ctx as unknown as SetupContext);
  const mesh = scene.children.find((o) => o instanceof THREE.Mesh && o.material instanceof THREE.ShaderMaterial);
  if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.ShaderMaterial)) throw new Error('地图未创建');
  const material = mesh.material;
  let fieldDisposed = false;
  const field: unknown = material.uniforms.field!.value;
  if (!(field instanceof THREE.DataTexture)) throw new Error('缺少迷雾数据');
  field.addEventListener('dispose', () => { fieldDisposed = true; });
  function take(t: number) {
    instance.update(t);
    scene.updateMatrixWorld(true);
    const pose: number[][] = [];
    const visible: string[] = [];
    scene.traverseVisible((node) => {
      pose.push([...node.matrixWorld.elements, Number(node.userData.alpha ?? 1)]);
      if (node.name) visible.push(node.name);
      if (node instanceof THREE.Mesh) {
        if (node.material instanceof THREE.MeshBasicMaterial) pose.push([node.material.opacity]);
        for (const key of ['position', 'color']) {
          const attr = node.geometry.getAttribute(key);
          if (attr) pose.push(Array.from(attr.array));
        }
      }
    });
    const view: unknown = material.uniforms.view!.value;
    if (!(view instanceof THREE.Vector4)) throw new Error('视窗类型错误');
    return {
      on: mesh!.visible, pose, visible, view: view.toArray(), opacity: Number(material.uniforms.opacity!.value),
      phase: Number(material.uniforms.phase!.value), generated: Number(material.uniforms.generated!.value),
    };
  }
  return { instance, cues, reads, take, released: () => released, fieldDisposed: () => fieldDisposed };
}

describe('T-TPL-D023 关卡地图', () => {
  it('T-TPL-D023-1 双语清单、两代预设、强制 Unicode、百分比坐标及 16 个标记上限', () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-map-overlay');
    expect(manifest.tags?.[0]).toBe('dungeons');
    expect(manifest.category).toBe('overlay');
    expect(manifest.presets!.some((p) => p.key === 'force-unicode')).toBe(true);
    for (const field of [manifest.name, manifest.description, ...defs.map((d) => d.label), ...manifest.presets!.map((p) => p.name)]) {
      expect(field).toMatchObject({ 'zh-CN': expect.any(String), en: expect.any(String) });
    }
    for (const locale of ['zh-CN', 'en']) {
      const presets = manifest.presets!.map((p) => applyPreset(defs, p, { locale }));
      expect(new Set(presets.map((p) => p.generation))).toEqual(new Set(['1', '2']));
      for (const params of [defaultParams(defs, { locale }), ...presets]) {
        expect(sanitizeParams(defs, params)).toEqual(params);
        expect(parseMarkers(String(params.markers)).length).toBeGreaterThanOrEqual(3);
      }
    }
    expect(defaults.reveal).toBe(DEFAULT_ROUTE);
    expect(parseRoute('4，5;4,5\ninvalid\n-2,134\n,2')).toEqual([{ x: 4, y: 5 }, { x: 0, y: 100 }]);
    expect(parseRoute(Array.from({ length: 48 }, (_, i) => i + ',20').join('\n'))).toHaveLength(32);
    expect(parseMarkers('宝箱,23,86,秘密\n目标,0,0\n玩家,101,20\n坏,9,9\nchest,1,NaN').map((m) => m.kind)).toEqual(['chest', 'objective', 'player']);
    expect(parseMarkers('player,1,1\n'.repeat(19))).toHaveLength(16);
  });

  it('T-TPL-D023-2 按地图路程匀速行走，折返、交叉保留最早探索时间，单点和空路线有定义', () => {
    const square = { width: 100, height: 100 };
    const a = trace(parseRoute('0,50;80,50;80,70'), square);
    expect(a.length).toBe(100);
    expect(walker(a, 0.5, { x: 0, y: 0 })).toMatchObject({ x: 50, y: 50 });
    expect(walker(a, 1, { x: 0, y: 0 })).toMatchObject({ x: 80, y: 70 });
    const route = trace(parseRoute('0,50;100,50;50,50;50,0;50,100'), square);
    expect(visibilityAt(route, { x: 50, y: 50 }, 10).first).toBeCloseTo(40 / 300);
    expect(visibilityAt(route, { x: 50, y: 50 }, 10).nearest).toBeCloseTo(50 / 300);
    expect(visibilityAt(route, { x: 5, y: 5 }, 10).strength).toBe(0);
    const one = trace([{ x: 25, y: 75 }], square);
    expect(visibilityAt(one, { x: 25, y: 75 }, 10).strength).toBe(1);
    expect(visibilityAt(one, { x: 10, y: 75 }, 10).strength).toBe(0);
    expect(visibilityAt(trace([], square), { x: 10, y: 75 }, 10).strength).toBe(1);
  });

  it('T-TPL-D023-3 雾场逐点对照，包含重复交叉点、折线端点和边缘柔度', () => {
    const world = { width: 180, height: 100 };
    for (const line of ['0,0;100,100;5,100;100,0;0,0', '33,44', '']) {
      const route = trace(parseRoute(line), world);
      const { width, height, pixels } = fogPixels(route, world, 21, 90);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const point = { x: (x + 0.5) * world.width / width, y: (y + 0.5) * world.height / height };
          const f = visibilityAt(route, point, 21);
          const offset = 4 * (y * width + x);
          if (Math.abs(pixels[offset + 1]! / 255 - f.strength) > 1 / 255) throw new Error('可见度与路线不符');
          if (f.strength > 0 && Math.abs(pixels[offset]! / 255 - f.first) > 1 / 255) throw new Error('首次探索顺序错误');
        }
      }
    }
  });

  it('T-TPL-D023-4 三画幅自建地形、路线节点和图例可复现，边墙与种子影响拓扑', () => {
    for (const world of stages) {
      const route = trace(parseRoute(DEFAULT_ROUTE), world);
      const markers = parseMarkers(String(defaults.markers));
      const tiles = dungeonTiles(world, route, markers, 37);
      expect(Buffer.from(tiles).equals(Buffer.from(dungeonTiles(world, route, markers, 37)))).toBe(true);
      expect(Buffer.from(tiles).equals(Buffer.from(dungeonTiles(world, route, markers, 68)))).toBe(false);
      expect(tiles.some((v, i) => i % 4 === 1 && v !== 0)).toBe(true);
      for (const node of route.nodes) {
        const c = cellAt(node, world);
        expect(tiles[(c.j * SIDE + c.i) * 4]).toBeGreaterThan(0);
      }
    }
    for (const kind of ['objective', 'chest', 'player'] as const) {
      const pixels = symbolPixels(kind, 72);
      expect(pixels[3]).toBe(0);
      expect(pixels.some((v, i) => i % 4 === 3 && v > 0)).toBe(true);
    }
  });

  it('T-TPL-D023-5 小地图与全屏坐标同源，四角、圆边和原图比例均受约束', () => {
    for (const stage of stages) {
      for (const generation of ['1', '2']) {
        for (const ratio of [0.4, 1, 16 / 9, 3.2]) {
          const layout = mapLayout(stage, { ...defaults, generation, round: 1 }, ratio);
          const { world, block } = layout;
          expect(layout.mini).toBe(generation === '2');
          expect(world.width / world.height).toBeCloseTo(ratio);
          expect(block.x(0)).toBeGreaterThanOrEqual(-stage.width / 2 - 1e-6);
          expect(block.y(block.height)).toBeGreaterThanOrEqual(-stage.height / 2 - 1e-6);
          const focus = { x: world.width * 0.5, y: world.height * 0.5 };
          const view = mapView(layout, focus);
          expect(projectMarker(layout, view, focus, 48).x).toBeCloseTo(block.width / 2);
          for (const x of [0, world.width]) {
            for (const y of [0, world.height]) {
              const p = projectMarker(layout, mapView(layout, { x, y }), { x, y }, 48);
              const { width: w, height: h } = block;
              expect(roundRectDistance(p.x - w / 2, p.y - h / 2, w / 2, h / 2, layout.corner)).toBeLessThanOrEqual(-24);
            }
          }
        }
      }
    }
  });

  it('T-TPL-D023-6 三段端点、固定种子 50 组合法参数与首末进度有界', () => {
    const max = manifest.timeline!.segments.map(({ param }) => {
      const d = defs.find((def) => def.key === param);
      if (d?.type !== 'duration') throw new Error(param);
      return d.max;
    });
    expect(max).toEqual([3, 24, 3]);
    for (const raw of randomParamSets(defs, 50, 23023)) {
      const params = sanitizeParams(defs, raw);
      const win = windows(params);
      expect(win.duration).toBeLessThanOrEqual(30);
      expect(walkAt(win.in.end, win)).toBe(0);
      expect(walkAt(win.out.start, win)).toBe(1);
      const layout = mapLayout(stages[0]!, params);
      expect(layout.zoom).toBeGreaterThan(0);
      expect(layout.radius).toBeGreaterThan(0);
    }
  });

  it('T-TPL-D023-7 入口重放：自定义图、遮罩、标记和开图声，三画幅的首末余量与缺图降级', async () => {
    const params: ParamValues = { ...defaults, mapImage: 'custom:map', chestIcon: 'custom:cache', generation: '2' };
    const win = windows(params);
    const r = await replay(params);
    expect(r.instance.cutTime).toBeNull();
    expect(r.reads).toEqual(['custom:map', 'custom:cache']);
    expect(r.cues).toEqual([{ id: params.sound, t: win.in.start, gain: params.volume }]);
    const middle = r.take(win.duration / 2);
    const end = r.take(win.out.start);
    expect(middle.generated).toBe(0);
    expect(middle.phase).toBeGreaterThan(0);
    expect(middle.view).not.toEqual(end.view);
    for (const t of [0, 1 / 60, win.duration - 1 / 60, win.duration]) expect(r.take(t)).toMatchObject({ on: false, opacity: 0 });
    expect(r.take(win.duration / 2)).toEqual(middle);
    expect(r.take(win.out.start)).toEqual(end);
    r.instance.dispose?.();
    expect(r.released()).toBe(false);
    expect(r.fieldDisposed()).toBe(true);
    for (const stage of stages) {
      const fallback = await replay({ ...params, generation: '1', sound: null }, stage, true);
      const frame = fallback.take(1.8);
      expect(frame.generated).toBe(1);
      expect(frame.pose.flat().every(Number.isFinite)).toBe(true);
      expect(fallback.cues).toEqual([]);
      fallback.instance.dispose?.();
    }
  });

  it('T-TPL-D023-8 上下两只宝箱探索前不挡玩家名，显现后占位，回拖恢复', async () => {
    const params = {
      ...defaults, follow: false, reveal: '10,50;50,50', radius: 0.1,
      markers: 'player,50,50,玩家\nchest,50,46,上箱\nchest,50,54,下箱',
    };
    const win = windows(params);
    const r = await replay(params);
    try {
      // 玩家固定在终点，两个宝箱分别与名字的上、下候选位置重叠。
      expect(r.take(win.in.end).visible).toEqual(['玩家']);
      expect(r.take(win.out.start).visible).toEqual(['上箱', '下箱']);
      expect(r.take(win.in.end).visible).toEqual(['玩家']);
    } finally {
      r.instance.dispose?.();
    }
  });

  it('T-TPL-D023-9 探索结束后，视野半径外的宝箱仍不占用玩家名的位置', async () => {
    const params = {
      ...defaults, reveal: '50,50', radius: 0.045,
      markers: 'chest,50,44,上箱\nplayer,50,50,玩家\nchest,50,56,下箱',
    };
    const r = await replay(params);
    try {
      expect(r.take(windows(params).out.start).visible).toEqual(['玩家']);
    } finally {
      r.instance.dispose?.();
    }
  });

  it('T-TPL-D023-10 只有自动布局使用代际，清空路线或音效时隐藏对应控件', () => {
    const rule = (key: string) => defs.find((def) => def.key === key)!.visibleWhen;
    expect(rule('generation')).toEqual({ key: 'mode', equals: 'auto' });
    // 单键显隐保留自动二代的小地图设置，手选全屏时隐藏。
    for (const key of ['zoom', 'round', 'trimColor']) expect(rule(key)).toEqual({ key: 'mode', in: ['auto', 'mini'] });
    for (const mode of ['auto', 'full', 'mini']) {
      for (const generation of ['1', '2']) {
        const layout = mapLayout(stages[0]!, { ...defaults, mode, generation });
        expect(layout.mini).toBe(mode === 'auto' ? generation === '2' : mode === 'mini');
      }
    }
    for (const key of ['radius', 'follow']) expect(rule(key)).toEqual({ key: 'reveal', not: '' });
    expect(rule('volume')).toEqual({ key: 'sound', not: null });
  });
});

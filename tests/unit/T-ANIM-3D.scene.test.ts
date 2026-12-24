// T-ANIM-3D：动画编辑器的三维场景（docs/animation-editor.md 第 12 节）——格式第 3 版与迁移、场景里能放什么、
// 两份求值一致、Worker 里的场景 / 结构 / 灯光、方块状态、点选、类型化命令。画面由 tests/engine/anim-scene3d.spec.ts 检查。
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { parseBlockState } from '../../packages/assets/src/index';
import { LIGHT_LIMITS } from '../../packages/engine/src/lighting';
import { dispatch, registerCommand } from '../../apps/desktop/src/renderer/app/registry';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { useAnimationUi } from '../../apps/desktop/src/renderer/features/animation/uiState';
import { ANIMATION_COMMANDS } from '../../apps/desktop/src/renderer/features/animation/workspace';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { clearHistory, undo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { animationManifest } from '../../apps/desktop/src/shared/animation/compile';
import { bindTo, exposeAsParam } from '../../apps/desktop/src/shared/animation/params';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { addScene, blockPatch, formatStateProps, sceneForNew, sceneOf } from '../../apps/desktop/src/shared/animation/scene3d';
import { AnimationDocSchema, ANIMATION_FORMAT_VERSION, MAX_LIVE_COMPOSITIONS, MAX_SCENE_LAMPS, MAX_SCENE_LIGHTS, MAX_SHADOW_LIGHTS, newAnimationDoc, parseAnimation, serializeAnimation, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { hitTest, layerFrames } from '../../apps/desktop/src/shared/animation/stage-geometry';
import { pos, runAnimation, scaleOf } from './helpers/anim-runtime';

const raw = (layers: unknown[], extra: Record<string, unknown> = {}) => ({ ...newAnimationDoc('S', 'B'), layers, ...extra });
const make = (layers: unknown[], extra: Record<string, unknown> = {}): AnimationDoc => AnimationDocSchema.parse(raw(layers, extra));
const errorsOf = (layers: unknown[], extra: Record<string, unknown> = {}): string[] => {
  const r = AnimationDocSchema.safeParse(raw(layers, extra));
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};
const scene = (extra: Record<string, unknown> = {}) => ({ id: 's', name: 'S', type: 'group', composite: true, scene3d: true, props: {}, ...extra });
const light = (id: string, kind: string, extra: Record<string, unknown> = {}) => ({ id, name: id, type: 'light', kind, parent: 's', props: {}, ...extra });
const block = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: id, type: 'block', block: 'minecraft:stone', size: 100, props: {}, ...extra });
const TOWN = 'user:1123456789abcdef0123456789abcdef';

describe('T-ANIM-3D-1 格式第 3 版', () => {
  it('第 2 版只改版本号，图层、关键帧、音效原样；第 1 版连迁两步；第 4 版拒绝', () => {
    const v3 = make([scene({ scene3d: undefined }), block('b', { parent: 's', props: { x: { keys: [{ t: 0, v: 0 }, { t: 1, v: 9 }] } } })]);
    const { formatVersion, ...rest } = JSON.parse(serializeAnimation(v3)) as Record<string, unknown>;
    expect(formatVersion).toBe(3);
    expect(ANIMATION_FORMAT_VERSION).toBe(3);
    const r = parseAnimation(JSON.stringify({ ...rest, formatVersion: 2 }));
    expect(r.ok && r.doc).toEqual(v3);
    const old = parseAnimation(JSON.stringify({ ...rest, formatVersion: 1, params: undefined, sounds: [{ at: 0, sound: 'minecraft:ui.button.click' }] }));
    expect(old.ok && old.doc.sounds.map((s) => s.id)).toEqual(['sound-1']);
    expect(parseAnimation(JSON.stringify({ ...rest, formatVersion: 4 })).ok).toBe(false);
  });

  it('灯光只能在三维场景里；场景里不能放平面图层、调整层、整组合成，也不能用混合和遮罩', () => {
    expect(errorsOf([scene(), block('b', { parent: 's' }), light('l', 'point')])).toEqual([]);
    expect(errorsOf([{ ...light('l', 'point'), parent: undefined }])).toEqual(['layers.0.parent: a light must be inside a 3D scene']);
    expect(errorsOf([scene({ scene3d: undefined }), light('l', 'point')]).join()).toContain('a light must be inside a 3D scene');
    expect(errorsOf([scene({ composite: undefined })]).join()).toContain('a 3D scene needs a composite group');
    expect(errorsOf([scene(), { id: 'x', name: 'x', type: 'text', text: 'A', depth: 0, parent: 's', props: {} }])).toEqual([]);
    for (const type of ['rect', 'adjust']) expect(errorsOf([scene(), { id: 'x', name: 'x', type, parent: 's', props: {} }]).join(), type).toContain('cannot be inside a 3D scene');
    expect(errorsOf([scene(), { id: 'g', name: 'g', type: 'group', composite: true, parent: 's', props: {} }]).join()).toContain('composite group layer cannot be inside');
    expect(errorsOf([scene(), { id: 'i', name: 'i', type: 'item', item: 'minecraft:diamond', blend: 'add', parent: 's', props: {} }]).join()).toContain('blend modes');
    expect(errorsOf([scene(), block('b', { parent: 's', matte: { source: 'c', mode: 'alpha' } }), block('c', { parent: 's' })]).join()).toContain('track mattes');
    // 隔着普通的组也算在场景里
    expect(errorsOf([scene(), { id: 'g', name: 'g', type: 'group', parent: 's', props: {} }, light('l', 'point', { parent: 'g' })])).toEqual([]);
    expect(errorsOf([block('b', { props: { intensity: 2 } })]).join()).toContain('require a light');
  });

  it('灯的数量上限与引擎相同；投影子的灯一个场景最多一盏平行光、四盏点光源', () => {
    expect(MAX_SCENE_LIGHTS).toEqual({ ambient: LIGHT_LIMITS.ambient, directional: LIGHT_LIMITS.directional, point: LIGHT_LIMITS.point, spot: LIGHT_LIMITS.point, area: LIGHT_LIMITS.area });
    expect(MAX_SCENE_LAMPS).toBe(LIGHT_LIMITS.point);
    expect(MAX_SHADOW_LIGHTS.point).toBe(LIGHT_LIMITS.point);
    const many = (n: number) => [scene(), ...Array.from({ length: n }, (_, i) => light(`l${i}`, 'point'))];
    expect(errorsOf(many(16))).toEqual([]);
    expect(errorsOf(many(17)).join()).toContain('at most 16 point lights');
    expect(errorsOf([scene(), light('a', 'directional', { castShadow: true }), light('b', 'directional', { castShadow: true })]).join()).toContain('at most 1 directional light');
    const lamps = (n: number) => [scene(), light('sun', 'directional', { castShadow: true }), ...Array.from({ length: n }, (_, i) => light(`p${i}`, 'point', { castShadow: true }))];
    expect(errorsOf(lamps(MAX_SHADOW_LIGHTS.point))).toEqual([]);
    expect(errorsOf(lamps(MAX_SHADOW_LIGHTS.point + 1)).join()).toContain('at most 16 point light');
  });

  it('T-ANIM-3D-L1 聚光灯、面光：按图层的位置、旋转、缩放给引擎；没写的字段用缺省值，也不写回文档', async () => {
    const lamps = [light('a', 'spot', { castShadow: true, props: { x: 10, y: 20, z: 30, rotZ: 90, scale: 2 } }), light('b', 'area', { width: 300, props: { y: 50, scale: 2 } })];
    const doc = AnimationDocSchema.parse(raw([scene(), ...lamps]));
    expect(doc.layers[1]).not.toHaveProperty('angle');
    expect(doc.layers[2]).not.toHaveProperty('height');
    const run = await runAnimation(doc);
    run.instance.update(0);
    const { spot, area } = run.compositions[0]!.lighting!;
    expect(spot![0]).toMatchObject({ range: 1600, angle: 45, softness: 0.3, castShadow: true });
    [10, 20, 30].forEach((v, i) => expect(spot![0]!.position[i]).toBeCloseTo(v));
    // 绕 Z 转 90°：原来朝下的变成朝右
    [2, 0, 0].forEach((v, i) => expect(spot![0]!.direction[i]).toBeCloseTo(v));
    expect(area![0]).toMatchObject({ width: 600, height: 800 });
    expect(area![0]!.direction[1]).toBeLessThan(0);
    expect(area![0]!.right[0]).toBeGreaterThan(0);
    // 点光源和聚光灯合计 16 盏，面光 4 盏
    const many = (n: number, kind: string) => Array.from({ length: n }, (_, i) => light(`${kind}${i}`, kind));
    expect(errorsOf([scene(), ...many(8, 'point'), ...many(8, 'spot'), ...many(4, 'area')])).toEqual([]);
    expect(errorsOf([scene(), ...many(9, 'point'), ...many(8, 'spot')]).join()).toContain('point and spot lights together');
    expect(errorsOf([scene(), ...many(5, 'area')]).join()).toContain('at most 4 area lights');
  });

  it('场景里的角色、结构不另占整幅合成；场景外的各占一份', () => {
    const roles = (parent?: string) => Array.from({ length: MAX_LIVE_COMPOSITIONS + 1 }, (_, i) => ({ id: `p${i}`, name: 'p', type: i % 2 ? 'structure' : 'player', props: {}, ...(i % 2 ? {} : { skin: { source: 'default', model: 'wide' } }), ...(parent ? { parent } : {}) }));
    expect(errorsOf([scene(), ...roles('s')])).toEqual([]);
    expect(errorsOf(roles())).not.toEqual([]);
  });

  it('方块状态用结构调色板的写法校验', () => {
    expect(errorsOf([block('b', { state: { facing: 'north', half: 'top' } })])).toEqual([]);
    for (const state of [{ Facing: 'north' }, { facing: 'north]' }, { facing: 1 }]) expect(errorsOf([block('b', { state })]), JSON.stringify(state)).not.toEqual([]);
    expect(formatStateProps({ half: 'top', facing: 'north' })).toBe('facing=north, half=top');
    expect(parseBlockState(`x[${formatStateProps({ half: 'top', facing: 'north' })}]`)?.props).toEqual({ facing: 'north', half: 'top' });
    const d = make([block('b', { state: { facing: 'north' } })]);
    expect(blockPatch(d.layers[0]!, 'minecraft:dirt')).toEqual({ block: 'minecraft:dirt', state: undefined });
    expect(blockPatch(d.layers[0]!, 'minecraft:stone')).toEqual({ block: 'minecraft:stone' });
  });
});

const bound = () =>
  make(
    [
      scene(),
      { id: 'h', name: 'H', type: 'structure', structure: { $param: 'house' }, size: { $param: 'cell' }, parent: 's', props: { y: { keys: [{ t: 0, v: 0 }, { t: 1, v: 100 }] } } },
      light('l', 'point', { color: { $param: 'warm' }, range: { $param: 'reach' }, props: { intensity: { keys: [{ t: 0, v: 0 }, { t: 1, v: 2 }] } } }),
    ],
    {
      duration: { $param: 'length' },
      params: [
        { key: 'house', label: 'House', type: 'structure', default: 'minecraft:igloo/top' },
        { key: 'cell', label: 'Cell', type: 'number', default: 50, min: 1, max: 100 },
        { key: 'warm', label: 'Warm', type: 'color', default: '#FF8800' },
        { key: 'reach', label: 'Reach', type: 'number', default: 500, min: 1, max: 1000 },
        { key: 'length', label: 'Length', type: 'duration', default: 2, min: 1, max: 8 },
      ],
    },
  );

describe('T-ANIM-3D-2 参数', () => {
  it('结构、灯的颜色和范围能绑定参数；编辑器和 Worker 求出来的值一样，时长伸缩时关键帧跟着走', async () => {
    const d = bound();
    expect(animationManifest(d, { id: 'user.abcdef.scene', version: '1.0.0' }).params?.find((p) => p.key === 'house')).toMatchObject({ type: 'structure', default: 'minecraft:igloo/top' });
    for (const values of [{}, { house: TOWN, cell: 20, warm: '#0000FF', reach: 900, length: 4 }]) {
      const r = resolveDoc(d, values);
      const run = await runAnimation(d, values);
      const s = r.layers[1]! as Extract<(typeof r.layers)[number], { type: 'structure' }>;
      const l = r.layers[2]! as Extract<(typeof r.layers)[number], { type: 'light' }>;
      const t = r.duration / 4; // 关键帧 0 → 1 秒的一半（按默认时长）
      run.instance.update(t);
      const drawn = run.drawn.find((x) => x.kind === 'structure')!;
      expect(drawn.what).toBe(s.structure);
      expect(scaleOf(drawn.matrix()).x).toBeCloseTo(s.size);
      expect(pos(drawn.matrix()).y).toBeCloseTo(50);
      expect(run.compositions[0]!.lighting!.point![0]).toMatchObject({ color: parseInt(l.color.slice(1), 16), range: l.range, intensity: 1 });
    }
  });

  it('暴露结构：没选时没有东西可以暴露；类型对不上的参数绑不上', () => {
    const d = make([{ id: 'h', name: 'H', type: 'structure', structure: TOWN, props: {} }, { id: 'e', name: 'E', type: 'structure', props: {} }]);
    const target = (layer: string) => ({ kind: 'field', layer, field: 'structure' }) as const;
    const r = exposeAsParam(d, target('h'), 'House', 'structure')!;
    expect(AnimationDocSchema.parse(r.doc).params[0]).toMatchObject({ type: 'structure', default: TOWN });
    expect(exposeAsParam(d, target('e'), 'House', 'structure')).toBeNull();
    expect(bindTo({ ...d, params: [{ key: 'n', label: 'N', type: 'number', default: 1, min: 0, max: 2 }] }, target('h'), 'n')).toBeNull();
  });
});

describe('T-ANIM-3D-3 Worker 里的场景', () => {
  it('整个场景一份带灯光的合成，里面的东西直接挂在它的场景里；有灯时方块、物品、结构不烘明暗', async () => {
    const parts = [block('b', { parent: 's', props: { emission: 0.5, opacity: 0.5 } }), { id: 'i', name: 'i', type: 'item', item: 'minecraft:diamond', size: 80, parent: 's', props: { opacity: 0.25, emission: 3 } }, { id: 'h', name: 'H', type: 'structure', structure: TOWN, size: 10, parent: 's', props: { x: 100 } }];
    const run = await runAnimation(make([scene(), ...parts, light('l', 'ambient')]));
    run.instance.update(0);
    expect(run.compositions).toHaveLength(1);
    expect(run.compositions[0]!.options.lighting).toBe(true);
    expect(run.requests.map((r) => [r.kind, r.shading])).toEqual([['block', false], ['item', false], ['structure', false]]);
    expect(run.compositions[0]!.scene.children).toHaveLength(3);
    // 方块的不透明度走实例，自发光走 setSurface；物品、结构两样都走 setSurface
    expect([...run.compositions[0]!.surfaces.values()]).toEqual([{ emission: 0.5 }, { opacity: 0.25, emission: 3 }, { opacity: 1, emission: 0 }]);
    // 结构 4 × 3 × 2 格，原点在底面中心
    const at = pos(run.drawn.find((x) => x.kind === 'structure')!.matrix());
    expect([at.x, at.y, at.z]).toEqual([80, 0, -10]);

    // 没有灯：保留烘好的明暗，不给灯
    const plain = await runAnimation(make([scene(), ...parts]));
    plain.instance.update(0);
    expect(plain.requests.every((r) => r.shading === true)).toBe(true);
    expect(plain.compositions[0]!.lighting).toBeNull();
  });

  it('灯：位置和方向跟着父级，范围乘缩放，颜色过渡，隐藏和出入点外不亮，独显别的图层时照常亮', async () => {
    const d = make([
      scene(),
      { id: 'g', name: 'g', type: 'group', parent: 's', props: { x: 10, rotZ: 90, scale: 2 } },
      light('sun', 'directional', { parent: 'g', castShadow: true, shadowDistance: 1234 }),
      light('lamp', 'point', { parent: 'g', color: '#000000', colorTo: '#FF8000', range: 300, props: { x: 5, colorMix: { keys: [{ t: 0, v: 0 }, { t: 1, v: 1 }] }, intensity: 3 } }),
      light('off', 'point', { hidden: true }),
      light('late', 'ambient', { from: 0.5 }),
      block('b', { parent: 's', solo: true }),
    ]);
    const run = await runAnimation(d);
    run.instance.update(0.25);
    const l = structuredClone(run.compositions[0]!.lighting!);
    // 不转时往下照；父级绕 Z 转 90° 后往 +X 照
    expect(l.directional![0]!.direction[0]).toBeCloseTo(2);
    expect(l.directional![0]!.direction[1]).toBeCloseTo(0);
    expect(l.directional![0]).toMatchObject({ castShadow: true, shadowDistance: 1234, intensity: 1 });
    expect(l.point![0]!.position.map((x) => Math.round(x * 1e6) / 1e6)).toEqual([10, 10, 0]);
    expect(l.point![0]).toMatchObject({ range: 600, intensity: 3, color: 0x402000 });
    expect(l.point![1]!.intensity).toBe(0);
    expect(l.ambient![0]!.intensity).toBe(0);
    run.instance.update(0.75);
    expect(run.compositions[0]!.lighting!.ambient![0]!.intensity).toBe(1);
    // 乱序求值结果相同
    run.instance.update(0.25);
    expect(run.compositions[0]!.lighting).toEqual(l);
  });

  it('场景外的结构自己压平成一层；装不上的不画，给一条警告', async () => {
    const run = await runAnimation(make([{ id: 'h', name: 'H', type: 'structure', structure: TOWN, props: { opacity: 0.5 } }, { id: 'm', name: 'M', type: 'structure', structure: 'user:00000000000000000000000000000000', props: {} }, { id: 'e', name: 'E', type: 'structure', props: {} }]));
    run.instance.update(0);
    expect(run.compositions.map((c) => c.options.lighting)).toEqual([undefined, undefined, undefined]);
    expect(run.compositions[0]!.scene.parent!.userData.opacity).toBe(0.5);
    expect(run.requests[0]).toMatchObject({ kind: 'structure', shading: true });
    expect(run.warnings).toEqual(['structure user:00000000000000000000000000000000 is not available']);
  });

  it('方块状态拼在 ID 后面，键按字母序；没有状态的 ID 不变', async () => {
    const run = await runAnimation(make([block('a', { state: { half: 'top', facing: 'east' } }), block('b'), block('c', { state: {} })]));
    expect(run.requests.map((r) => r.id)).toEqual(['minecraft:stone[facing=east,half=top]', 'minecraft:stone', 'minecraft:stone']);
  });
});

describe('T-ANIM-3D-4 编辑器', () => {
  const linear = () => (x: number) => x;
  it('场景里点选最近的，和图层顺序无关；场景外仍按图层顺序', () => {
    const cubes = (parent?: string) => [block('near', { props: { z: 200 }, ...(parent ? { parent } : {}) }), block('far', { props: { z: -200 }, ...(parent ? { parent } : {}) })];
    for (const camera of [{ type: 'ortho' }, { type: 'perspective', fov: 30 }]) {
      const inside = resolveDoc(make([scene(), ...cubes('s'), light('sun', 'directional')], { camera }));
      expect(hitTest(layerFrames(inside, 0, linear), inside, 0, 0)).toBe('near');
      const flat = resolveDoc(make(cubes(), { camera }));
      expect(hitTest(layerFrames(flat, 0, linear), flat, 0, 0)).toBe('far');
    }
  });

  it('新图层放进哪个场景', () => {
    const d = make([scene(), block('b', { parent: 's' }), { id: 'r', name: 'r', type: 'rect', props: {} }]);
    expect(sceneOf(d, 'b')).toBe('s');
    expect(sceneOf(d, 's')).toBeNull();
    expect(sceneForNew(d, 'block', null, 'b')).toBe('s');
    expect(sceneForNew(d, 'block', null, 'r')).toBeNull();
    expect(sceneForNew(d, 'light', null, 'r')).toBe('s');
    expect(sceneForNew(d, 'text', null, 's')).toBe('s');
    expect(sceneForNew(d, 'rect', null, 's')).toBeNull();
    const two = AnimationDocSchema.parse(addScene(d, 'Two', null).doc);
    expect(sceneForNew(two, 'light', null, null)).toBeNull();
  });

  describe('命令', () => {
    beforeAll(async () => {
      await initI18n('en');
      for (const c of ANIMATION_COMMANDS) registerCommand(c);
    });
    beforeEach(() => {
      useProjectStore.getState().reset({ template: sourceFromDoc(draftRef(), make([])), name: null, handle: null });
      useAnimationUi.getState().setInside(null);
      useAnimationUi.getState().select({ layer: null, key: null });
      clearHistory();
    });
    const doc = () => useProjectStore.getState().template!.animation!.doc;

    it('加场景、灯光、结构，改方块状态；没有场景时加不了灯；一条命令一步撤销', async () => {
      expect(await dispatch('animAddLayer', { type: 'light', light: 'point' })).toBeNull();
      const id = (await dispatch('animAddScene', {})) as string;
      expect(doc().layers.map((l) => [l.type, l.type === 'light' ? l.kind : null, l.parent ?? null])).toEqual([['group', null, null], ['light', 'ambient', id], ['light', 'directional', id]]);
      const lamp = (await dispatch('animAddLayer', { type: 'light', light: 'point' })) as string;
      const house = (await dispatch('animAddLayer', { type: 'structure' })) as string;
      const cube = (await dispatch('animAddLayer', { type: 'block', parent: id })) as string;
      expect([lamp, house, cube].map((x) => doc().layers.find((l) => l.id === x)!.parent)).toEqual([id, id, id]);
      expect(await dispatch('animUpdateLayer', { layer: cube, fields: { state: { axis: 'x' } } })).toBe(true);
      expect(await dispatch('animUpdateLayer', { layer: house, fields: { structure: TOWN } })).toBe(true);
      expect(await dispatch('animSetKeyframe', { layer: lamp, prop: 'intensity', t: 0.5, v: 4 })).toBe(true);
      expect(await dispatch('animUpdateLayer', { layer: cube, fields: { state: { axis: 'x y' } } })).toBe(false);
      // 场景里还有灯：不能关掉三维场景
      expect(await dispatch('animUpdateLayer', { layer: id, fields: { scene3d: null } })).toBe(false);
      expect(await dispatch('animAddLayer', { type: 'rect', parent: id })).toBeNull();
      await expect(dispatch('animAddLayer', { type: 'block', light: 'point' })).rejects.toThrow();
      expect(doc().layers.find((l) => l.id === cube)).toMatchObject({ state: { axis: 'x' } });
      const n = doc().layers.length;
      undo();
      undo();
      undo();
      undo();
      expect(doc().layers.length).toBe(n - 1);
    });
  });
});

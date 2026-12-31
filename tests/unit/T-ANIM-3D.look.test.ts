// T-ANIM-3D-LOOK：三维场景的画面处理（docs/animation-editor.md 12.8、12.9）——格式校验、Worker 交给引擎的值、
// 对焦跟着目标、灯光预设、引用跟着复制和删除走、时长上限。画面由 tests/engine/scene3d-look.spec.ts 检查。
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MAX_DURATION_SECONDS } from '../../packages/template-sdk/src/index';
import { LOOK_LIMITS, LookState } from '../../packages/engine/src/look';
import { REFLECT_DEFAULTS as ENGINE_REFLECT, rippleSlope, rippleTile } from '../../packages/engine/src/reflect';
import { dispatch, registerCommand } from '../../apps/desktop/src/renderer/app/registry';
import { shownProps } from '../../apps/desktop/src/renderer/features/animation/InspectorFields';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { useAnimationUi } from '../../apps/desktop/src/renderer/features/animation/uiState';
import { ANIMATION_COMMANDS } from '../../apps/desktop/src/renderer/features/animation/workspace';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { clearHistory, undo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { removeLayer } from '../../apps/desktop/src/shared/animation/layers';
import { splitLayers } from '../../apps/desktop/src/shared/animation/layer-edit';
import { applyScenePreset, focusTargets, lookProps, SCENE_PRESETS } from '../../apps/desktop/src/shared/animation/scene3d';
import { AnimationDocSchema, LOOK_PROPS, MAX_ANIMATION_DURATION, MAX_MOTES, newAnimationDoc, parseAnimation, PROP_DEFAULTS, REFLECT_DEFAULTS, serializeAnimation, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { MAX_AUDIO_BYTES, MAX_EXPORT_FRAMES } from '../../apps/desktop/src/shared/export';
import { runAnimation } from './helpers/anim-runtime';

const raw = (layers: unknown[], extra: Record<string, unknown> = {}) => ({ ...newAnimationDoc('S', 'B'), layers, ...extra });
const make = (layers: unknown[], extra: Record<string, unknown> = {}): AnimationDoc => AnimationDocSchema.parse(raw(layers, extra));
const errorsOf = (layers: unknown[], extra: Record<string, unknown> = {}): string => {
  const r = AnimationDocSchema.safeParse(raw(layers, extra));
  return r.success ? '' : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n');
};
const scene = (extra: Record<string, unknown> = {}) => ({ id: 's', name: 'S', type: 'group', composite: true, scene3d: true, props: {}, ...extra });
const block = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: id, type: 'block', block: 'minecraft:stone', size: 100, parent: 's', props: {}, ...extra });
const lens = { type: 'perspective', fov: 50 };
const NAMES = { key: 'Key', sky: 'Sky', bounce: 'Bounce', rim: 'Rim' };

describe('T-ANIM-3D-R 倒影', () => {
  it('T-ANIM-3D-R1 没写的粗糙和波纹按种类取，编辑器显示的和引擎用的一样；强度能打关键帧', async () => {
    expect(REFLECT_DEFAULTS).toEqual(ENGINE_REFLECT);
    const d = make([scene({ look: { reflect: { kind: 'water', height: 20 } }, props: { reflect: { keys: [{ t: 0, v: 0 }, { t: 1, v: 2 }] } } })]);
    expect(lookProps((d.layers[0] as Extract<AnimationDoc['layers'][number], { type: 'group' }>).look)).toContain('reflect');
    const run = await runAnimation(d);
    run.instance.update(0.5);
    const look = run.compositions[0]!.look!;
    expect(look.reflection).toMatchObject({ kind: 'water', height: 20, color: 0x3f76e4, clarity: 300 });
    expect(look.reflection!.amount).toBeGreaterThan(0);
    const s = new LookState();
    s.set(look);
    expect([s.reflect, s.reflectHeight, s.reflectRoughness, s.reflectRipple]).toEqual(['water', 20, 0, 0.3]);
    s.set({ reflection: { kind: 'ground', amount: 0 } });
    expect(s.reflect).toBeNull();
  });

  it('T-ANIM-3D-R2 波纹一个周期一重复，只看位置和时间', () => {
    const at = (time: number, x: number, z: number) => {
      const s = new LookState();
      s.set({ time, reflection: { kind: 'water' } });
      return { slope: rippleSlope(s, x, z), tile: rippleTile(s) };
    };
    const { slope, tile } = at(2, 123, 45);
    for (const [i, v] of at(2, 123 + tile, 45 - tile).slope.entries()) expect(v).toBeCloseTo(slope[i]!);
    expect(at(2, 123, 45).slope).toEqual(slope);
    expect(at(2.5, 123, 45).slope).not.toEqual(slope);
  });
});

it('T-ANIM-3D-L1 描边：缺省值和引擎的一样，浓淡能打关键帧', async () => {
  const d = make([scene({ look: { lines: { crease: false } }, props: { lines: { keys: [{ t: 0, v: 0 }, { t: 1, v: 1 }] } } })]);
  expect(lookProps((d.layers[0] as Extract<AnimationDoc['layers'][number], { type: 'group' }>).look)).toContain('lines');
  const run = await runAnimation(d);
  run.instance.update(0.5);
  const look = run.compositions[0]!.look!;
  const [s, plain] = [new LookState(), new LookState()];
  s.set(look);
  plain.set({ lines: {} });
  expect(s.lines).toBeGreaterThan(0);
  expect(s.lines).toBeLessThan(1);
  expect(s.lineOn.toArray()).toEqual([1, 0, 1]);
  for (const k of ['lineWidth', 'lineAngle', 'lineFade'] as const) expect(s[k]).toBe(plain[k]);
  expect(s.lineColor.toArray()).toEqual(plain.lineColor.toArray());
  plain.set({ lines: { silhouette: false, crease: false, material: false } });
  expect(plain.lines).toBe(0);
});

it('T-ANIM-3D-B1 倒角亮边：旧工程没有这一项；缺省宽度和引擎的一样，强度能打关键帧', async () => {
  const lookOf = (d: AnimationDoc) => (d.layers[0] as Extract<AnimationDoc['layers'][number], { type: 'group' }>).look;
  expect(lookOf(make([scene({ look: { sky: {} } })]))?.bevel).toBeUndefined();
  const d = make([scene({ look: { bevel: {} }, props: { bevel: { keys: [{ t: 0, v: 0 }, { t: 1, v: 2 }] } } })]);
  expect(lookProps(lookOf(d))).toContain('bevel');
  const run = await runAnimation(d);
  run.instance.update(1);
  const [s, plain] = [new LookState(), new LookState()];
  s.set(run.compositions[0]!.look!);
  plain.set({ bevel: { strength: 1 } });
  expect(s.bevel).toBeCloseTo(2);
  expect(s.bevelWidth).toBe(plain.bevelWidth);
  plain.set({});
  expect(plain.bevel).toBe(0);
});

it('T-ANIM-3D-S1 光柱：旧工程没有这一项；缺省值和引擎的一样，强度能打关键帧', async () => {
  const lookOf = (d: AnimationDoc) => (d.layers[0] as Extract<AnimationDoc['layers'][number], { type: 'group' }>).look;
  expect(lookOf(make([scene({ look: { sky: {} } })]))?.shafts).toBeUndefined();
  const d = make([scene({ look: { shafts: {} }, props: { shafts: { keys: [{ t: 0, v: 0 }, { t: 1, v: 3 }] } } })]);
  expect(lookProps(lookOf(d))).toContain('shafts');
  const run = await runAnimation(d);
  run.instance.update(1);
  const [s, plain] = [new LookState(), new LookState()];
  s.set(run.compositions[0]!.look!);
  plain.set({ shafts: { strength: 1 } });
  expect(s.shafts).toBeCloseTo(3);
  expect([s.shaftsDistance, s.shaftsForward]).toEqual([plain.shaftsDistance, plain.shaftsForward]);
  plain.set({});
  expect(plain.shafts).toBe(0);
});

it('T-ANIM-3D-F1 三层雾：旧工程没有；颜色、距离、浓淡交到引擎，距离要一层比一层远', async () => {
  const lookOf = (d: AnimationDoc) => (d.layers[0] as Extract<AnimationDoc['layers'][number], { type: 'group' }>).look;
  const old = make([scene({ look: { fog: { color: '#8060C0', colorTo: '#000000' } } })]);
  expect(lookOf(old)?.fog?.layers).toBeUndefined();
  expect(lookProps(lookOf(old))).toContain('skyMix');
  const [plain, s] = [new LookState(), new LookState()];
  const before = await runAnimation(old);
  before.instance.update(0);
  plain.set(before.compositions[0]!.look!);
  expect(plain.fogLayered).toBe(false);
  const d = make([scene({ look: { fog: { near: 1000, far: 9000, layers: { near: { color: '#FF0000' } } } } })]);
  expect(parseAnimation(serializeAnimation(d))).toMatchObject({ ok: true, doc: d });
  const run = await runAnimation(d);
  run.instance.update(0);
  s.set(run.compositions[0]!.look!);
  expect(s.fogLayered).toBe(true);
  expect(s.fogSteps.toArray()).toEqual([1500, 3700]);
  expect(s.fogStops.map((v) => v.w)).toEqual([0.2, 0.55, 1]);
  expect(s.fogStops[0]!.toArray().slice(0, 3)).toEqual([1, 0, 0]);
  // 不写时引擎自己的颜色和这边的缺省一样
  const auto = new LookState();
  auto.set({ fog: { amount: 1, near: 1000, far: 9000, layers: {} as never } });
  expect(auto.fogStops[2]!.toArray()).toEqual(s.fogStops[2]!.toArray());
  expect(auto.fogStops[1]!.toArray()).toEqual(s.fogStops[1]!.toArray());
  expect(errorsOf([scene({ look: { fog: { near: 600, far: 3000, layers: {} } } })])).toContain('fog.layers distances');
});

describe('T-ANIM-3D-LOOK 格式', () => {
  it('只有三维场景能有画面处理；写了哪一部分就补哪一部分的默认值，存盘再读一样', () => {
    const d = make([scene({ look: { sky: {}, focus: {} } })]);
    const s = d.layers[0]!;
    expect(s.type === 'group' && s.look).toMatchObject({ sky: { cloudStyle: 'soft', sunSize: 1.5 }, focus: {}, tone: 'soft' });
    expect(s.type === 'group' && s.look?.fog).toBeUndefined();
    const again = parseAnimation(serializeAnimation(d));
    expect(again.ok && again.doc).toEqual(d);
    expect(errorsOf([scene({ scene3d: undefined, look: {} })])).toContain('look needs a 3D scene');
    expect(errorsOf([block('b', { parent: undefined, props: { fog: 1 } })])).toContain('belong on a 3D scene');
    expect(errorsOf([scene({ look: { fog: { near: 500, far: 400 } } })])).toContain('fog.far must be greater');
    expect(errorsOf([scene({ look: { focus: { target: 'nobody' } } })])).toContain('invalid focus target');
    expect(errorsOf([scene({ look: { motes: { count: MAX_MOTES + 1 } } })])).toContain('count');
    expect(LOOK_LIMITS.motes).toBe(MAX_MOTES);
    // 旧工程没有这三项：读进来还是不拖长、不淡出的圆点
    const old = make([scene({ look: { motes: { count: 600 } } })]).layers[0]!;
    expect(old.type === 'group' && old.look?.motes).toMatchObject({ shape: 'round', stretch: 0, near: 0 });
  });

  it('遮蔽、亮边、高光不写就是关：不列属性，也不交给引擎', async () => {
    const d = make([scene({ look: { sky: {} }, props: { ao: 2, edge: 2, shine: 2 } })], { camera: lens });
    expect(shownProps(d.layers[0]!)).not.toContain('ao');
    const run = await runAnimation(d);
    run.instance.update(0);
    for (const k of ['occlusion', 'edge', 'shine']) expect(run.compositions[0]!.look).not.toHaveProperty(k);
    expect(run.compositions[0]!.look!.sky).not.toHaveProperty('glowColor');
  });

  it('没有画面处理的文档存盘时不多出字段', () => {
    expect(serializeAnimation(make([scene()]))).not.toContain('look');
  });

  it('检查器只列开着的部分的属性；关掉以后关键帧留着', () => {
    const d = make([scene({ look: { fog: {} }, props: { exposure: 1 } })]);
    const s = d.layers[0]!;
    expect(shownProps(s).filter((p) => (LOOK_PROPS as readonly string[]).includes(p))).toEqual(['fog', 'exposure', 'warmth', 'vignette']);
    expect(shownProps(make([scene({ props: { exposure: 1 } })]).layers[0]!)).not.toContain('exposure');
    expect(lookProps(undefined)).toEqual([]);
  });
});

describe('T-ANIM-3D-LOOK 运行时', () => {
  it('每一帧交给引擎的值按关键帧来，乱序求值相同；没有 look 的场景不调用 setLook', async () => {
    const d = make([scene({
      look: { sky: { top: '#000000', topTo: '#FFFFFF', cloudSpeed: 0.1, glowColor: '#FFCF8A' }, fog: {}, bloom: {}, motes: { shape: 'square', stretch: 0.05, near: 300 }, ao: {}, edge: { width: 5 }, shine: {} },
      props: { skyMix: { keys: [{ t: 0, v: 0 }, { t: 1, v: 1 }] }, exposure: { keys: [{ t: 0, v: -1 }, { t: 1, v: 1 }] }, fog: 0.3, ao: { keys: [{ t: 0, v: 0 }, { t: 1, v: 2 }] } },
    })], { camera: lens });
    const run = await runAnimation(d);
    run.instance.update(0.5);
    const look = structuredClone(run.compositions[0]!.look!);
    expect(look).toMatchObject({ time: 0.5, exposure: 0, sky: { top: 0x808080, opacity: 1, clouds: PROP_DEFAULTS.clouds, cloudShift: [0.05, 0] }, fog: { amount: 0.3, near: 600 }, bloom: { strength: PROP_DEFAULTS.bloom }, motes: { brightness: PROP_DEFAULTS.motes, count: 200, shape: 'square', stretch: 0.05, near: 300 }, occlusion: { strength: 1, radius: 60 }, edge: { strength: 1, width: 5 }, shine: 1, tone: 'soft' });
    expect(look.sky).toMatchObject({ glowColor: 0xffcf8a, glowSize: 0.5, curve: 0.55 });
    // 不写雾的颜色：跟着天空，由引擎取
    expect(look.fog).not.toHaveProperty('color');
    expect(look.focus).toBeUndefined();
    run.instance.update(1);
    expect(run.compositions[0]!.look!.sky!.top).toBe(0xffffff);
    run.instance.update(0.5);
    expect(run.compositions[0]!.look).toEqual(look);
    const plain = await runAnimation(make([scene()], { camera: lens }));
    plain.instance.update(0.5);
    expect(plain.compositions[0]!.look).toBeUndefined();
  });

  it('T-ANIM-118 太阳光晕的强度和颜色各自打关键帧，不跟着天色过渡；不写时和原来一样；检查器只在用得到时列出', async () => {
    const key = (a: number, b: number) => ({ keys: [{ t: 0, v: a }, { t: 1, v: b }] });
    const sky = { top: '#102030', topTo: '#FFFFFF', sunGlow: 0.8, glowColor: '#000000', glowColorTo: '#FFFFFF' };
    const d = make([scene({ look: { sky }, props: { halo: key(0, 2), haloMix: key(0, 1) } })], { camera: lens });
    const run = await runAnimation(d);
    const at = (t: number) => { run.instance.update(t); return structuredClone(run.compositions[0]!.look!.sky!); };
    expect(at(0.5)).toMatchObject({ top: 0x102030, sunGlow: 0.8, glowColor: 0x808080 });
    expect(at(1)).toMatchObject({ sunGlow: 1.6, glowColor: 0xffffff });
    expect(at(0)).toMatchObject({ sunGlow: 0, glowColor: 0 });
    const plain = await runAnimation(make([scene({ look: { sky } })], { camera: lens }));
    plain.instance.update(0.5);
    expect(plain.compositions[0]!.look!.sky).toMatchObject({ sunGlow: 0.8, glowColor: 0 });
    expect(shownProps(d.layers[0]!)).toEqual(expect.arrayContaining(['halo', 'haloMix']));
    const { glowColorTo: _to, ...one } = sky;
    expect(shownProps(make([scene({ look: { sky: one } })]).layers[0]!)).not.toContain('haloMix');
  });

  it('对焦：到目标图层的深度加偏移，目标走远就跟着变；没有目标时对着场景原点', async () => {
    const doc = (focus: object) => make([
      scene({ look: { focus }, props: { focus: 10 } }),
      { id: 'g', name: 'g', type: 'group', parent: 's', props: { z: -100 } },
      block('b', { parent: 'g', props: { z: { keys: [{ t: 0, v: 0 }, { t: 1, v: -400 }] } } }),
    ], { camera: lens });
    const run = await runAnimation(doc({ target: 'b' }));
    const at = (r: typeof run, t: number) => (r.instance.update(t), r.compositions[0]!.look!.focus!.distance);
    const near = at(run, 0);
    expect(at(run, 1) - near).toBeCloseTo(400, 3);
    const origin = await runAnimation(doc({}));
    expect(near - at(origin, 0)).toBeCloseTo(100, 3);
    expect(at(origin, 1)).toBeCloseTo(at(origin, 0), 6);
  });
});

describe('T-ANIM-3D-LOOK 预设和引用', () => {
  it('四盏灯各就各位，只有主光投影子；原来的环境光、平行光换掉，点光源、对焦目标留着；再放一套不会越放越多', () => {
    const light = (id: string, kind: string) => ({ id, name: id, type: 'light', kind, parent: 's', props: {} });
    let d = make([scene({ look: { focus: { target: 'b' } }, props: { bloom: { keys: [{ t: 0, v: 1 }] } } }), block('b'), light('old', 'directional'), light('lamp', 'point')]);
    for (const preset of SCENE_PRESETS) {
      d = AnimationDocSchema.parse(applyScenePreset(d, 's', preset, NAMES));
      const lights = d.layers.filter((l) => l.type === 'light');
      expect(lights.map((l) => l.name).sort(), preset).toEqual(['Bounce', 'Key', 'Rim', 'Sky', 'lamp']);
      expect(lights.filter((l) => l.castShadow).map((l) => l.name)).toEqual(['Key']);
    }
    d = AnimationDocSchema.parse(applyScenePreset(d, 's', 'sunset', NAMES));
    const s = d.layers.find((l) => l.id === 's')!;
    expect(s.type === 'group' && s.look?.focus).toEqual({ target: 'b' });
    expect(typeof s.props.bloom).toBe('number');
    const only = applyScenePreset(make([scene()]), 's', 'day', NAMES, false)!;
    expect(only.layers[0]).not.toHaveProperty('look');
    expect(applyScenePreset(d, 'b', 'day', NAMES)).toBeNull();
  });

  it('删掉对焦目标时去掉引用；整个场景拆分时，后半段对着自己那一份', () => {
    const d = make([scene({ look: { focus: { target: 'b' } } }), block('b')]);
    expect(AnimationDocSchema.parse(removeLayer(d, 'b')).layers[0]).toMatchObject({ look: { focus: {} } });
    const cut = splitLayers(d, ['s'], 0.5, ' 2');
    if ('error' in cut) throw new Error(cut.error);
    const doc = AnimationDocSchema.parse(cut.doc);
    const copy = doc.layers.find((l) => l.id === cut.ids[0])!;
    const target = copy.type === 'group' ? copy.look?.focus?.target : undefined;
    expect(target).not.toBe('b');
    expect(doc.layers.find((l) => l.id === target)?.parent).toBe(copy.id);
    expect(focusTargets(d, 's').map((l) => l.id)).toEqual(['b']);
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

    it('没有场景时放不了；放预设是一步撤销', async () => {
      expect(await dispatch('animApplyScenePreset', { preset: 'sunset' })).toBeNull();
      const id = (await dispatch('animAddScene', {})) as string;
      const before = doc();
      expect(await dispatch('animApplyScenePreset', { preset: 'sunset' })).toBe(id);
      expect(doc().layers.filter((l) => l.type === 'light')).toHaveLength(4);
      expect(doc().layers.find((l) => l.id === id)).toMatchObject({ look: { sky: {}, fog: {}, focus: {}, bloom: {}, motes: {} } });
      undo();
      expect(doc()).toEqual(before);
    });
  });
});

it('T-ANIM-3D-LOOK 时长上限：文档、引擎、导出的帧数和混音用同一个数', () => {
  expect(MAX_ANIMATION_DURATION).toBe(MAX_DURATION_SECONDS);
  expect(errorsOf([], { duration: 300 })).toBe('');
  expect(errorsOf([], { duration: 300.5 })).toContain('duration');
  expect(MAX_EXPORT_FRAMES).toBeGreaterThanOrEqual(300 * 60);
  expect(MAX_AUDIO_BYTES).toBeGreaterThan(300 * 48_000 * 4 + 44);
});

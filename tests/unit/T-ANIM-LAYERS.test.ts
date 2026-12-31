// 可编辑模板图层。用自造模板检查文档、绑定、工程、装载白名单和动画时钟。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import bossBar from '../../packages/templates/boss-bar/manifest.json';
import hudStatus from '../../packages/templates/hud-status/manifest.json';
import handheld from '../../packages/templates/handheld-inspection/manifest.json';
import { linkTemplateSource, templateBindingSources, type TemplateTarget } from '../../apps/desktop/src/renderer/features/animation/templateBindings';
import {
  defaultParams, effectiveManifest, LAYER_ASSET_PREFIX, LayerModuleSchema, LoadRequestSchema, resolveDerived, TemplateManifestSchema,
  type AudioCueOptions, type LoadRequest, type ParamValues, type SetupContext, type TemplateModule,
} from '../../packages/template-sdk/src';
import { LayerModules } from '../../packages/engine/src/layer-templates';
import { prepareLayerModules, templateLayerAsset } from '../../apps/desktop/src/renderer/engine-host/layer-modules';
import { animationManifest, animationTemplateCode, draftManifest, draftTemplateCode } from '../../apps/desktop/src/shared/animation/compile';
import { splitLayers } from '../../apps/desktop/src/shared/animation/layer-edit';
import { LocalRefs } from '../../apps/desktop/src/shared/animation/local-refs';
import { bindTo, exposeAsParam, paramUsage, removeParam, unbind, updateParam } from '../../apps/desktop/src/shared/animation/params';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema, AnimationDocShape, compositionPeak, DOC_PARAM, newAnimationDoc, offscreenLayers, parseAnimation, serializeAnimation, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { analyzeTemplateCode } from '../../apps/desktop/src/shared/template-code';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];
const parentRef = { id: 'user.fixture.animation', version: '1.0.0' };
const ref = { id: 'user.fixture.stamp', version: '2.1.0' };
const manifest = TemplateManifestSchema.parse({ ...ref, formatVersion: 1, name: 'Stamp', category: 'overlay', params: [{ key: 'title', type: 'text', label: 'Title', default: 'Hi' }] });
const code = 'export default {setup() {return {duration:1,update(){}}}}';
const installed = { ref, code, manifest, params: manifest.params!, assets: ref, hidden: [] };
const layer = {
  type: 'template', template: ref, id: 'clip', name: 'A', from: 1, to: 3,
  params: { title: 'Ink', density: 12 }, paramTypes: { title: 'text', density: 'integer' },
  props: { x: 80, opacity: 0.8, scale: 0.4 },
};
const fixture = (layers: unknown[] = [layer]) => ({ ...newAnimationDoc('Show', undefined, { blank: true }), duration: 6, layers });
const doc = (layers?: unknown[]) => AnimationDocSchema.parse(fixture(layers));
const request = (d = doc()): LoadRequest => ({
  code: draftTemplateCode(), manifest: draftManifest(d, parentRef), params: { [DOC_PARAM]: JSON.stringify(d) },
  resourceStamp: 'test', output: { width: 320, height: 180, fps: 30 },
});

describe('T-ANIM-LAYERS-1 精确版本、参数绑定和时间轴', () => {
  it('模板多次出现只装一次，隐藏的不装，文档往返不带脚本，派生模板继承依赖', async () => {
    const d = doc([layer, { ...layer, id: 'copy', from: 3, to: 5 }, { ...layer, id: 'hidden', hidden: true, template: { ...ref, version: '0.0.1' } }]);
    const text = serializeAnimation(d);
    const parsed = parseAnimation(text);
    expect(parsed.ok && parsed.doc).toEqual(d);
    expect(text).not.toContain('export default');
    expect(offscreenLayers(d.layers)).toEqual(new Set(['clip', 'copy', 'hidden']));
    expect(compositionPeak(d.layers)).toBe(1);
    const matte = doc([layer, { ...layer, id: 'second', matte: { source: 'clip' } }]);
    expect(compositionPeak(matte.layers)).toBe(4);
    const saved = animationManifest(d, parentRef);
    expect(saved.templateLayers).toEqual([ref]);
    expect(draftManifest(d, parentRef).templateLayers).toEqual(saved.templateLayers);
    expect(animationManifest(doc([]), parentRef).templateLayers).toBeUndefined();
    const derived = TemplateManifestSchema.parse({ id: 'user.fixture.derived', version: '1.0.0', formatVersion: 1, name: 'D', category: 'overlay', extends: parentRef });
    expect(effectiveManifest(resolveDerived(derived, saved)).templateLayers).toEqual([ref]);
    expect(await analyzeTemplateCode(animationTemplateCode(d))).toEqual([]);
    expect(await analyzeTemplateCode(draftTemplateCode())).toEqual([]);
  });

  it('暴露、绑定、解绑定、删参数都沿用动画原来的操作，整数可绑定数值', () => {
    const target = { kind: 'template', layer: 'clip', key: 'title', type: 'text' } as const;
    const exposed = AnimationDocSchema.parse(exposeAsParam(doc(), target, 'Title', 'title')!.doc);
    expect(paramUsage(exposed, 'title')).toBe(1);
    const changed = AnimationDocSchema.parse(updateParam(exposed, 'title', { default: 'New' }));
    expect(resolveDoc(changed).layers[0]).toMatchObject({ params: { title: 'New', density: 12 } });
    expect(resolveDoc(changed, { title: 'Edited' }).layers[0]).toMatchObject({ params: { title: 'Edited' } });
    expect(unbind(changed, target)?.layers[0]).toMatchObject({ params: { title: 'New' } });
    expect(removeParam(changed, 'title').layers[0]).toMatchObject({ params: { title: 'New' } });
    const density = { ...target, key: 'density', type: 'integer' } as const;
    expect(bindTo(changed, density, 'title')).toBeNull();
    const next = AnimationDocSchema.parse(exposeAsParam(changed, density, 'Density', 'density')!.doc);
    expect(next.params[1]).toMatchObject({ type: 'number', default: 12 });
    expect(bindTo(next, { ...density, type: 'number' }, 'density')).toBeNull();
  });

  it('路径、伪造脚本、版本范围和不兼容绑定不能成为图层，外部客户端看不见本机引用', () => {
    for (const patch of [
      { template: { ...ref, id: '../x' } }, { template: { ...ref, version: '^2.1.0' } }, { code },
      { params: { title: { $param: 'missing' } } }, { params: { title: { nested: { x: 1 } } } },
      { params: { photo: 'asset:../q.png' }, paramTypes: { photo: 'texture' } }, { sourceRange: [0.9, 0.4] },
      { to: 1 }, { from: 3.5 },
    ]) expect(AnimationDocSchema.safeParse(fixture([{ ...layer, ...patch }])).success).toBe(false);
    const file = 'file:3f2504e0-4f89-41d3-9a0c-0305e82c3301';
    const d = doc([{ ...layer, params: { photo: file, sound: 'allay_user:voice', face: { id: 'b'.repeat(64), model: 'slim', source: 'user' } },
      paramTypes: { photo: 'texture', sound: 'sound', face: 'skin' } }]);
    const refs = new LocalRefs();
    const hidden = refs.hide(d, AnimationDocShape);
    expect(hidden.layers[0]).toMatchObject({ params: { photo: 'local:image-1', sound: 'local:sound-1', face: { id: 'local:media-1' } } });
    expect(refs.restore(hidden, AnimationDocShape)).toEqual({ value: d, issues: [] });
    expect(new LocalRefs().restore(d, AnimationDocShape).issues.length).toBe(3);
  });
});

describe('T-ANIM-LAYERS-2 宿主和 Worker 的依赖边界', () => {
  it('不信任输入的源码，按确切版本读取并拒绝导入和递归，附件只走已声明的模板', async () => {
    const req = request(doc([layer, { ...layer, id: 'other' }]));
    const read = vi.fn(async () => installed);
    const safe = await prepareLayerModules({ ...req, layerModules: [{ ...installed, code: 'untrusted' }] }, [], read);
    expect(read).toHaveBeenCalledExactlyOnceWith(ref.id, ref.version);
    expect(LoadRequestSchema.parse(safe).layerModules?.[0]?.code).toBe(code);
    const prefix = `${LAYER_ASSET_PREFIX}${ref.id}@${ref.version}:`;
    expect(templateLayerAsset(`${prefix}a/b.png`, safe.layerModules!)).toEqual({ assets: ref, id: 'asset:a/b.png' });
    for (const bad of [`${prefix}../read`, `${prefix}/x.png`, `${prefix}x\\y.png`, prefix.replace('2.1.0', '1.0.0') + 'x.png']) {
      expect(templateLayerAsset(bad, safe.layerModules!)).toBeNull();
    }
    expect((await prepareLayerModules(req, [], async () => null)).layerModules).toEqual([]);
    expect((await prepareLayerModules(req, [], async () => ({ ...installed, ref: { ...ref, version: '2.1.1' } }))).layerModules).toEqual([]);
    await expect(prepareLayerModules(req, [], async () => ({ ...installed, code: 'import("module");' }))).rejects.toMatchObject({ problem: 'has-import' });
    await expect(prepareLayerModules(req, [], async () => ({ ...installed, manifest: { ...manifest, templateLayers: [ref] } }))).rejects.toThrow('nested');
  });

  it('重复使用只导入一次，未声明的子模块不能读或替换', async () => {
    const child = LayerModuleSchema.parse({ code, manifest, hidden: [] });
    const load = vi.fn(async () => ({ module: { setup: () => ({ duration: 1, update() {} }) } }));
    const req = request();
    const lib = new LayerModules({ ...req, layerModules: [child] }, load);
    await Promise.all([lib.get(ref), lib.get(ref)]);
    expect(load).toHaveBeenCalledOnce();
    expect(await new LayerModules(req, load).get(ref)).toBeNull();
    await expect(lib.get(parentRef)).rejects.toThrow('undeclared');
    expect(() => new LayerModules({ ...request(doc([])), layerModules: [child] }, load)).toThrow('unexpected');
    expect(() => new LayerModules({ ...req, layerModules: [child, child] }, load)).toThrow('unexpected');
  });
});

async function simulate(d: AnimationDoc, draft: boolean) {
  const generated = draft ? draftTemplateCode() : animationTemplateCode(d);
  const template = (await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(generated).toString('base64')}`)) as { default: TemplateModule };
  const scene = new THREE.Scene();
  const times: number[] = [];
  const values: ParamValues[] = [];
  const cues: { sound: string; at: number; options: AudioCueOptions }[] = [];
  const warnings: string[] = [];
  let pending = false;
  const ctx = {
    THREE, scene, params: { [DOC_PARAM]: JSON.stringify(d), label: 'Bound' },
    warn: (message: string) => warnings.push(message),
    compositions: { create: () => ({
      object: new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial()),
      scene: new THREE.Scene(), setBlend() {}, setOpacity() {}, setEffects() {}, dispose() {},
    }) },
    stage: { width: 1920, height: 1080, aspect: 16 / 9, pixelScale: 1, fps: 30 },
    camera: new THREE.OrthographicCamera(), ease: { from: () => (x: number) => x },
    random: () => ({ next: () => 0, range: () => 0 }), audio: { cue: (sound: string, at: number, options: AudioCueOptions) => cues.push({ sound, at, options }) },
    templates: { create: async (_ref: unknown, params: ParamValues) => {
      values.push(params);
      const material = new THREE.MeshBasicMaterial();
      const object = new THREE.Mesh(new THREE.PlaneGeometry(), material);
      return {
        duration: 4, composition: { object, setBlend() {}, setOpacity: (v: number) => { material.opacity = v; } },
        update: (t: number) => { times.push(t); },
        pending: () => pending ? Promise.resolve() : null,
        cues: [{ at: 1, sound: 'test:tone', options: { rate: 1.25, duration: 2, gainKeys: [{ t: 0.4, v: 0.5 }, { t: 1.6, v: 1.2 }] } }],
      };
    } },
  } as unknown as SetupContext;
  const instance = await template.default.setup(ctx);
  return { instance, scene, times, values, cues, warnings, wait: () => { pending = true; } };
}

describe('T-ANIM-LAYERS-3 编辑和转模板使用同一个局部时钟', () => {
  it('T-SND-11 子模板裁去片头后保留正在播放的声音及曲线，已经播完或重映射的不发声', async () => {
    const cut = { ...layer, sourceRange: [0.5, 1] };
    for (const draft of [true, false]) {
      const sim = await simulate(doc([cut]), draft);
      expect(sim.cues).toHaveLength(1);
      expect(sim.cues[0]).toMatchObject({ sound: 'test:tone', at: 1, options: { trimStart: 1, duration: 1, rate: 1.25 } });
      const keys = sim.cues[0]!.options.gainKeys!;
      expect(keys[0]!.t).toBeCloseTo(-0.6);
      expect(keys[1]!.t).toBeCloseTo(0.6);
      expect((await simulate(doc([{ ...layer, sourceRange: [0.75, 1] }]), draft)).cues).toEqual([]);
    }
    const remapped = await simulate(doc([
      { type: 'group', composite: true, name: 'Speed', id: 'g', props: {}, remap: { keys: [{ t: 0, v: 0 }, { t: 2, v: 1 }] } },
      { ...cut, parent: 'g' },
    ]), true);
    expect(remapped.cues).toEqual([]);
    expect(remapped.warnings.some((w) => w.includes('remapped time'))).toBe(true);
  });

  it.each([true, false])('转模板与草稿参数、可见、缩放、音效和延迟素材完全一致，draft=%s', async (draft) => {
    const d = AnimationDocSchema.parse({ ...fixture([{ ...layer, params: { title: { $param: 'label' }, density: 12 } }]),
      params: [{ key: 'label', type: 'text', label: 'Label', default: 'Hi' }], sounds: [{ id: 's', at: 1, sound: 'test:main' }] });
    const sim = await simulate(d, draft);
    expect(sim.values).toEqual([{ title: 'Bound', density: 12 }]);
    expect(sim.cues).toMatchObject([{ sound: 'test:main', at: 1 }, { sound: 'test:tone', at: 1.5, options: { rate: 2.5, duration: 1, gainKeys: [{ t: 0.2, v: 0.5 }, { t: 0.8, v: 1.2 }] } }]);
    for (const time of [0.5, 1, 2, 3, 2.5, 2]) sim.instance.update(time);
    expect(sim.times).toEqual([0, 2, 3, 2]);
    const holder = sim.scene.children[0]!;
    expect(holder.matrix.elements[0]).toBeCloseTo(0.4);
    expect(holder.matrix.elements[12]).toBeCloseTo(80);
    expect(holder.children[0]).toMatchObject({ material: { opacity: 0.8 } });
    sim.wait();
    expect(sim.instance.pending?.()).toBeInstanceOf(Promise);
    sim.instance.update(3);
    expect(sim.instance.pending?.()).toBeNull();
  });

  it('T-ANIM-207 插到结尾的模板在末帧仍然显示，走到自己的最后一帧', async () => {
    const sim = await simulate(AnimationDocSchema.parse({ ...doc(), duration: 3 }), true);
    for (const time of [2, 3]) sim.instance.update(time);
    expect(sim.times).toEqual([2, 4]);
    expect(sim.scene.children[0]!.visible).toBe(true);
  });

  it('拆开的每半段继续原来时钟，隐藏和静音互相独立', async () => {
    const split = splitLayers(doc(), ['clip'], 1.75, ' B');
    if ('error' in split) throw new Error(split.error);
    const sim = await simulate(AnimationDocSchema.parse(split.doc), true);
    for (const t of [1.25, 1.75, 2, 2.5, 1.25]) sim.instance.update(t);
    expect(sim.times).toEqual([0.5, 1.5, 2, 3, 0.5]);
    const silent = await simulate(doc([{ ...layer, muted: true }, { ...layer, id: 'hidden', hidden: true }]), true);
    silent.instance.update(2);
    expect(silent.cues).toEqual([]);
    expect(silent.times).toEqual([2]);
  });
});

describe('T-ANIM-LAYERS-7 内置人物、血量与文字的实际参数定义', () => {
  function instance(id: string, raw: unknown) {
    const m = TemplateManifestSchema.parse(raw);
    return {
      id, name: id, type: 'template', template: { id: m.id, version: m.version }, props: {},
      params: defaultParams(m.params!, { locale: 'en' }), paramTypes: Object.fromEntries(m.params!.map((p) => [p.key, p.type])),
    };
  }
  const player = { id: 'actor', type: 'player', name: 'A', skin: { source: 'default', model: 'slim' }, props: {} };
  const text = { id: 'text', type: 'text', name: 'B', text: 'First\nSecond', props: {} };
  const skin: TemplateTarget = { kind: 'template', layer: 'first', key: 'skin', type: 'skin' };
  const names: TemplateTarget = { kind: 'template', layer: 'boss', key: 'names', type: 'text' };
  const hp: TemplateTarget = { kind: 'template', layer: 'hp2', key: 'healthTo', type: 'integer' };
  const boss: TemplateTarget = { kind: 'template', layer: 'boss', key: 'to', type: 'number' };
  const fixtureDoc = () => doc([player, text, instance('first', handheld), instance('next', handheld), instance('boss', bossBar), instance('hp1', hudStatus), instance('hp2', hudStatus)]);
  const link = (d: AnimationDoc, k: TemplateTarget, source: string) => AnimationDocSchema.parse(linkTemplateSource(d, k, source, 'Shared'));

  it('玩家皮肤与普通文字图层直接共用，默认情况下另一份同模板实例不变，解除后各自独立', async () => {
    const d = fixtureDoc();
    expect(templateBindingSources(d, skin).map((s) => s.id)).toEqual(['actor']);
    expect(templateBindingSources(d, names).map((s) => s.id)).toEqual(['text']);
    const a = link(link(d, skin, 'actor'), names, 'text');
    expect(a.params).toMatchObject([{ type: 'skin', default: player.skin }, { type: 'text', default: text.text, multiline: true }]);
    expect(paramUsage(a, 'skin')).toBe(2);
    expect(paramUsage(a, 'names')).toBe(2);
    const resolved = resolveDoc(a);
    expect(resolved.layers[2]).toMatchObject({ params: { skin: player.skin } });
    expect(resolved.layers[3]).toMatchObject({ params: { skin: { model: 'wide' } } });
    expect(resolved.layers[4]).toMatchObject({ params: { names: text.text } });
    // 保留参数表，只把交给模拟子引擎的模板层拿出来对比。人物与文字由真实的编辑器求值在上面核对。
    const clips = AnimationDocSchema.parse({ ...a, layers: a.layers.filter((l) => l.type === 'template') });
    for (const draft of [true, false]) {
      const sim = await simulate(clips, draft);
      expect(sim.values).toMatchObject([{ skin: player.skin }, { skin: { model: 'wide' } }, { names: text.text }, { healthTo: 7 }, { healthTo: 7 }]);
    }
    const both = link(a, { ...skin, layer: 'next' }, 'actor');
    expect(both.params).toHaveLength(2);
    expect(paramUsage(both, 'skin')).toBe(3);
    const separate = unbind(both, skin)!;
    const next = updateParam(separate, 'skin', { default: { source: 'default', model: 'wide' } })!;
    expect(resolveDoc(next).layers.slice(2, 4)).toMatchObject([{ params: { skin: { model: 'slim' } } }, { params: { skin: { model: 'wide' } } }]);
    expect(d.params).toHaveLength(0);
  });

  it('血量整数和 Boss 进度都能绑定，只有主动关联的同版本实例共享，错误类型和锁定来源不接受', async () => {
    const d = fixtureDoc();
    expect(templateBindingSources(d, hp).map((s) => s.id)).toEqual(['hp1']);
    expect(linkTemplateSource(d, hp, 'boss', 'Bad')).toBeNull();
    expect(linkTemplateSource(d, names, 'actor', 'Bad')).toBeNull();
    d.layers[0]!.locked = true;
    expect(linkTemplateSource(d, skin, 'actor', 'Bad')).toBeNull();
    const linked = link(d, hp, 'hp1');
    const hpDoc = updateParam(linked, 'healthTo', { default: 11 })!;
    const shared = exposeAsParam(hpDoc, boss, 'Health ratio', 'ratio')!;
    const result = AnimationDocSchema.parse(updateParam(shared.doc, shared.key, { default: 0.65 }));
    expect(bindTo(result, names, shared.key)).toBeNull();
    expect(resolveDoc(result).layers.slice(4)).toMatchObject([{ params: { to: 0.65 } }, { params: { healthTo: 11 } }, { params: { healthTo: 11 } }]);
    const clips = AnimationDocSchema.parse({ ...result, layers: result.layers.filter((l) => l.type === 'template') });
    expect((await simulate(clips, false)).values.slice(2)).toMatchObject([{ to: 0.65 }, { healthTo: 11 }, { healthTo: 11 }]);
  });
});

// 离屏合成的调度（packages/engine/src/compositor.ts，docs/02-engine.md 2.12）：用记录调用的假渲染器核对
// 创建的上限、先画里层、共用的遮罩源每轮只画一次、遮罩源和没画到的合成不显示、环与深度、按这一轮算的显存上限和腾挪、释放。
// 像素结果在 tests/engine/compositor.spec.ts（真实 WebGL2）。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { COMPOSITION_LIMITS, CompositionError, Compositor } from '../../packages/engine/src/compositor';
import { FramePipeline } from '../../packages/engine/src/pipeline';
import { computeStage } from '../../packages/engine/src/stage';
import type { Composition, SetupContext } from '../../packages/template-sdk/src/index';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];
type Scene = InstanceType<typeof THREE.Scene>;
type RT = InstanceType<typeof THREE.WebGLRenderTarget>;

/** 记录渲染调用的假渲染器：每次 render 记下画进哪个目标、画的是哪个场景；onRender 可以在画某个场景时检查状态或抛错 */
function fakeRenderer(maxTexture = 16384) {
  const calls: { target: RT | null; scene: Scene }[] = [];
  let target: RT | null = null;
  const hooks: { onRender: ((scene: Scene) => void) | null } = { onRender: null };
  const renderer = {
    autoClear: true,
    getContext: () => ({ MAX_TEXTURE_SIZE: 1, MAX_RENDERBUFFER_SIZE: 2, getParameter: () => maxTexture }),
    setRenderTarget(t: RT | null) {
      target = t;
    },
    setClearColor() {},
    clear() {},
    render(scene: Scene) {
      calls.push({ target, scene });
      hooks.onRender?.(scene);
    },
    readRenderTargetPixels() {},
  };
  return { renderer, calls, hooks };
}

function setup(output = { width: 192, height: 108, fps: 30 }, maxTexture = 16384) {
  const { renderer, calls, hooks } = fakeRenderer(maxTexture);
  const target = { size: { width: output.width, height: output.height }, supersample: 2 };
  let open = true;
  const stage = computeStage(output);
  const compositor = new Compositor(renderer as never, target, stage, () => open);
  const api = compositor.api();
  const root = new THREE.Scene();
  const scenesRendered = () => calls.map((c) => c.scene);
  return { compositor, api, root, calls, target, stage, renderer, hooks, close: () => (open = false), scenesRendered };
}

const shown = (c: Composition) => ((c.object as InstanceType<typeof THREE.Mesh>).material as InstanceType<typeof THREE.Material>).visible;

describe('T-ENG-COMP-10 创建：只在 setup 里、数量面积单边有上限、默认舞台大小和舞台相机', () => {
  it('默认尺寸与相机、上限', () => {
    const { api, stage, close } = setup();
    expect(api.limits).toEqual(COMPOSITION_LIMITS);
    const c = api.create();
    expect([c.width, c.height]).toEqual([stage.width, stage.height]);
    const cam = c.camera as InstanceType<typeof THREE.OrthographicCamera>;
    expect([cam.left, cam.right, cam.top, cam.bottom]).toEqual([-stage.width / 2, stage.width / 2, stage.height / 2, -stage.height / 2]);
    const p = api.create({ width: 400, height: 300, camera: { fov: 40 } });
    expect(p.camera).toBeInstanceOf(THREE.PerspectiveCamera);
    expect(() => api.create({ width: stage.width * (COMPOSITION_LIMITS.maxSide + 0.1) })).toThrow(RangeError);
    expect(() => api.create({ width: -1 })).toThrow(TypeError);
    expect(() => api.create({ camera: 'fisheye' as never })).toThrow(TypeError);
    // 总面积：每个 16 个舞台，加到上限为止
    const most = { width: stage.width * COMPOSITION_LIMITS.maxSide, height: stage.height * COMPOSITION_LIMITS.maxSide };
    expect(() => { for (let i = 0; i <= COMPOSITION_LIMITS.maxArea / 16; i++) api.create(most); }).toThrow(/area/);
    close();
    expect(() => api.create()).toThrow(/only be called during setup/);
  });

  it('数量上限', () => {
    const { api } = setup();
    for (let i = 0; i < COMPOSITION_LIMITS.maxCount; i++) api.create({ width: 10, height: 10 });
    expect(() => api.create({ width: 10, height: 10 })).toThrow(/too many/);
  });
});

describe('T-ENG-COMP-11 渲染顺序：先画里层，共用遮罩每轮一次，遮罩源与没画到的不显示', () => {
  it('嵌套、链式、共用、隐藏、不透明度 0', () => {
    const { api, root, compositor, scenesRendered } = setup();
    const a = api.create();
    const b = api.create();
    const m = api.create();
    const n = api.create();
    const hidden = api.create();
    const zero = api.create();
    b.object.visible = true;
    a.scene.add(b.object);
    m.setMatte(n);
    a.setMatte(m);
    b.setMatte(m);
    hidden.object.visible = false;
    zero.setOpacity(0);
    root.add(m.object, a.object, hidden.object, zero.object);
    compositor.render(root, 0);
    // b（a 的子合成）先画：先画 b 的遮罩链 n → m，再画 b 并烘遮罩；然后 a（m 已画过，只烘遮罩）
    const order = scenesRendered();
    expect(order.filter((s) => s === n.scene)).toHaveLength(1);
    expect(order.filter((s) => s === m.scene)).toHaveLength(1);
    const idx = (s: Scene) => order.indexOf(s);
    expect(idx(n.scene)).toBeLessThan(idx(m.scene));
    expect(idx(m.scene)).toBeLessThan(idx(b.scene));
    expect(idx(b.scene)).toBeLessThan(idx(a.scene));
    expect(order).not.toContain(hidden.scene);
    expect(order).not.toContain(zero.scene);
    // 烘遮罩的全屏通道：m 一次（n）、b 一次、a 一次
    expect(order.filter((s) => ![a, b, m, n, hidden, zero].some((c) => c.scene === s))).toHaveLength(3);
    expect([shown(a), shown(b), shown(m), shown(n), shown(hidden), shown(zero)]).toEqual([true, true, false, false, false, false]);

    // 去掉 a、b 的遮罩、显示 hidden：m 不再是遮罩源，作为普通合成显示（它自己仍以 n 为遮罩，n 照画不显示）
    a.setMatte(null);
    b.setMatte(null);
    hidden.object.visible = true;
    const before = order.length;
    compositor.render(root, 0.5);
    const next = scenesRendered().slice(before);
    expect(next.filter((s) => s === n.scene)).toHaveLength(1);
    expect(next).toContain(m.scene);
    expect(next).toContain(hidden.scene);
    expect(next).not.toContain(zero.scene);
    expect([shown(a), shown(b), shown(m), shown(n), shown(hidden), shown(zero)]).toEqual([true, true, true, false, true, false]);
  });

  it('环和深度：报对应的错误码，下一轮照常', () => {
    const { api, root, compositor } = setup();
    // 环按 update 结束时的遮罩与包含关系检查，与可见性无关
    const cycle = expect.objectContaining({ code: 'composition-cycle' });
    const user = api.create({ width: 100, height: 100 });
    const m = api.create({ width: 100, height: 100 });
    const w = api.create({ width: 100, height: 100 });
    root.add(user.object);
    user.setMatte(m);
    // 遮罩源以自己为遮罩
    m.setMatte(m);
    expect(() => compositor.render(root, 0)).toThrow(cycle);
    m.setMatte(null);
    expect(() => compositor.render(root, 0)).not.toThrow();
    // 遮罩源的场景里有以它为遮罩的合成
    m.scene.add(w.object);
    w.setMatte(m);
    expect(() => compositor.render(root, 0)).toThrow(CompositionError);
    w.setMatte(null);
    expect(() => compositor.render(root, 0)).not.toThrow();
    // 显示着的合成以自己为遮罩：明确拒绝，不默默画空白
    const self = api.create({ width: 100, height: 100 });
    root.add(self.object);
    self.setMatte(self);
    expect(() => compositor.render(root, 0)).toThrow(cycle);
    self.setMatte(null);
    expect(() => compositor.render(root, 0)).not.toThrow();
    expect(shown(self)).toBe(true);
    // A↔B 互为遮罩：两个都隐藏、都不在场景里也报
    const a = api.create({ width: 100, height: 100 });
    const b = api.create({ width: 100, height: 100 });
    a.setMatte(b);
    b.setMatte(a);
    expect(() => compositor.render(root, 0)).toThrow(cycle);
    root.add(a.object, b.object);
    a.object.visible = false;
    b.setOpacity(0);
    expect(() => compositor.render(root, 0)).toThrow(cycle);
    // update 里切换来源的中间态（A→B、B→A 之后又去掉一个）不算：只看 update 结束时的关系
    b.setMatte(null);
    expect(() => compositor.render(root, 0)).not.toThrow();
    // 互相包含、都不可达也报
    const p = api.create({ width: 100, height: 100 });
    const q = api.create({ width: 100, height: 100 });
    p.scene.add(q.object);
    q.scene.add(p.object);
    expect(() => compositor.render(root, 0)).toThrow(cycle);
    p.object.removeFromParent();
    expect(() => compositor.render(root, 0)).not.toThrow();

    const deep = setup();
    let parent: Scene = deep.root;
    const chain: Composition[] = [];
    for (let i = 0; i <= COMPOSITION_LIMITS.maxDepth; i++) {
      const c = deep.api.create({ width: 10, height: 10 });
      parent.add(c.object);
      parent = c.scene;
      chain.push(c);
    }
    expect(() => deep.compositor.render(deep.root, 0)).toThrow(expect.objectContaining({ code: 'composition-depth' }));
    // 最里层摘掉之后正好 maxDepth 层
    chain[chain.length - 1]!.object.removeFromParent();
    expect(() => deep.compositor.render(deep.root, 0)).not.toThrow();
  });
  it('共用的遮罩源（含子合成）被浅层和最深层同时引用：不论 root 里谁先加，都报 composition-depth', () => {
    for (const shallowFirst of [true, false]) {
      for (const withChild of [true, false]) {
        const { api, root, compositor } = setup();
        const m = api.create({ width: 10, height: 10 });
        if (withChild) m.scene.add(api.create({ width: 10, height: 10 }).object);
        const shallow = api.create({ width: 10, height: 10 });
        shallow.setMatte(m);
        // 第 1 层到第 maxDepth − 1 层的嵌套，最里面放第 maxDepth 层的 deep，它也以 m 为遮罩
        const outer = api.create({ width: 10, height: 10 });
        let parent: Scene = outer.scene;
        for (let level = 2; level < COMPOSITION_LIMITS.maxDepth; level++) {
          const c = api.create({ width: 10, height: 10 });
          parent.add(c.object);
          parent = c.scene;
        }
        const deep = api.create({ width: 10, height: 10 });
        deep.setMatte(m);
        parent.add(deep.object);
        if (shallowFirst) root.add(shallow.object, outer.object);
        else root.add(outer.object, shallow.object);
        const label = `shallow first ${shallowFirst}, matte with child ${withChild}`;
        // m 和 deep 同在第 maxDepth 层；m 里的子合成在第 maxDepth + 1 层
        if (withChild) expect(() => compositor.render(root, 0), label).toThrow(expect.objectContaining({ code: 'composition-depth' }));
        else expect(() => compositor.render(root, 0), label).not.toThrow();
      }
    }
  });
});

describe('T-ENG-COMP-12 显存：按这一轮画到的合成算，不够时腾挪，仍不够报 composition-memory，不降分辨率', () => {
  const UHD = { width: 3840, height: 2160, fps: 30 };
  const stagePixels = 7680 * 4320;

  it('4K：三个舞台大小的合成能同时画，四个报错；轮流画时腾挪，结果与之前渲染过什么无关', () => {
    const { api, root, compositor, calls } = setup(UHD);
    const cs = [api.create(), api.create(), api.create(), api.create()];
    for (const c of cs) root.add(c.object);
    expect(() => compositor.render(root, 0)).toThrow(expect.objectContaining({ code: 'composition-memory' }));
    expect(compositor.allocatedPixels).toBeLessThanOrEqual(COMPOSITION_LIMITS.maxPixels);
    // 任意三个：每一轮都成功，缓冲尺寸是满分辨率
    for (const off of [3, 0, 1, 2, 3]) {
      cs.forEach((c, k) => (c.object.visible = k !== off));
      expect(() => compositor.render(root, 0)).not.toThrow();
      expect(compositor.allocatedPixels).toBeLessThanOrEqual(COMPOSITION_LIMITS.maxPixels);
      const last = calls.slice(-3).map((c) => c.target!);
      for (const t of last) expect([t.width, t.height]).toEqual([7680, 4320]);
    }
    expect(compositor.allocatedPixels).toBe(3 * stagePixels);
    // 四个同时：不论之前分配了什么，都报错
    for (const c of cs) c.object.visible = true;
    expect(() => compositor.render(root, 0)).toThrow(expect.objectContaining({ code: 'composition-memory' }));
  });

  it('很久没画到的合成放掉缓冲，再画到时照常；几百个轮流画也不超过正在画的那些', () => {
    const { api, root, compositor } = setup();
    const cs = Array.from({ length: 300 }, () => api.create());
    for (const c of cs) root.add(c.object);
    const only = (k: number) => {
      cs.forEach((c, i) => (c.object.visible = i === k));
      compositor.render(root, 0);
    };
    only(0);
    const one = compositor.allocatedPixels;
    only(1);
    expect(compositor.allocatedPixels).toBe(one * 2);
    for (let i = 0; i < 300; i++) only(1);
    expect(compositor.allocatedPixels).toBe(one);
    only(0);
    expect(shown(cs[0]!)).toBe(true);
    expect(compositor.allocatedPixels).toBe(one * 2);
  });

  it('装载时的估算、超出显卡尺寸报 composition-size、预览改尺寸后按新的密度重新分配', () => {
    const { api, root, compositor, target, calls } = setup({ width: 1920, height: 1080, fps: 30 }, 8192);
    const c = api.create({ width: 1920 * 2.5, height: 1080 });
    root.add(c.object);
    expect(compositor.pixelsAt(1920, 1080, 2)).toBe(9600 * 2160);
    expect(() => compositor.render(root, 0)).toThrow(expect.objectContaining({ code: 'composition-size' }));
    target.size.width = 960;
    target.size.height = 540;
    compositor.render(root, 0);
    const t = calls[calls.length - 1]!.target!;
    expect([t.width, t.height]).toEqual([4800, 1080]);
  });
});

describe('T-ENG-COMP-13 释放', () => {
  it('dispose 释放缓冲、材质、几何体与场景内容，摘下 object，去掉引用它的遮罩，之后调用抛错', () => {
    const { api, root, compositor } = setup();
    const user = api.create();
    const m = api.create();
    const content = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.MeshBasicMaterial());
    let disposed = 0;
    content.geometry.addEventListener('dispose', () => disposed++);
    content.material.addEventListener('dispose', () => disposed++);
    m.scene.add(content);
    user.setMatte(m);
    root.add(user.object, m.object);
    compositor.render(root, 0);
    const before = compositor.allocatedPixels;
    expect(before).toBeGreaterThan(0);
    m.dispose();
    expect(disposed).toBe(2);
    expect(m.object.parent).toBeNull();
    expect(compositor.count).toBe(1);
    expect(compositor.allocatedPixels).toBeLessThan(before);
    expect(() => m.setOpacity(1)).toThrow(/disposed/);
    expect(() => user.setMatte(m)).toThrow(/disposed/);
    m.dispose();
    compositor.render(root, 0);
    expect(shown(user)).toBe(true);
    compositor.dispose();
    expect(compositor.count).toBe(0);
    expect(compositor.allocatedPixels).toBe(0);
    expect(user.object.parent).toBeNull();
  });

  it('setMatte 只认 ctx.compositions 创建的合成，混合方式与遮罩模式只认列出的值', () => {
    const { api } = setup();
    const c = api.create();
    expect(() => c.setMatte({} as Composition)).toThrow(TypeError);
    expect(() => c.setMatte(c, 'luma' as never)).toThrow(RangeError);
    expect(() => c.setBlend('unknown' as never)).toThrow(RangeError);
    expect(() => c.setCamera({} as never)).toThrow(TypeError);
    c.setBlend('screen');
    c.setCamera(new THREE.PerspectiveCamera());
    expect(c.camera).toBeInstanceOf(THREE.PerspectiveCamera);
    expect(Object.isFrozen(c)).toBe(true);
  });
  it('T-ENG-COMP-15 setEffects 校验并钳住取值；开着效果时多一个同尺寸缓冲、每轮多两遍，计入显存，关掉后不再画效果', () => {
    const { api, root, compositor, calls } = setup();
    const c = api.create();
    root.add(c.object);
    expect(() => c.setEffects(null as never)).toThrow(TypeError);
    compositor.render(root, 0);
    const plainPixels = compositor.allocatedPixels;
    const plainCalls = calls.length;
    c.setEffects({ blur: 9999, glow: -3, glowRadius: Number.NaN });
    compositor.render(root, 0);
    // 只开模糊：多一个缓冲、多两遍（横向、纵向）
    expect(compositor.allocatedPixels).toBe(plainPixels * 2);
    expect(calls.length - plainCalls).toBe(1 + 2);
    const before = calls.length;
    c.setEffects({ glow: 2 });
    compositor.render(root, 0);
    expect(calls.length - before).toBe(1 + 2);
    const both = calls.length;
    c.setEffects({ blur: 10, glow: 1 });
    compositor.render(root, 0);
    expect(calls.length - both).toBe(1 + 4);
    const off = calls.length;
    c.setEffects({});
    compositor.render(root, 0);
    expect(calls.length - off).toBe(1);
    compositor.dispose();
    expect(compositor.allocatedPixels).toBe(0);
    expect(() => c.setEffects({ blur: 1 })).toThrow(/disposed/);
  });
  it('T-ENG-COMP-15 效果的额外缓冲计入显存上限：4K 下两个开着模糊的舞台合成超限，明确报 composition-memory；关掉效果后照常', () => {
    const { api, root, compositor } = setup({ width: 3840, height: 2160, fps: 30 });
    const a = api.create();
    const b = api.create();
    root.add(a.object, b.object);
    compositor.render(root, 0);
    a.setEffects({ blur: 10 });
    b.setEffects({ glow: 1 });
    let error: unknown;
    try {
      compositor.render(root, 0);
    } catch (e) {
      error = e;
    }
    expect(error).toMatchObject({ code: 'composition-memory' });
    expect(String((error as Error).message)).toMatch(/more than the limit/);
    a.setEffects({});
    b.setEffects({});
    expect(() => compositor.render(root, 0)).not.toThrow();
    expect(compositor.allocatedPixels).toBeLessThanOrEqual(COMPOSITION_LIMITS.maxPixels);
    compositor.dispose();
  });
  it('模板代码运行时读不到缓冲：画完显示期间才有贴图，unbind 与出错时清掉；uniforms 冻结，换材质也截不到', () => {
    const { api, root, compositor } = setup();
    const outer = api.create();
    const inner = api.create();
    outer.scene.add(inner.object);
    root.add(outer.object);
    const material = (c: Composition) => (c.object as InstanceType<typeof THREE.Mesh>).material as InstanceType<typeof THREE.ShaderMaterial>;
    const tex = (c: Composition) => (material(c).uniforms.tMap as { value: unknown }).value;
    compositor.render(root, 0);
    expect(tex(outer)).not.toBeNull();
    expect(tex(inner)).not.toBeNull();
    compositor.unbind();
    expect([tex(outer), tex(inner), shown(outer), shown(inner)]).toEqual([null, null, false, false]);
    // 外层出错（环）时，已经画好的里层也不留引用
    compositor.render(root, 0);
    outer.setMatte(outer);
    expect(() => compositor.render(root, 0)).toThrow(CompositionError);
    expect([tex(outer), tex(inner)]).toEqual([null, null]);
    outer.setMatte(null);
    // 换掉 uniforms 条目（例如换成带 setter 的对象）不行
    const uniforms = material(outer).uniforms;
    expect(() => {
      uniforms.tMap = { value: null };
    }).toThrow(TypeError);
    expect(() => {
      (uniforms.tMap as { value: unknown }).value = 1;
    }).toThrow(TypeError);
    // 换掉 object 的材质或整个 uniforms：引擎只写自己的材质，模板的对象收不到贴图
    let stolen: unknown = null;
    const trap = { tMap: { get value() { return null; }, set value(v: unknown) { stolen = v; } } };
    material(outer).uniforms = trap;
    (inner.object as InstanceType<typeof THREE.Mesh>).material = new THREE.ShaderMaterial({ uniforms: trap });
    compositor.render(root, 0);
    expect(stolen).toBeNull();
  });
  it('主管线的 afterScene：每个子帧主场景画完立即清掉引用（含最后一个子帧），update 或主场景渲染抛错时也清掉', () => {
    const { api, root, compositor, renderer, hooks, target } = setup();
    const outer = api.create();
    const inner = api.create();
    outer.scene.add(inner.object);
    root.add(outer.object);
    const tex = (c: Composition) => (((c.object as InstanceType<typeof THREE.Mesh>).material as InstanceType<typeof THREE.ShaderMaterial>).uniforms.tMap as { value: unknown }).value;
    const pipeline = new FramePipeline(renderer as never, target.size.width, target.size.height, true);
    const camera = new THREE.OrthographicCamera();
    const seen: unknown[][] = [];
    let failAt = -1;
    let updates = 0;
    hooks.onRender = (scene) => {
      if (scene !== root) return;
      seen.push([tex(outer), tex(inner)]);
      if (updates - 1 === failAt) throw new Error('main scene failed');
    };
    const options = (times: number[], throwInUpdate = -1) => ({
      scene: root,
      camera,
      times,
      update: (t: number) => {
        // 每个子帧的 update 开头（模板代码运行的时刻）都应当读不到缓冲
        expect([tex(outer), tex(inner)]).toEqual([null, null]);
        updates++;
        compositor.render(root, t);
        if (updates - 1 === throwInUpdate) throw new Error('update failed after compositing');
      },
      afterScene: () => compositor.unbind(),
    });
    // 正常：8 个子帧，主场景渲染时两层都绑着，结束后（最后一个子帧之后）立即为空
    pipeline.renderToPixels(options([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7]), 'straight', [0, 0, 0]);
    expect(seen).toHaveLength(8);
    for (const s of seen) expect(s.every((v) => v !== null)).toBe(true);
    expect([tex(outer), tex(inner)]).toEqual([null, null]);
    // 主场景渲染在第 3 个子帧抛错
    updates = 0;
    failAt = 2;
    expect(() => pipeline.renderToPixels(options([0, 0.1, 0.2, 0.3]), 'straight', [0, 0, 0])).toThrow(/main scene failed/);
    expect([tex(outer), tex(inner)]).toEqual([null, null]);
    // 合成画完之后 update 抛错（主场景没画）
    updates = 0;
    failAt = -1;
    expect(() => pipeline.renderToPixels(options([0, 0.1], 1), 'straight', [0, 0, 0])).toThrow(/update failed/);
    expect([tex(outer), tex(inner)]).toEqual([null, null]);
    pipeline.dispose();
  });
});


it('T-ANIM-61 同尺寸高级混合共用一张背景，计入像素限制，切回普通混合释放', () => {
  const { api, compositor, root, target } = setup();
  const a = api.create();
  const b = api.create();
  root.add(a.object, b.object);
  a.setBlend('overlay');
  b.setBlend('softLight');
  const pixels = target.size.width * target.size.height * 4;
  compositor.render(root, 0);
  expect(compositor.allocatedPixels).toBe(3 * pixels);
  expect(compositor.pixelsAt(target.size.width, target.size.height, 2)).toBe(3 * pixels);
  const snapshot = (a.object as InstanceType<typeof THREE.Mesh>).material as InstanceType<typeof THREE.ShaderMaterial>;
  expect(snapshot.uniforms.tBackdrop!.value).toBeTruthy();
  compositor.unbind();
  expect(snapshot.uniforms.tBackdrop!.value).toBeNull();
  a.setBlend('normal');
  b.setBlend('screen');
  compositor.render(root, 1);
  expect(compositor.allocatedPixels).toBe(2 * pixels);
  a.setBlend('difference');
  root.add(api.create().object);
  target.size = { width: 3840, height: 2160 };
  expect(() => compositor.render(root, 0)).toThrow(CompositionError);
  compositor.dispose();
  expect(compositor.allocatedPixels).toBe(0);
});

it('T-ANIM-62 命中跳过子帧但仍输出画面，最近访问、尺寸变化、超限与失败处理', () => {
  const { renderer, calls } = fakeRenderer();
  const pipeline = new FramePipeline(renderer as never, 1920, 1080, false);
  let updates = 0;
  const opts = { scene: new THREE.Scene(), camera: new THREE.Camera(), times: [0, 0.01], update: () => { updates++; } };
  const draw = (key: string) => pipeline.renderToCanvas(opts, key);
  expect(draw('a')).toBe(false);
  expect(draw('b')).toBe(false);
  const count = calls.length;
  expect(draw('a')).toBe(true);
  expect(calls.length).toBe(count + 1);
  expect(updates).toBe(4);
  // 1080p 最多留三帧。用过 a 后，最先被挤出去的是 b。
  draw('c');
  draw('d');
  expect(draw('a')).toBe(true);
  expect(draw('b')).toBe(false);
  pipeline.clearPreviewFrames();
  expect(draw('b')).toBe(false);
  pipeline.setSize(216, 216);
  expect(draw('b')).toBe(false);
  expect(() => pipeline.renderToCanvas({ ...opts, update: () => { throw new Error('failed'); } }, 'error')).toThrow('failed');
  expect(draw('error')).toBe(false);
  pipeline.setSize(3840, 2160);
  expect(draw('d')).toBe(false);
  expect(draw('d')).toBe(false);
  pipeline.dispose();
});

it('T-ANIM-64 调色在显示时做、不占缓冲；投影模糊另占一个同尺寸缓冲、多两遍，半径 0 时直接取自己的缓冲；读取边界同 tMap', () => {
  const { api, compositor, root, calls } = setup();
  const c = api.create();
  root.add(c.object);
  const u = ((c.object as InstanceType<typeof THREE.Mesh>).material as InstanceType<typeof THREE.ShaderMaterial>).uniforms as Record<string, { value: unknown }>;
  compositor.render(root, 0);
  const plain = compositor.allocatedPixels;
  const base = calls.length;
  // 调色：钳住取值，只改显示材质的参数，不多画也不多占
  c.setEffects({ brightness: 5, contrast: -9, hue: 270, saturation: Number.NaN, tint: 2, tintColor: 0xff0000 });
  compositor.render(root, 0);
  expect(calls.length - base).toBe(1);
  expect(compositor.allocatedPixels).toBe(plain);
  expect(u.uColorOn!.value).toBe(1);
  expect(u.uAdjust!.value).toEqual([1, -1, Math.PI, 0]);
  expect(u.uTint!.value).toEqual([1, 0, 0, 1]);
  expect(u.uShadowOn!.value).toBe(0);
  c.setEffects({ tintColor: 0xff0000 });
  expect(u.uColorOn!.value).toBe(0);
  // 投影：半径 0 时取合成自己的缓冲
  c.setEffects({ shadow: 0.5, shadowRadius: 0, shadowX: 2000, shadowY: -96, shadowColor: 0xffffff });
  const r0 = calls.length;
  compositor.render(root, 0);
  expect(calls.length - r0).toBe(1);
  expect(compositor.allocatedPixels).toBe(plain);
  expect(u.tShadow!.value).toBe(u.tMap!.value);
  expect(u.uShadowOn!.value).toBe(1);
  expect(u.uShadow!.value).toEqual([1, 1, 1, 0.5]);
  expect(u.uShadowShift!.value).toEqual([1000 / c.width, -96 / c.height]);
  // 有模糊半径：多两遍，多 scratch 和 shade 两个缓冲；显示取 shade
  c.setEffects({ shadow: 1, shadowRadius: 8 });
  const r1 = calls.length;
  compositor.render(root, 0);
  expect(calls.length - r1).toBe(1 + 2);
  expect(compositor.allocatedPixels).toBe(plain * 3);
  expect(u.tShadow!.value).not.toBe(u.tMap!.value);
  compositor.unbind();
  expect([u.tShadow!.value, u.uShadowOn!.value]).toEqual([null, 0]);
  // 关掉后立即还回
  c.setEffects({});
  compositor.render(root, 0);
  expect(compositor.allocatedPixels).toBe(plain);
  expect(u.uShadowOn!.value).toBe(0);
  expect(() => {
    u.tShadow = { value: null };
  }).toThrow(TypeError);
  compositor.dispose();
  expect(compositor.allocatedPixels).toBe(0);
});

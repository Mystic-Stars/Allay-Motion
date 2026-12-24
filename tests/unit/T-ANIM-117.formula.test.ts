import { describe, expect, it } from 'vitest';
import { animationTemplateCode } from '../../apps/desktop/src/shared/animation/compile';
import { evalFormula, FORMULA_MAX, FORMULA_NAMES, isInputName, parseFormula } from '../../apps/desktop/src/shared/animation/formula';
import { fieldIssues } from '../../apps/desktop/src/shared/animation/issues';
import { duplicateLayers, removeLayer } from '../../apps/desktop/src/shared/animation/layers';
import { canLink, formulaProblems, linkedFrame } from '../../apps/desktop/src/shared/animation/property-links';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { apply, layerFrames } from '../../apps/desktop/src/shared/animation/stage-geometry';
import { pos, runAnimation, THREE } from './helpers/anim-runtime';

const layer = (id: string, patch: Record<string, unknown> = {}) => ({ id, name: id, type: 'rect', props: {}, ...patch });
const raw = (...layers: unknown[]) => ({ ...newAnimationDoc('Formula'), duration: 1, layers });
const doc = (...layers: unknown[]) => AnimationDocSchema.parse(raw(...layers));
const formula = (text: string, inputs: Record<string, [string, string]> = {}) => ({ formula: text, inputs: Object.fromEntries(Object.entries(inputs).map(([k, [source, prop]]) => [k, { source, prop }])) });
const linear = () => (v: number) => v;
const calc = (text: string, values: Record<string, number> = {}, t = 0) => {
  const f = parseFormula(text, Object.keys(values));
  if (!f.ok) return f.code;
  let problem: string | undefined;
  const v = evalFormula(f.root, t, (name, back) => values[name]! - back, (p) => (problem = p));
  return problem ?? v;
};
const issues = (...layers: unknown[]) => {
  const r = AnimationDocSchema.safeParse(raw(...layers));
  return r.success ? [] : fieldIssues(r.error);
};
const ramp = { keys: [{ t: 0, v: 0 }, { t: 1, v: 100 }] };

describe('T-ANIM-117 属性链接的算式', () => {
  it('优先级、括号、负号、函数和时间', () => {
    for (const [text, want] of [
      ['1 + 2 * 3', 7], ['(1 + 2) * 3', 9], ['8 / 4 / 2', 1], ['2 - 3 - 4', -5], ['-2 * -3', 6], ['--2', 2], ['.5 + 1e2', 100.5],
      ['t * 2', 1], ['a - b', 7], ['min(3, a, b)', 3], ['max(a, b)', 10], ['clamp(a, 0, 5)', 5], ['clamp(a, 5, 0)', 5], ['clamp(-1, 0, 5)', 0],
      ['remap(a, 0, 20, 100, 200)', 150], ['lerp(b, a, 0.5)', 6.5], ['mod(-1, 4)', 3], ['fract(2.25)', 0.25], ['pow(2, 10)', 1024], ['abs(-3)', 3], ['sign(-3)', -1],
      ['round(2.4) + floor(2.9) + ceil(2.1)', 7], ['delay(a, 0.5)', 9.5], ['sqrt(9)', 3],
    ] as const) expect(calc(text, { a: 10, b: 3 }, 0.5), text).toBeCloseTo(want);
    expect(calc('sin(pi / 2) + cos(0) + tan(0)')).toBeCloseTo(2);
  });

  it('写错时说出哪里错；除以零、没有结果各有各的错误', () => {
    const at = (text: string, inputs: string[] = ['a']) => {
      const r = parseFormula(text, inputs);
      return r.ok ? null : [r.code, r.at, r.token];
    };
    expect(at('')).toEqual(['empty', 0, '']);
    expect(at('a +')).toEqual(['end', 3, '']);
    expect(at('(a')).toEqual(['end', 2, '']);
    expect(at('a a')).toEqual(['syntax', 2, 'a']);
    expect(at('a ; 1')).toEqual(['char', 2, ';']);
    expect(at('a + b')).toEqual(['name', 4, 'b']);
    expect(at('foo(1)')).toEqual(['call', 0, 'foo']);
    expect(at('clamp(a, 1)')).toEqual(['args', 0, 'clamp']);
    expect(at('sin')).toEqual(['args', 0, 'sin']);
    expect(at('delay(a + 1, 1)')).toEqual(['delay', 0, 'delay']);
    expect(at('1 + a / (2 - 2)')).toEqual(['zero', 6, '']);
    expect(at('mod(1, 0)')).toEqual(['zero', 0, 'mod']);
    expect(at('1'.repeat(FORMULA_MAX.chars + 1))?.[0]).toBe('long');
    expect(at(`${'('.repeat(60)}1${')'.repeat(60)}`)?.[0]).toBe('complex');
    expect(at(Array(150).fill('1').join('+'))?.[0]).toBe('complex');
    expect(calc('1 / a', { a: 0 })).toBe('zero');
    expect(calc('remap(1, a, a, 0, 1)', { a: 2 })).toBe('zero');
    expect(calc('sqrt(a)', { a: -1 })).toBe('number');
    expect(calc('pow(a, 999)', { a: 1e9 })).toBe('number');
  });

  it('不是代码：原型上的名字、属性访问、字符串、赋值都不认', () => {
    for (const text of ['constructor(1)', 'toString', '__proto__', 'a.b', 'a["x"]', '"x"', 'a = 1', 'globalThis', 'self', '`1`', 'a => 1', '1 // x', 'eval(1)']) expect(parseFormula(text, ['a']).ok, text).toBe(false);
    for (const name of ['t', 'pi', 'sin', 'delay', '1a', 'a-b', '__proto__', '']) expect(isInputName(name), name).toBe(false);
    const code = animationTemplateCode(doc(layer('a', { links: { x: formula('1 + 1') } })));
    expect(code).not.toMatch(/\beval\(|new Function|^export (?!default)/m);
    expect(FORMULA_NAMES).toContain('remap');
  });

  it('文档校验：循环、缺来源、超长、读得太多，都指到那一条', () => {
    const cycle = [layer('a', { links: { x: formula('delay(b, 1)', { b: ['b', 'y'] }) } }), layer('b', { links: { y: { source: 'a', prop: 'x' } } })];
    expect(issues(...cycle)).toMatchObject([{ path: 'layers.0.links.x', message: 'property links form a cycle' }]);
    expect(issues(layer('a', { links: { x: formula('a', { a: ['a', 'x'] }) } }))).toMatchObject([{ message: 'property links form a cycle' }]);
    expect(issues(layer('a', { links: { x: formula('b', { b: ['zz', 'y'] }) } }))).toMatchObject([{ path: 'layers.0.links.x', message: expect.stringContaining('zz.y') }]);
    expect(issues(layer('a', { links: { x: formula('1 +') } }))).toMatchObject([{ path: 'layers.0.links.x.formula', message: expect.stringContaining('character 4') }]);
    expect(issues(layer('a', { links: { x: formula('2 / 0') } }))).toMatchObject([{ message: expect.stringContaining('division by zero') }]);
    expect(issues(layer('a', { links: { x: formula('1'.repeat(501)) } }))[0]!.message).toContain('500');
    expect(issues(layer('a', { links: { x: { ...formula('1'), code: 'x' } } }))).toHaveLength(1);
    // 每一层都把上一层读十次：第三层是一千多
    const ten = Array(10).fill('a').join('+');
    const chain = (n: number) => Array.from({ length: n }, (_, i) => layer(`l${i}`, i === 0 ? {} : { links: { x: formula(ten, { a: [`l${i - 1}`, 'x'] }) } }));
    expect(issues(...chain(3))).toEqual([]);
    expect(issues(...chain(4))).toMatchObject([{ path: 'layers.3.links.x', message: expect.stringContaining('1000') }]);
    // 普通链接接着算式也查得出环
    const d = doc(layer('a', { links: { x: formula('p + q', { p: ['b', 'x'], q: ['c', 'y'] }) } }), layer('b'), layer('c'));
    expect(canLink(d.layers, 'c', 'y', d.layers[0]!, 'x')).toBe(false);
    expect(canLink(d.layers, 'c', 'x', d.layers[0]!, 'x')).toBe(true);
  });

  it('舞台和模板一致，乱序采样也一样；延迟跟随按来源自己的时钟，跨子合成也对', async () => {
    const d = doc(
      layer('late', { links: { x: formula('delay(a, 0.25)', { a: ['ball', 'x'] }), y: formula('t * 10 + clamp(a, 0, 40)', { a: ['ball', 'x'] }) } }),
      layer('chain', { links: { x: formula('delay(a, 0.25) * 2', { a: ['late', 'x'] }) } }),
      layer('inner', { links: { x: formula('delay(a, 0.25)', { a: ['deep', 'x'] }) } }),
      layer('ball', { props: { x: ramp } }),
      layer('deep', { parent: 'g', props: { x: ramp } }),
      layer('g', { type: 'group', composite: true, remap: { keys: [{ t: 0, v: 1 }, { t: 1, v: 0 }] } }),
    );
    const run = await runAnimation(d);
    for (const [t, late, y, chain, inner] of [[0.75, 50, 47.5, 50, 50], [0.1, 0, 11, 0, 100], [1, 75, 50, 100, 25], [0.5, 25, 45, 0, 75], [0.75, 50, 47.5, 50, 50]] as const) {
      run.instance.update(t);
      const frames = layerFrames(resolveDoc(d), t, linear, 1080, true);
      for (const [i, x] of [late, chain, inner].entries()) {
        expect(pos(run.drawn[i]!.matrix()).x, `${t} ${i}`).toBeCloseTo(x);
        expect(frames[i]!.offset.x, `${t} ${i}`).toBeCloseTo(x);
      }
      expect(pos(run.drawn[0]!.matrix()).y).toBeCloseTo(y);
      expect(frames[0]!.offset.y).toBeCloseTo(y);
    }
  });

  it('T-ANIM-154 分轴缩放和挤压拉伸能读能写，延迟取值也对：图层、子图层、骨骼，舞台和模板一致', async () => {
    const poses: Record<string, { scale: number | number[] }>[] = [];
    const model = async () => ({ object: new THREE.Group(), bones: ['arm'], animations: [], setPose: (p: { bones?: (typeof poses)[number] }) => void (p.bones && poses.push(structuredClone({ ...p.bones }))) });
    const half = (prop: string) => formula('delay(a, 0.25) * 2', { a: ['src', prop] });
    const grow = (from: number, to: number) => ({ keys: [{ t: 0, v: from }, { t: 1, v: to }] });
    const links = { scaleX: half('scaleX'), scaleY: half('scaleY'), scaleZ: half('scaleZ'), stretch: half('stretch') };
    const d = doc(
      layer('src', { props: { scaleX: grow(1, 2), scaleY: grow(2, 3), scaleZ: grow(3, 4), stretch: grow(1, 5) } }),
      layer('box', { type: 'group', links }),
      layer('dot', { parent: 'box', props: { x: 50, y: 20 } }),
      layer('read', { links: { x: formula('delay(a, 0.25) + b * 10', { a: ['box', 'scaleY'], b: ['box', 'stretch'] }) } }),
      layer('m', { type: 'model', model: 'c'.repeat(64), size: 100 }),
      layer('b', { type: 'bone', bone: 'arm', parent: 'm', links }),
    );
    const run = await runAnimation(d, {}, undefined, { model: model as never });
    for (const t of [0.75, 0.25, 1, 0.75]) {
      const at = (from: number, slope: number, back: number) => 2 * (from + slope * Math.max(0, t - back));
      const [x, y, z, k] = [at(1, 1, 0.25), at(2, 1, 0.25), at(3, 1, 0.25), at(1, 4, 0.25)];
      const want = [x / Math.sqrt(k), y * k, z / Math.sqrt(k)];
      run.instance.update(t);
      const frames = layerFrames(resolveDoc(d), t, linear, 1080, true);
      const index = (id: string) => d.layers.findIndex((l) => l.id === id);
      const drawn = run.drawn.map((l) => pos(l.matrix()));
      // 子图层的位置跟着父级的拉伸走
      const dot = apply(frames[index('dot')]!.world, 0, 0);
      expect(dot.x, `${t}`).toBeCloseTo(50 * want[0]!);
      expect(dot.y, `${t}`).toBeCloseTo(20 * want[1]!);
      expect(drawn.some((p) => Math.abs(p.x - 50 * want[0]!) < 1e-6 && Math.abs(p.y - 20 * want[1]!) < 1e-6), `${t}`).toBe(true);
      const read = at(2, 1, 0.5) + k * 10;
      expect(apply(frames[index('read')]!.world, 0, 0).x, `${t}`).toBeCloseTo(read);
      expect(drawn.some((p) => Math.abs(p.x - read) < 1e-6), `${t}`).toBe(true);
      (poses.at(-1)!.arm!.scale as number[]).forEach((v, i) => expect(v, `${t} ${i}`).toBeCloseTo(want[i]!));
    }
  });

  it('碎裂取碎开那一刻的骨骼姿势：算式、延迟、来源在别的子合成里，都和那一刻照常画的一样', async () => {
    const poses: Record<string, { rotation: number[] }>[] = [];
    const open = async (shatter: object | null, extra: Record<string, unknown>[], links: Record<string, unknown>, parent?: string) => {
      poses.length = 0;
      const model = async () => ({
        object: new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())), bones: ['arm'], animations: [],
        setPose: (p: { bones?: (typeof poses)[number] }) => void (p.bones && poses.push(structuredClone({ ...p.bones }))),
      });
      const layers = [
        layer('m', { type: 'model', model: 'c'.repeat(64), size: 100, ...(parent && { parent }), ...(shatter && { shatter }) }),
        layer('b', { type: 'bone', bone: 'arm', parent: 'm', links }), layer('ball', { props: { x: ramp } }), ...extra,
      ];
      return runAnimation(doc(...layers), {}, undefined, { model: model as never });
    };
    const last = () => poses.at(-1)!.arm!.rotation;
    const links = { rotX: formula('delay(a, 0.25) * 2 + t', { a: ['ball', 'x'] }), rotY: formula('clamp(a, 0, 30)', { a: ['deep', 'x'] }), rotZ: { source: 'deep', prop: 'x', factor: 1, offset: 5 } };
    const deep = layer('deep', { parent: 'g', props: { x: ramp } });
    const reversed = layer('g', { type: 'group', composite: true, remap: { keys: [{ t: 0, v: 1 }, { t: 1, v: 0 }] } });
    const cases: [number, Record<string, unknown>[], string | undefined, number, number[]][] = [
      // 模型在最外面，来源在倒着放的子合成里
      [0.6, [deep, reversed], undefined, 0.6, [70.6, 30, 45]],
      // 模型在晚 0.2 秒开始的合成里：里面的 0.5 秒是整段的 0.7 秒
      [0.5, [deep, reversed, layer('late', { type: 'group', composite: true, offset: 0.2 })], 'late', 0.7, [90.5, 30, 35]],
      // 模型自己也在倒着放的合成里：里面的 0.4 秒是整段的 0.6 秒
      [0.4, [deep, reversed], 'g', 0.6, [70.4, 30, 45]],
    ];
    for (const [at, extra, parent, outer, want] of cases) {
      // 装好时先摆成碎开那一刻的姿势再切
      await open({ at }, extra, links, parent);
      const broken = poses[0]!.arm!.rotation;
      const whole = await open(null, extra, links, parent);
      whole.instance.update(outer);
      for (const k of [0, 1, 2]) {
        expect(broken[k], `${outer} ${k}`).toBeCloseTo(want[k]!);
        expect(last()[k], `${outer} ${k}`).toBeCloseTo(want[k]!);
      }
    }
  });

  it('某一刻除以零：那一刻用属性原来的值，并查得出是第几秒', async () => {
    const d = doc(layer('a', { props: { x: 7 }, links: { x: formula('100 / (b - 50)', { b: ['b', 'x'] }) } }), layer('b', { props: { x: ramp } }));
    const run = await runAnimation(d);
    run.instance.update(0.5);
    expect(pos(run.drawn[0]!.matrix()).x).toBeCloseTo(7);
    run.instance.update(0.6);
    expect(pos(run.drawn[0]!.matrix()).x).toBeCloseTo(10);
    expect(linkedFrame(resolveDoc(d), 0.5, linear).layers[0]!.props.x).toBe(7);
    expect(formulaProblems(resolveDoc(d), linear, 60)).toEqual([{ layer: 'a', prop: 'x', t: 0.5, problem: 'zero' }]);
    expect(formulaProblems(resolveDoc(d), linear, 60, { layer: 'b', prop: 'x' })).toEqual([]);
  });

  it('复制时输入跟着换成副本，删掉任何一个来源就恢复原来的属性；算式文字不变', () => {
    const d = doc(layer('a', { props: { x: 7 }, links: { x: formula('p + q', { p: ['b', 'x'], q: ['c', 'x'] }) } }), layer('b'), layer('c'));
    const copy = duplicateLayers(d, ['a', 'b'], '+')!;
    expect(copy.doc.layers.find((l) => l.id === copy.ids[0])!.links!.x).toEqual(formula('p + q', { p: [copy.ids[1]!, 'x'], q: ['c', 'x'] }));
    const removed = removeLayer(d, 'c')!;
    expect(removed.layers[0]).toMatchObject({ props: { x: 7 } });
    expect(removed.layers[0]).not.toHaveProperty('links');
  });
});

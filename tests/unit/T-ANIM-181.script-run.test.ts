// 动画脚本的运行（docs/animation-editor.md 第 15 节）：文档 → 生成的 template.js → 假的 ctx。
import { describe, expect, it } from 'vitest';
import { animationTemplateCode } from '../../apps/desktop/src/shared/animation/compile';
import { AnimationDocSchema, newAnimationDoc, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { pos, runAnimation, type Run } from './helpers/anim-runtime';

const block = (id: string, props: object = {}, extra: object = {}) => ({ id, name: `${id} name`, type: 'block', block: 'minecraft:stone', size: 100, props, ...extra });
const doc = (code: string | null, layers: object[], extra: object = {}): AnimationDoc =>
  AnimationDocSchema.parse({ ...newAnimationDoc('A', 'B'), duration: 2, cutTime: 1, layers, ...(code !== null && { script: { code } }), ...extra });
const run = (code: string, layers: object[], extra: object = {}) => runAnimation(doc(code, layers, extra));
const at = (r: Run, t: number) => {
  r.instance.update(t);
  return r.drawn.map((d) => pos(d.matrix()).toArray().map((v) => Math.round(v * 1000) / 1000));
};
const xs = (r: Run, t: number) => at(r, t).map((p) => p[0]);
const ramp = { x: { keys: [{ t: 0, v: 0, ease: 'linear' }, { t: 2, v: 200 }] } };

describe('T-ANIM-181 脚本的运行', () => {
  it('写过的以脚本为准，没写的照旧；读到的是关键帧的值，可以在上面加', async () => {
    const r = await run(`onFrame((t) => { layer('a').y = t * 10; layer('b name').x += 5; });`, [block('a', ramp), block('b', ramp)]);
    expect(at(r, 1)).toEqual([[100, 10, 0], [105, 0, 0]]);
    expect(at(r, 2)[1]![0]).toBe(205);
  });

  it('写的值只在这一帧有效：条件不成立时回到关键帧，乱序取帧结果一致', async () => {
    const r = await run(`onFrame((t) => { if (t > 1) layer('a').x = 999; });`, [block('a', ramp)]);
    const seen = [1.5, 0.5, 1, 1.5, 0.5].map((t) => xs(r, t)[0]);
    expect(seen).toEqual([999, 50, 100, 999, 50]);
  });

  it('链接到脚本控制的属性时跟着脚本走', async () => {
    const r = await run(`onFrame((t) => { layer('a').x = t * 7; });`, [block('a'), block('b', {}, { links: { x: { source: 'a', prop: 'x', factor: 2 } } })]);
    expect(xs(r, 1)).toEqual([7, 14]);
  });

  it('100 份副本各自写，方块按次序循环，delay 让每份晚开始', async () => {
    const r = await run(
      `const cubes = copies('a', 100, { delay: 0.01, blocks: ['minecraft:stone', 'minecraft:dirt'] });
       onFrame((t) => { for (const c of cubes) c.y = c.index * 10 + t; });`,
      [block('a', ramp)],
    );
    r.instance.update(1);
    const shown = r.drawn.filter((d) => d.visible());
    expect(shown).toHaveLength(100);
    const points = shown.map((d) => pos(d.matrix())).sort((a, b) => a.y - b.y);
    points.forEach((p, i) => {
      expect(p.y).toBeCloseTo(i * 10 + 1, 3);
      expect(p.x).toBeCloseTo(100 - i, 3);
    });
    expect(shown.filter((d) => d.what === 'minecraft:dirt')).toHaveLength(50);
  });

  it('副本之间没写的属性不互相串', async () => {
    const r = await run(`const c = copies('a', 3); onFrame(() => { c[1].x = 50; });`, [block('a', { x: 7 })]);
    expect(xs(r, 0.5)).toEqual([7, 50, 7]);
  });

  it('复制器已有的份数直接拿来用，脚本写的位置加在排列之后', async () => {
    const r = await run(`const c = copies('a'); onFrame(() => { for (const k of c) k.y = k.index; });`, [block('a', {}, { repeat: { mode: 'linear', count: 3, spacing: { x: 100, y: 0, z: 0 } } })]);
    expect(at(r, 0).map((p) => p[1])).toEqual([0, 1, 2]);
    expect(new Set(at(r, 0).map((p) => p[0])).size).toBe(3);
  });

  it('参数取调过的值，超出范围的收回来；动画参数读得到', async () => {
    const code = `const s = param('s', 1, { min: 0, max: 5 }); onFrame(() => { layer('a').x = s; layer('a').y = params.size; });`;
    const params = [{ key: 'size', type: 'number', label: { 'zh-CN': '大小', en: 'Size' }, default: 3, min: 0, max: 10 }];
    for (const [values, want] of [[undefined, 1], [{ s: 4 }, 4], [{ s: 99 }, 5], [{ s: 'x' }, 1]] as const) {
      const r = await runAnimation(doc(null, [block('a')], { params, script: { code, ...(values && { values }) } }));
      expect(at(r, 0)[0]!.slice(0, 2)).toEqual([want, 3]);
    }
  });

  it('镜头：位置、朝向由脚本给，对准一个图层时它在画面正中', async () => {
    const r = await run(`onFrame((t) => { camera.x = 300 * t; camera.lookAt(layer('a')); });`, [block('a', { x: 100, y: 50 })], { camera: { type: 'perspective', fov: 40 } });
    r.instance.update(1);
    const lens = r.cameras.at(-1)!;
    lens.updateMatrixWorld(true);
    expect(lens.position.x).toBeCloseTo(300);
    const p = pos(r.drawn[0]!.matrix()).project(lens);
    expect(p.x).toBeCloseTo(0, 5);
    expect(p.y).toBeCloseTo(0, 5);
    await expect(run('onFrame(() => { camera.x = 1; });', [block('a')])).rejects.toThrow('flat camera');
  });

  it('随机按键取，和调用次序无关', async () => {
    const r = await run(`onFrame((t) => { if (t > 1) random('extra'); layer('a').x = random('a', 1) * 100; });`, [block('a')]);
    const v = xs(r, 0)[0]!;
    expect(v).toBeGreaterThan(0);
    expect(xs(r, 1.5)[0]).toBe(v);
  });

  it('死循环停下，报出是哪一行', async () => {
    await expect(run('\nonFrame(() => {\n  while (true) {}\n});', [block('a')])).rejects.toThrow('line 3');
    await expect(run('const f = () => f();\nf();', [block('a')])).rejects.toThrow();
  });

  it('记着上一帧的写法报错', async () => {
    await expect(run(`const seen = []; onFrame((t) => { seen.push(t); });`, [block('a')])).rejects.toThrow();
    await expect(run(`const seen = new Map(); onFrame((t) => { seen.set(t, 1); });`, [block('a')])).rejects.toThrow('declared outside onFrame');
    await expect(run(`const s = new Float64Array(1); onFrame(() => { s[0]++; layer('a').x = s[0]; });`, [block('a')])).rejects.toThrow('another order');
  });

  it('写错的说清楚哪里不对', async () => {
    for (const [code, text] of [
      [`layer('zzz');`, 'there is no layer "zzz"'],
      [`layer('a').x = 1;`, 'inside onFrame'],
      [`onFrame(() => { layer('a').x = NaN; });`, 'finite number'],
      [`onFrame(() => { layer('a').set({ nope: 1 }); });`, 'no property "nope"'],
      [`copies('a', 5000);`, 'at most 4096'],
      [`copies('a');`, 'no replicator'],
    ] as const) await expect(run(code, [block('a')]), code).rejects.toThrow(text);
  });

  it('控制了哪些属性、输出了什么，编辑器问得到', async () => {
    const r = await run(`log('hi', 1.23456); onFrame(() => { layer('a').x = 1; });`, [block('a')]);
    expect(r.instance.script!()).toEqual({ controlled: { a: ['x'] }, logs: ['hi 1.2346'] });
  });

  it('脚本有错时转不成模板；没有脚本的文档不带脚本的运行时', () => {
    expect(() => animationTemplateCode(doc('const a = ;', [block('a')]))).toThrow();
    expect(animationTemplateCode(doc(null, [block('a')]))).not.toContain('SCRIPT_TICKS');
  });
});

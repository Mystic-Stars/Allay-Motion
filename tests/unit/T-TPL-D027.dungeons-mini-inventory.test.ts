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
import template from '../../packages/templates/dungeons-mini-inventory/src/index';
import { BEATS, beatTime, MENU, menuFrame, menuLayout, menuPlan, parseSlot, rowY } from '../../packages/templates/dungeons-mini-inventory/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/dungeons-mini-inventory/manifest.json', import.meta.url), 'utf8',
)));
const defs = manifest.params!;
const defaults = defaultParams(defs, { locale: 'zh-CN' });
const catalog = JSON.parse(readFileSync(new URL('../../packages/assets/data/items.json', import.meta.url), 'utf8')) as Record<string, unknown>;
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
const stages = [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }];
const windows = (p: ParamValues, fps = 60) => overlayWindows(fps, Number(p.inDuration), Number(p.hold), Number(p.outDuration));

// 通过模板入口反复跳转。用真实的场景节点记录变换、可见性和网格数据，资源与文字由测试生成。
async function replay(params: ParamValues, stage = stages[0]!, missing = false) {
  const scene = new THREE.Scene();
  const layers: { scene: InstanceType<typeof THREE.Scene>; object: InstanceType<typeof THREE.Group>; alpha: number }[] = [];
  const reads: string[] = [];
  const cues: { id: string; t: number; gain: number }[] = [];
  const icons: { id: string; view: string; node: InstanceType<typeof THREE.Group> }[] = [];
  const ctx = {
    THREE, scene, params, stage: { ...stage, fps: 60 },
    compositions: {
      create(size: { width: number; height: number }) {
        const layer = { ...size, scene: new THREE.Scene(), object: new THREE.Group(), alpha: 1, setOpacity(a: number) { this.alpha = a; } };
        layers.push(layer);
        return layer;
      },
    },
    resources: {
      async item(id: string, opts: unknown) {
        expect(opts).toEqual({ optional: true });
        reads.push(id);
        if (missing) return null;
        return {
          kind: 'item',
          single({ view }: { view: string }) {
            const node = new THREE.Group();
            node.name = id;
            icons.push({ id, view, node });
            return node;
          },
        };
      },
    },
    text: {
      create(opts: TextOptions) {
        const object = new THREE.Group();
        object.name = String(opts.text);
        return { object, width: object.name.length * opts.size * 7, height: opts.size * 9 };
      },
    },
    audio: { cue(id: string, t: number, { gain }: { gain: number }) { cues.push({ id, t, gain }); } },
  };
  const instance = await template.setup(ctx as unknown as SetupContext);
  function take(t: number) {
    instance.update(t);
    const pose: number[][] = [];
    const labels: string[] = [];
    for (const root of [scene, ...layers.map((layer) => layer.scene)]) {
      root.updateMatrixWorld(true);
      root.traverseVisible((node) => {
        labels.push(node.name);
        pose.push([...node.matrixWorld.elements]);
        if (node instanceof THREE.Mesh) {
          for (const key of ['position', 'color', 'uv']) {
            const attribute = node.geometry.getAttribute(key);
            if (attribute) pose.push(Array.from(attribute.array));
          }
        }
      });
    }
    return { visible: layers[0]!.object.visible, alpha: layers[0]!.alpha, labels, pose };
  }
  return { instance, take, reads, cues, icons, layers };
}

describe('T-TPL-D027 快捷背包（二代）', () => {
  it('T-TPL-D027-1 双语清单、已登记的物品、预设装载与时间轴上限', async () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-mini-inventory');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags).toContain('dungeons');
    expect(manifest.presets!.length).toBeGreaterThanOrEqual(2);
    expect(manifest.presets!.some((p) => p.key === 'force-unicode')).toBe(true);
    for (const text of [
      manifest.name, manifest.description, ...manifest.groups!.map((g) => g.label), ...manifest.presets!.map((p) => p.name),
      ...defs.map((d) => d.label), ...defs.filter((d) => d.type === 'text').map((d) => d.default),
      ...defs.filter((d) => d.type === 'enum').flatMap((d) => d.options.map((o) => o.label)),
    ]) expect(text).toMatchObject({ 'zh-CN': expect.any(String), en: expect.any(String) });
    expect(manifest.timeline!.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(defs.filter((d) => d.type === 'duration').reduce((sum, d) => sum + d.max, 0)).toBeLessThanOrEqual(30);
    for (const locale of ['zh-CN', 'en']) {
      const unicode = applyPreset(defs, manifest.presets!.find((p) => p.key === 'force-unicode')!, { locale });
      for (const def of defs.filter((d) => d.type === 'font')) expect(unicode[def.key]).toMatchObject({ family: 'embedded:uniform' });
      const presets = manifest.presets!.map((p) => applyPreset(defs, p, { locale }));
      for (const params of [defaultParams(defs, { locale }), ...presets]) {
        expect(sanitizeParams(defs, params)).toEqual(params);
        expect(menuPlan(params).canSwap).toBe(true);
        const r = await replay(params);
        expect(r.instance.duration).toBeCloseTo(windows(params).duration);
        expect(r.instance.cutTime).toBeNull();
        expect(r.take(r.instance.duration / 2).alpha).toBe(1);
        expect(new Set(r.reads).size).toBe(r.reads.length);
        for (const id of r.reads) expect(Object.hasOwn(catalog, id), id).toBe(true);
        r.instance.dispose?.();
      }
    }
  });

  it('T-TPL-D027-2 从一行到八行，保留空位，拒绝越界路径，替换目标保留稀有度与战力', () => {
    for (const text of ['', '-', 'bad path', 'asset:x', 'file:a', 'a:/f', 'ns:a/../b', 'a:f//g', 'a'.repeat(280)]) expect(parseSlot(text)).toBeNull();
    expect(parseSlot('pack:blade/red，10000，unique+，赤刃')).toEqual({
      id: 'pack:blade/red', name: '赤刃', power: 9999, rarity: 'unique', gilded: true,
    });
    expect(parseSlot('diamond_sword')).toMatchObject({ id: 'minecraft:diamond_sword', power: null });
    expect(menuPlan({ slots: '', from: 1, to: 8 })).toMatchObject({ slots: [null], from: 0, to: 0, canSwap: false });
    const slots = 'bow,30\n\niron_sword,11,rare\n';
    const plan = menuPlan({ slots, from: 1, to: 8, replaceItem: true, item: 'minecraft:trident', name: '三叉戟' });
    expect(plan.slots).toHaveLength(3);
    expect(plan.slots[1]).toBeNull();
    expect(plan.slots[2]).toMatchObject({ id: 'minecraft:trident', power: 11, name: '三叉戟', rarity: 'rare' });
    expect(plan.to).toBe(2);
    expect(menuPlan({ slots: Array<string>(12).fill('bow').join('\n') }).slots).toHaveLength(MENU.max);
  });

  it('T-TPL-D027-3 左右对称，三画幅各停靠位置在最大缩放和边距时仍能容纳整张面板', () => {
    const win = windows(defaults, 24);
    for (const stage of stages) {
      for (const anchor of ['top', 'center', 'bottom']) {
        for (let count = 1; count <= MENU.max; count++) {
          const p = { slots: Array<string>(count).fill('diamond_sword').join('\n'), from: 1, to: count, scale: 2, anchor, margin: 180 };
          const plan = menuPlan(p);
          const left = menuLayout(stage, count, { ...p, side: 'left' });
          const right = menuLayout(stage, count, { ...p, side: 'right' });
          const { block } = right;
          const half = block.width * block.k / 2;
          expect(block.y(0)).toBeLessThanOrEqual(stage.height / 2 + 1e-6);
          expect(block.y(block.height)).toBeGreaterThanOrEqual(-stage.height / 2 - 1e-6);
          expect(right.footer + MENU.size / 2).toBeLessThan(block.height);
          expect(left.center).toBeCloseTo(-right.center);
          for (const t of [0, win.in.end * 0.8, win.in.end, beatTime(win, 0.63), win.out.start, win.duration]) {
            const a = menuFrame(t, win, plan, left);
            const b = menuFrame(t, win, plan, right);
            expect(a.slideX).toBeCloseTo(-b.slideX);
            expect(a.held.y).toBeLessThanOrEqual(left.footer);
            if (b.alpha === 0) expect(b.slideX - half).toBeCloseTo(stage.width / 2);
            else expect(Math.abs(b.slideX) + half).toBeLessThanOrEqual(stage.width / 2 + 1e-6);
          }
        }
      }
    }
  });

  it('T-TPL-D027-4 所有行间路径逐格按压、移动、确认，零距离不重放换装', () => {
    const win = windows(defaults);
    const slots = Array<string>(MENU.max).fill('iron_sword').join('\n');
    const layout = menuLayout(stages[0]!, MENU.max, defaults);
    for (let from = 1; from <= MENU.max; from++) {
      for (let to = 1; to <= MENU.max; to++) {
        const plan = menuPlan({ slots, from, to });
        const frame = (beat: number) => menuFrame(beatTime(win, beat), win, plan, layout);
        expect(frame(0).selectedY).toBe(rowY(from - 1));
        expect(plan.steps).toHaveLength(Math.abs(to - from));
        plan.steps.forEach((beat, i) => {
          const prior = plan.steps[i - 1] ?? BEATS.start;
          expect(frame(beat).selectedY).toBeCloseTo(rowY(from - 1 + Math.sign(to - from) * (i + 1)));
          expect(frame((prior + beat) / 2).tap).toBeCloseTo(1);
        });
        expect(frame(BEATS.stop).selectedY).toBeCloseTo(rowY(to - 1));
        expect(frame(BEATS.lift).flying).toBe(from !== to);
        expect(frame(0.64).active).toBe(from - 1);
        expect(frame(BEATS.swap)).toMatchObject({ active: to - 1, swapped: from !== to, flash: from === to ? 0 : 1 });
        expect(frame(1).flash).toBe(0);
      }
    }
  });

  it('T-TPL-D027-5 主入口重放，按键声与换装声逐个对齐，目标物品落到装备栏', async () => {
    const params = { ...defaults, slots: 'iron_sword,41\nbow,46\nbow,49\ndiamond_sword,57,rare', from: 1, to: 4 };
    const win = windows(params);
    const plan = menuPlan(params);
    const land = beatTime(win, BEATS.swap);
    const r = await replay(params);
    expect(r.layers).toHaveLength(1);
    expect(r.icons.every((i) => i.view === 'gui')).toBe(true);
    expect(r.reads).toHaveLength(3);
    const expected = plan.steps.map((step) => ({ id: defaults.selectSound, t: beatTime(win, step), gain: defaults.selectVolume }));
    expected.push({ id: defaults.swapSound, t: land, gain: defaults.volume });
    expect(r.cues).toEqual(expected);
    const moving = r.take(beatTime(win, 0.26));
    const flight = r.take(land - 1 / 60);
    const target = r.icons.find((i) => i.id === 'minecraft:diamond_sword' && i.node.visible);
    expect(target?.node.position.z).toBe(294);
    const impact = r.take(land);
    const footerY = menuLayout(stages[0]!, plan.slots.length, params).footer;
    expect(r.icons.filter((i) => i.node.visible && i.node.position.y === -footerY).map((i) => i.id)).toEqual(['minecraft:diamond_sword']);
    expect(r.take(beatTime(win, 0.26))).toEqual(moving);
    for (const t of [0, 1 / 60, win.duration - 1 / 60, win.duration]) expect(r.take(t)).toMatchObject({ alpha: 0, visible: false });
    expect(r.take(land)).toEqual(impact);
    expect(r.take(land - 1 / 60)).toEqual(flight);
    expect(r.cues).toEqual(expected);
    r.instance.dispose?.();
  });

  it('T-TPL-D027-6 缺图仍可逆播，空目标、同格与静音无换装声，50 组固定种子参数均有界', async () => {
    const win = windows(defaults);
    for (const stage of stages) {
      const p = { ...defaults, dpad: false, swapSound: null, selectSound: null };
      const r = await replay(p, stage, true);
      const stamp = r.take(beatTime(win, 0.6));
      expect(stamp.pose.flat().every(Number.isFinite)).toBe(true);
      r.take(win.out.start);
      expect(r.take(beatTime(win, 0.6))).toEqual(stamp);
      expect(r.cues).toEqual([]);
      r.instance.dispose?.();
    }
    for (const to of [1, 2]) {
      const r = await replay({ ...defaults, slots: 'bow\n-', from: 1, to });
      expect(r.cues.map((c) => c.id)).toEqual(to === 1 ? [] : [defaults.selectSound]);
      r.instance.dispose?.();
    }
    for (const raw of randomParamSets(defs, 50, 27027)) {
      const params = sanitizeParams(defs, raw);
      const plan = menuPlan(params);
      const win = windows(params, 24);
      expect(win.duration).toBeLessThanOrEqual(30);
      const layout = menuLayout(stages[2]!, plan.slots.length, params);
      const end = menuFrame(win.out.start, win, plan, layout);
      expect(end.active).toBe(plan.canSwap ? plan.to : plan.from);
      expect(end.alpha).toBe(1);
      expect(end.slideX).toBeCloseTo(layout.center);
    }
  });
});

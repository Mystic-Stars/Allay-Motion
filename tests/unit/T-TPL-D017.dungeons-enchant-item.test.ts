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
import template from '../../packages/templates/dungeons-enchant-item/src/index';
import { CARD, enchantFrame, enchantLayout, flightPoint, petalCenter, planEnchant, RADIUS, slotCenter } from '../../packages/templates/dungeons-enchant-item/src/timeline';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/dungeons-enchant-item/manifest.json', import.meta.url), 'utf8',
)));
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
const stages = [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }];
const defs = manifest.params!;
const defaults = defaultParams(defs, { locale: 'zh-CN' });
const windows = (params: ParamValues, fps = 60) => overlayWindows(fps, Number(params.inDuration), Number(params.hold), Number(params.outDuration));
// 只替换资源、文字和合成的宿主端。保留真实场景层次、位置以及夹在两帧之间的缓冲区变化。
async function replay(params: ParamValues, stage = stages[0]!, missing = false) {
  const scene = new THREE.Scene();
  const surface = new THREE.Scene();
  const object = new THREE.Group();
  const image = new THREE.DataTexture(new Uint8Array(12), 1, 3);
  const icons: { glint: boolean; node: InstanceType<typeof THREE.Group> }[] = [];
  const requests: string[] = [];
  const cues: { id: string; t: number; gain: number }[] = [];
  let released = false;
  image.addEventListener('dispose', () => { released = true; });
  let opacity = 0;
  const ctx = {
    THREE, scene, params, stage: { ...stage, fps: 60 },
    compositions: {
      create(size: { width: number; height: number }) {
        return { ...size, scene: surface, object, setOpacity(a: number) { opacity = a; } };
      },
    },
    resources: {
      async item(id: string, opts: unknown) {
        expect(id).toBe(params.item);
        expect(opts).toEqual({ optional: true });
        return missing ? null : {
          kind: 'item',
          single({ view, glint }: { view: string; glint: boolean }) {
            expect(view).toBe('gui');
            const node = new THREE.Group();
            icons.push({ glint, node });
            return node;
          },
        };
      },
      async texture(id: string, opts: unknown) {
        expect(opts).toEqual({ optional: true, filter: 'linear' });
        requests.push(id);
        return missing ? null : image;
      },
    },
    text: {
      create(opts: TextOptions) {
        const node = new THREE.Group();
        node.name = String(opts.text);
        return {
          object: node, width: node.name.length * opts.size * 7, height: opts.size * 9,
          setOpacity(a: number) { node.userData.alpha = a; },
        };
      },
    },
    audio: { cue(id: string, t: number, { gain }: { gain: number }) { cues.push({ id, t, gain }); } },
  };
  const instance = await template.setup(ctx as unknown as SetupContext);
  function take(t: number) {
    instance.update(t);
    surface.updateMatrixWorld(true);
    const visible: string[] = [];
    const pose: number[][] = [];
    const imported: { x: number; y: number }[] = [];
    surface.traverseVisible((node) => {
      if (node.name) visible.push(node.name);
      pose.push([...node.matrixWorld.elements, Number(node.userData.alpha ?? 1)]);
      if (node instanceof THREE.Mesh) {
        if (node.material instanceof THREE.MeshBasicMaterial && node.material.map === image) {
          const p = node.geometry.getAttribute('position');
          const color = node.geometry.getAttribute('color');
          for (let i = 0; i < p.count; i += 4) {
            if (color.getW(i) > 0 && p.getX(i + 2) > p.getX(i)) {
              imported.push({ x: (p.getX(i) + p.getX(i + 2)) / 2, y: -(p.getY(i) + p.getY(i + 2)) / 2 });
            }
          }
        }
        for (const key of ['position', 'color']) {
          const attr = node.geometry.getAttribute(key);
          if (attr) pose.push(Array.from(attr.array));
        }
      }
    });
    return { opacity, on: object.visible, scale: object.scale.x, pose, visible, imported };
  }
  return { instance, take, requests, cues, icons, released: () => released };
}

describe('T-TPL-D017 附魔', () => {
  it('T-TPL-D017-1 双语参数、两代预设与强制 Unicode 字体均能按语言装载', () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-enchant-item');
    expect(manifest.tags?.[0]).toBe('dungeons');
    expect(manifest.category).toBe('overlay');
    for (const field of [manifest.name, manifest.description, ...defs.map((d) => d.label), ...manifest.presets!.map((p) => p.name)]) {
      expect(field).toMatchObject({ 'zh-CN': expect.any(String), en: expect.any(String) });
    }
    for (const locale of ['zh-CN', 'en']) {
      const presets = manifest.presets!.map((p) => applyPreset(defs, p, { locale }));
      expect(new Set(presets.map((p) => p.generation))).toEqual(new Set(['1', '2']));
      const force = manifest.presets!.findIndex((p) => p.key === 'force-unicode');
      expect(presets[force]?.titleFont).toMatchObject({ family: 'embedded:uniform' });
      expect(presets[force]?.bodyFont).toMatchObject({ family: 'embedded:uniform' });
      for (const params of [defaultParams(defs, { locale }), ...presets]) {
        expect(sanitizeParams(defs, params)).toEqual(params);
        expect(planEnchant(params, windows(params)).entry?.name).toBeTruthy();
      }
    }
  });

  it('T-TPL-D017-2 三个槽的四个菱形在三画幅内互不遮挡，点数准确飞到选中槽', () => {
    for (const stage of stages) {
      for (const anchor of ['topLeft', 'center', 'bottomRight'] as const) {
        const block = enchantLayout(stage, anchor, 2, 58);
        expect(block.x(0)).toBeGreaterThanOrEqual(-stage.width / 2);
        expect(block.y(0)).toBeLessThanOrEqual(stage.height / 2);
        expect(block.x(CARD.width)).toBeLessThanOrEqual(stage.width / 2);
        expect(block.y(CARD.height)).toBeGreaterThanOrEqual(-stage.height / 2);
      }
    }
    for (let i = 0; i < 3; i++) {
      const petals = Array.from({ length: 4 }, (_, j) => petalCenter(i, j));
      for (const p of petals) {
        expect(p.y + RADIUS.petal).toBeLessThan(CARD.slots.rankY - 10);
        for (const q of petals) {
          if (p !== q) expect(Math.abs(p.x - q.x) + Math.abs(p.y - q.y)).toBeGreaterThan(2 * RADIUS.petal);
        }
      }
      const params = { ...defaults, choose: i + 1, candidate: 1, levels: 3, pointsFrom: 99, cost: 9 };
      const plan = planEnchant(params, windows(params));
      expect(plan.upgrades).toHaveLength(3);
      for (const charge of plan.upgrades.flatMap((u) => u.charges)) {
        expect(flightPoint(charge, charge.launch)).toMatchObject(CARD.point);
        expect(flightPoint(charge, charge.arrival)).toMatchObject(slotCenter(i));
        const mid = flightPoint(charge, (charge.launch + charge.arrival) / 2);
        expect(mid.x).toBeGreaterThan(0);
        expect(mid.x).toBeLessThan(CARD.width);
        expect(mid.y).toBeGreaterThan(0);
        expect(mid.y).toBeLessThan(CARD.height);
      }
    }
  });

  it('T-TPL-D017-3 逐点扣款、落位升阶、余额不足时只购买完整等级；已有等级的候选保持锁定', () => {
    const params = { ...defaults, pointsFrom: 5, cost: 2, levels: 3 };
    const win = windows(params);
    const plan = planEnchant(params, win);
    const at = (t: number) => enchantFrame(t, plan);
    expect(plan.upgrades).toHaveLength(2);
    let spent = 0;
    for (const [i, upgrade] of plan.upgrades.entries()) {
      for (const charge of upgrade.charges) {
        expect(at(charge.launch - 1e-7).points).toBe(5 - spent);
        spent++;
        expect(at(charge.launch).points).toBe(5 - spent);
      }
      expect(at(upgrade.impact - 1e-7).level).toBe(i);
      expect(at(upgrade.impact)).toMatchObject({ level: i + 1, burst: 0, collapse: 1 });
    }
    expect(at(win.out.start)).toMatchObject({ level: 2, points: 1, status: 'short' });
    const locked = planEnchant({ ...params, choose: 1, slots: 'star|bolt,2,雷鸣|shield', candidate: 3 }, win);
    expect(locked.entry).toMatchObject({ symbol: 'bolt', level: 2 });
    const gap = planEnchant({ ...params, choose: 1, slots: '-|bolt,2,雷鸣|shield,1,守护', candidate: 1 }, win);
    expect(gap.entry).toEqual(locked.entry);
    expect(locked.upgrades).toHaveLength(1);
    expect(enchantFrame(win.out.start, locked)).toMatchObject({ level: 3, points: 3, status: 'max' });
  });

  it('T-TPL-D017-4 50 组可重放的随机参数与时长上限，消费不越界，三段内完成所有事件', () => {
    const max = manifest.timeline!.segments.map(({ param }) => {
      const def = defs.find((d) => d.key === param);
      if (def?.type !== 'duration') throw new Error(param);
      return def.max;
    });
    expect(max).toEqual([3, 24, 3]);
    for (const raw of randomParamSets(defs, 50, 17017)) {
      const params = sanitizeParams(defs, raw);
      const win = windows(params);
      const plan = planEnchant(params, win);
      expect(win.duration).toBeLessThanOrEqual(30);
      const first = enchantFrame(0, plan);
      const last = enchantFrame(win.duration, plan);
      expect(first.level).toBe(plan.initial);
      expect(last.level).toBeLessThanOrEqual(3);
      expect(last.points).toBeGreaterThanOrEqual(0);
      expect(first.points - last.points).toBe((last.level - first.level) * plan.cost);
      for (const u of plan.upgrades) {
        expect(u.start).toBeGreaterThan(win.in.end);
        expect(u.end).toBeLessThan(win.out.start);
        expect(u.charges.every((p) => p.launch < p.arrival && p.arrival <= u.impact)).toBe(true);
      }
    }
  });

  it('T-TPL-D017-5 真实入口的附魔视图、三次音效、双向跳帧与可替换图标，首尾一帧透明', async () => {
    const params: ParamValues = { ...defaults, levels: 3, pointsFrom: 10, cost: 2, boltIcon: 'custom:lightning' };
    const win = windows(params);
    const plan = planEnchant(params, win);
    const r = await replay(params);
    expect(r.instance.cutTime).toBeNull();
    expect(r.requests).toContain('custom:lightning');
    expect(r.cues).toHaveLength(3);
    expect(r.cues).toEqual(plan.upgrades.map((u) => ({ id: params.enchantSound, t: u.impact, gain: params.volume })));
    const take = (index: number) => {
      const u = plan.upgrades[index]!;
      return r.take((u.start + u.impact) / 2);
    };
    const first = take(0);
    expect(r.icons.filter((p) => p.node.visible).map((p) => p.glint)).toEqual([false]);
    const last = r.take(win.out.start);
    expect(last.visible).toContain(params.maxLabel);
    expect(r.icons.filter((p) => p.node.visible).map((p) => p.glint)).toEqual([true]);
    take(2);
    for (const t of [0, 1 / 60, win.duration - 1 / 60, win.duration]) expect(r.take(t)).toMatchObject({ opacity: 0, on: false });
    expect(take(0)).toEqual(first);
    expect(r.take(win.out.start)).toEqual(last);
    r.instance.dispose?.();
    expect(r.released()).toBe(false);
  });

  it('T-TPL-D017-6 空槽、缺候选、满级、点数不足都不产生声音或扣费，缺资源仍可用', async () => {
    const cases = [
      { slots: 'star\n-\nbolt', status: 'empty', level: 0 },
      { slots: '-\nheart', status: 'empty', level: 0 },
      { slots: '\nfrost,9,冰冻', status: 'max', level: 3 },
      { slots: '\nheart,1,治愈', status: 'short', level: 1 },
    ];
    for (const [i, c] of cases.entries()) {
      const params = { ...defaults, choose: 2, candidate: 2, slots: c.slots, pointsFrom: 0 };
      const win = windows(params);
      const plan = planEnchant(params, win);
      expect(enchantFrame(win.duration, plan)).toMatchObject({ status: c.status, level: c.level, points: 0 });
      const r = await replay(params, stages[i % 3]!, true);
      expect(r.take(win.in.end).pose.flat().every(Number.isFinite)).toBe(true);
      expect(r.cues).toEqual([]);
      r.instance.dispose?.();
    }
    const muted = await replay({ ...defaults, enchantSound: null, glow: 0 }, stages[1]!, true);
    expect(muted.take(1.7).opacity).toBe(1);
    expect(muted.cues).toEqual([]);
    muted.instance.dispose?.();
  });

  it('T-TPL-D017-7 右瓣留空时不扣点，下瓣仍在第 3 位，选中后从下方归中', async () => {
    // 只替换星形，直接读取场景中该贴图的矩形中心，排除底部详情栏的同图标。
    const params = { ...defaults, slots: 'flame,0,A|-|star,0,B', choose: 1, starIcon: 'custom:star', pointIcon: '' };
    const win = windows(params);
    for (const candidate of [2, 3]) {
      const r = await replay({ ...params, candidate });
      const before = r.take(win.in.end);
      const star = (frame: typeof before) => frame.imported.filter((p) => p.y < CARD.slots.rankY);
      const bottom = petalCenter(0, 3);
      expect(star(before)).toEqual([{ x: expect.closeTo(bottom.x, 3), y: expect.closeTo(bottom.y, 3) }]);
      const after = r.take(win.out.start);
      if (candidate === 2) {
        expect(r.cues).toEqual([]);
        expect(after.visible).toContain('9');
        expect(after.visible).not.toContain('B');
        expect(star(after)).toEqual(star(before));
      } else {
        expect(r.cues).toHaveLength(1);
        expect(after.visible).toEqual(expect.arrayContaining(['B', '7', defaults.doneLabel]));
        expect(star(after)).toEqual([slotCenter(0)]);
      }
      expect(r.take(win.in.end)).toEqual(before);
      r.instance.dispose?.();
    }
  });
});

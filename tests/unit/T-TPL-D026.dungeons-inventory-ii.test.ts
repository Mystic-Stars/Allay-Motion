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
import template from '../../packages/templates/dungeons-inventory-ii/src/index';
import { BEATS, beatTime, equipmentPlan, gearCell, GRID, gridCell, inventoryFrame, inventoryLayout, parseGear, SLOTS, TABS, VIEW } from '../../packages/templates/dungeons-inventory-ii/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/dungeons-inventory-ii/manifest.json', import.meta.url), 'utf8',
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
  const clips: { x: number; y: number; width: number; height: number }[] = [];
  const ctx = {
    THREE, scene, params, stage: { ...stage, fps: 60 },
    compositions: {
      create(size: { width: number; height: number }) {
        const layer = { ...size, scene: new THREE.Scene(), object: new THREE.Group(), alpha: 1, setOpacity(a: number) { this.alpha = a; } };
        layers.push(layer);
        return layer;
      },
    },
    clip(_: unknown, bounds: (typeof clips)[number]) { clips.push(bounds); },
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
      rasterize: () => ({ width: 2, height: 3, data: Uint8Array.of(1, 1, 0, 1, 1, 1) }),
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
  return { instance, take, reads, cues, icons, layers, clips };
}

describe('T-TPL-D026 背包与装备（二代）', () => {
  it('T-TPL-D026-1 双语清单、已登记的物品、预设装载与时间轴上限', async () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-inventory-ii');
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
        const plan = equipmentPlan(params);
        expect(plan.chosen).toBeTruthy();
        expect(plan.equipment.filter(Boolean)).toHaveLength(12);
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

  it('T-TPL-D026-2 盔甲四部位独立，十二个目标支持自动识别和显式指定，筛选保持原顺序', () => {
    const armor = ['iron_helmet', 'diamond_chestplate', 'iron_leggings', 'diamond_boots'];
    const grid = ['bow', '', ...armor, 'feather,32,rare,artifact4', 'trident'].join('\n');
    expect(equipmentPlan({ grid, move: 2 }).chosen).toBeNull();
    for (const [i, raw] of armor.entries()) {
      const plan = equipmentPlan({ grid, tab: 'armor', move: i + 1 });
      expect(plan.chosen?.id).toBe('minecraft:' + raw);
      expect(plan.destination).toBe(i);
    }
    for (const [i, target] of SLOTS.entries()) {
      expect(equipmentPlan({ grid, move: 1, target }).destination).toBe(i);
    }
    for (const tab of TABS) expect(equipmentPlan({ ...defaults, tab, move: 1 }).chosen).toBeTruthy();
    expect(equipmentPlan({ grid, tab: 'artifacts', move: 1 }).destination).toBe(11);
    const replaced = equipmentPlan({ grid, tab: 'weapons', move: 2, replaceItem: true, item: 'minecraft:iron_boots', name: '铁靴' });
    expect(replaced.destination).toBe(3);
    expect(replaced.chosen).toMatchObject({ name: '铁靴', id: 'minecraft:iron_boots' });
    expect(parseGear('custom:gear/red，10001，unique+，reserve，备用，击退')).toMatchObject({
      power: 9999, gilded: true, rarity: 'unique', slot: 'reserve', trait: '击退',
    });
    for (const id of ['', '-', 'file:a', 'asset:abc', 'a:/b', 'a:b/../c', 'a:b//c', 'x'.repeat(260)]) expect(parseGear(id)).toBeNull();
    expect(parseGear('bow,NaN')?.power).toBe(0);
    expect(equipmentPlan({ grid: Array<string>(40).fill('bow').join('\n') }).grid).toHaveLength(32);
  });

  it('T-TPL-D026-3 三画幅中所有格位可见，所有来源和目标之间的拖动路径都在面板内', () => {
    const win = windows(defaults);
    const grid = Array<string>(GRID.capacity).fill('iron_helmet').join('\n');
    for (const stage of stages) {
      const { block, card, art, info, diameter, traitY } = inventoryLayout(stage, 'center', 1, 0);
      expect(block.x(0)).toBeGreaterThanOrEqual(-stage.width / 2 - 1e-6);
      expect(block.y(block.height)).toBeGreaterThanOrEqual(-stage.height / 2 - 1e-6);
      expect(card.x + card.w).toBeLessThan(block.width);
      expect(card.y + card.h).toBeLessThan(block.height);
      expect(art.x - art.size / 2).toBeGreaterThan(card.x);
      expect(art.y + art.size / 2).toBeLessThan(card.y + card.h);
      if (stage.width === stage.height) {
        expect(art.x + diameter / 2).toBeLessThan(info.x - info.width / 2);
      } else {
        // 标签底沿在标题下 70 像素，给里外两道展示台斜边至少留 12 像素。
        expect(art.y - diameter / 2).toBeGreaterThan(info.titleY + 70 + 12);
        expect(art.y + diameter / 2).toBeLessThan(traitY - 27);
      }
      expect(traitY).toBeLessThan(info.compareY - 40);
      expect(info.x + info.width / 2).toBeLessThan(card.x + card.w);
      expect(info.compareY + 140).toBeLessThan(card.y + card.h);
      expect(card.x > GRID.x + VIEW.width || card.y >= 1048).toBe(true);
      for (let i = 0; i < GRID.capacity; i++) {
        const plan = equipmentPlan({ ...defaults, grid, move: i + 1 });
        const center = gridCell(i).y - plan.scrollRows * GRID.pitch;
        expect(center - GRID.size / 2).toBeGreaterThan(0);
        expect(center + GRID.size / 2).toBeLessThan(VIEW.height);
        for (let destination = 0; destination < 12; destination++) {
          for (let j = 0; j <= 24; j++) {
            const f = inventoryFrame(beatTime(win, 0.25 + j / 40), win, { ...plan, destination });
            const { x, y, size } = f.held;
            if (x < size / 2 || y < size / 2 || x + size / 2 > block.width || y + size / 2 > 1048 ||
                f.pointer.x + 30 > block.width || f.pointer.y + 45 > 1048) throw new Error('格间路径越界');
          }
        }
      }
    }
  });

  it('T-TPL-D026-4 50 组固定种子参数和极端读数，升降战力均从落位起按方向稳定收敛', () => {
    for (const raw of [...randomParamSets(defs, 50, 26026), ...([[0, 9999], [9999, 0], [99, 100], [2, 2]] as const).map(([powerFrom, powerTo]) => ({
      ...defaults, powerFrom, powerTo,
    }))]) {
      const params = sanitizeParams(defs, raw);
      const win = windows(params, 24);
      const plan = equipmentPlan(params);
      const at = (beat: number) => inventoryFrame(beatTime(win, beat), win, plan);
      expect(win.duration).toBeLessThanOrEqual(30);
      expect(at(BEATS.equip).power).toBe(plan.before);
      expect(at(BEATS.count).power).toBe(plan.after);
      if (!plan.chosen) {
        expect(at(1).equipped).toBe(false);
        expect(plan.before).toBe(plan.after);
        continue;
      }
      expect(at(BEATS.grab).dragging).toBe(true);
      expect(at(BEATS.lift).held.size).toBeGreaterThan(GRID.size);
      expect(at(BEATS.equip)).toMatchObject({ equipped: true, flash: 1, dragging: false, held: gearCell(plan.destination) });
      let prior = plan.before;
      for (let i = 0; i <= 30; i++) {
        const value = at(BEATS.equip + i / 100).power;
        expect((value - prior) * Math.sign(plan.after - plan.before)).toBeGreaterThanOrEqual(0);
        prior = value;
      }
    }
  });

  it('T-TPL-D026-5 主入口可逆交接，先滚动再拖动，交换图标、读数和装备声同帧开始', async () => {
    const params = { ...defaults, grid: [...Array<string>(18).fill('bow'), 'diamond_chestplate,72,unique'].join('\n'), move: 19 };
    const win = windows(params);
    const land = beatTime(win, BEATS.equip);
    const r = await replay(params);
    expect(r.layers).toHaveLength(2);
    expect(r.clips).toEqual([{ x: -540, y: -360, width: 252, height: 74 }]);
    expect(r.icons.filter((i) => i.view === 'model').map((i) => i.id)).toEqual(['minecraft:diamond_chestplate']);
    const visible = (id: string) => r.icons.filter((i) => i.id === id && i.view === 'gui' && i.node.visible);
    const before = r.take(beatTime(win, 0.2));
    expect(visible('minecraft:diamond_chestplate')).toHaveLength(1);
    expect(visible('minecraft:iron_chestplate')).toHaveLength(1);
    const held = r.take(land - 1 / 60);
    expect(visible('minecraft:diamond_chestplate')[0]?.node.position.z).toBe(300);
    const dropped = r.take(land);
    expect(visible('minecraft:diamond_chestplate')[0]?.node.position.x).toBe(gearCell(1).x);
    expect(visible('minecraft:iron_chestplate')[0]?.node.position.x).toBe(gridCell(18).x);
    const rolling = r.take(land + 0.08);
    for (const t of [0, 1 / 60, win.duration - 1 / 60, win.duration]) expect(r.take(t)).toMatchObject({ visible: false, alpha: 0 });
    expect(r.take(land - 1 / 60)).toEqual(held);
    expect(r.take(land + 0.08)).toEqual(rolling);
    expect(r.take(land)).toEqual(dropped);
    expect(r.take(beatTime(win, 0.2))).toEqual(before);
    expect(r.cues).toEqual([{ id: defaults.equipSound, t: land, gain: defaults.volume }]);
    r.instance.dispose?.();
  });

  it('T-TPL-D026-6 空来源、空目标、隐藏光标与资源缺失，首尾透明且没有额外声音', async () => {
    const empty = await replay({ ...defaults, grid: '-', move: 1 });
    expect(empty.cues).toEqual([]);
    expect(empty.icons.some((i) => i.view === 'model')).toBe(false);
    empty.instance.dispose?.();
    for (const stage of stages) {
      const p = { ...defaults, cursor: false, equipSound: null, equipped: '-', powerFrom: 100, powerTo: 98 };
      const r = await replay(p, stage, true);
      const win = windows(p);
      const mid = r.take(beatTime(win, 0.49));
      expect(mid.pose.flat().every(Number.isFinite)).toBe(true);
      expect(mid.visible).toBe(true);
      r.take(beatTime(win, 0.72));
      expect(r.take(beatTime(win, 0.49))).toEqual(mid);
      expect(r.cues).toEqual([]);
      r.instance.dispose?.();
    }
  });
});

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
import template from '../../packages/templates/dungeons-inventory/src/index';
import { equipAt, inventoryFrame, inventoryLayout, loadout, MOVE, parseGear, TABS } from '../../packages/templates/dungeons-inventory/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/dungeons-inventory/manifest.json', import.meta.url), 'utf8',
)));
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
const stages = [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }];
const defs = manifest.params!;
const defaults = defaultParams(defs, { locale: 'zh-CN' });
const windows = (params: ParamValues, fps = 60) => overlayWindows(fps, Number(params.inDuration), Number(params.hold), Number(params.outDuration));
const catalog = JSON.parse(readFileSync(new URL('../../packages/assets/data/items.json', import.meta.url), 'utf8')) as Record<string, unknown>;

// 真实三维对象、合成和资源的最小替身。只看场景状态，像素由引擎验收检查。
async function replay(params: ParamValues, stage = stages[0]!, missing = false) {
  const scene = new THREE.Scene();
  const surface = new THREE.Scene();
  const object = new THREE.Group();
  const reads: string[] = [];
  const cues: { id: string; t: number; gain: number }[] = [];
  const icons: { id: string; view: string; node: InstanceType<typeof THREE.Group> }[] = [];
  const portrait = new THREE.DataTexture(new Uint8Array(8), 1, 2);
  let released = false;
  portrait.addEventListener('dispose', () => { released = true; });
  let opacity = 0;
  const ctx = {
    THREE, scene, params, stage: { ...stage, fps: 60 },
    compositions: {
      create(size: { width: number; height: number }) {
        return { ...size, scene: surface, object, setOpacity(a: number) { opacity = a; } };
      },
    },
    resources: {
      async item(id: string, options: unknown) {
        expect(options).toEqual({ optional: true });
        reads.push(id);
        if (missing) return null;
        return {
          kind: 'item',
          single({ view }: { view: string }) {
            const node = new THREE.Group();
            icons.push({ id, view, node });
            return node;
          },
        };
      },
      async texture(id: string, options: unknown) {
        expect(options).toEqual({ optional: true, filter: 'linear' });
        expect(id).toBe(params.portrait);
        return missing ? null : portrait;
      },
    },
    text: {
      create(opts: TextOptions) {
        const node = new THREE.Group();
        return {
          object: node, width: String(opts.text).length * opts.size * 6, height: opts.size * 9,
          setOpacity(a: number) { node.userData.alpha = a; },
        };
      },
      rasterize: () => ({ data: Uint8Array.of(1, 0, 1, 1), width: 2, height: 2 }),
    },
    audio: { cue(id: string, t: number, { gain }: { gain: number }) { cues.push({ id, t, gain }); } },
  };
  const instance = await template.setup(ctx as unknown as SetupContext);
  function take(t: number) {
    instance.update(t);
    const pose: number[][] = [];
    surface.updateMatrixWorld(true);
    surface.traverseVisible((node) => {
      pose.push([...node.matrixWorld.elements, Number(node.userData.alpha ?? 1)]);
      if (node instanceof THREE.Mesh) {
        for (const attr of ['position', 'color', 'uv']) {
          const geometry = node.geometry.getAttribute(attr);
          if (geometry) pose.push(Array.from(geometry.array));
        }
      }
    });
    return { alpha: opacity, visible: object.visible, pose };
  }
  return { instance, take, reads, cues, icons, released: () => released };
}

describe('T-TPL-D016 背包与装备', () => {
  it('T-TPL-D016-1 双语清单、五种分类与字体预设均可套用，默认物品在项目目录内', () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-inventory');
    expect(manifest.tags?.[0]).toBe('dungeons');
    expect(manifest.category).toBe('overlay');
    expect(manifest.presets?.some((p) => p.key === 'force-unicode')).toBe(true);
    for (const field of [manifest.name, manifest.description, ...defs.map((d) => d.label), ...manifest.presets!.map((p) => p.name)]) {
      expect(field).toMatchObject({ 'zh-CN': expect.any(String), en: expect.any(String) });
    }
    for (const locale of ['zh-CN', 'en']) {
      const presets = manifest.presets!.map((p) => applyPreset(defs, p, { locale }));
      expect(new Set(presets.map((p) => p.tab))).toEqual(new Set(TABS));
      for (const params of [defaultParams(defs, { locale }), ...presets]) {
        expect(sanitizeParams(defs, params)).toEqual(params);
        const state = loadout(params);
        expect(state.chosen).toBeTruthy();
        expect(state.equipped.filter(Boolean)).toHaveLength(6);
        for (const entry of [...state.grid, ...state.equipped]) {
          if (entry) expect(Object.hasOwn(catalog, entry.id), entry.id).toBe(true);
        }
        if (state.tab !== 'all') expect(state.grid.every((entry) => !entry || entry.kind === state.tab)).toBe(true);
      }
    }
  });

  it('T-TPL-D016-2 格子保留空行、限制 ID 和数量，自动装备、手动换位与替换图标互不混淆', () => {
    for (const id of ['', '-', 'file:abc', 'asset:x', 'minecraft:../bad', 'x:/a', 'a'.repeat(300)]) expect(parseGear(id)).toBeNull();
    expect(parseGear('netherite_chestplate，99999，unique+，armor，盔甲')).toMatchObject({ power: 9999, kind: 'armor', gilded: true });
    expect(parseGear('bow,NaN')?.power).toBe(0);
    const grid = ['iron_sword,5', '', 'bow,8', 'diamond_chestplate,7', ...Array<string>(28).fill('feather,1')].join('\n');
    const all = loadout({ ...defaults, grid, move: 2 });
    expect(all.grid).toHaveLength(30);
    expect(all.chosen).toBeNull();
    for (const tab of TABS) {
      const current = loadout({ ...defaults, tab });
      expect(current.chosen, tab).not.toBeNull();
      if (tab !== 'all') expect(current.chosen?.kind).toBe(tab);
    }
    expect(loadout({ grid, move: 3 }).destination).toBe(2);
    expect(loadout({ grid, tab: 'armor', move: 1 }).destination).toBe(1);
    const custom = loadout({ grid, tab: 'artifact', replaceItem: true, item: 'minecraft:bone', target: 'artifact3' });
    expect(custom.chosen?.id).toBe('minecraft:bone');
    expect(custom.destination).toBe(5);
  });

  it('T-TPL-D016-3 三画幅的六个装备位、三十格、详情和全部拖动路径都留在面板内', () => {
    for (const stage of stages) {
      const layout = inventoryLayout(stage, 'center', 1, 0);
      const { block, detail, grid, equipment } = layout;
      expect(block.x(0)).toBeGreaterThanOrEqual(-stage.width / 2 - 1e-6);
      expect(block.y(block.height)).toBeGreaterThanOrEqual(-stage.height / 2 - 1e-6);
      expect(detail.y + 810 * detail.scale).toBeLessThan(block.height);
      expect(detail.x + 570 * detail.scale).toBeLessThan(block.width);
      if (layout.stacked) expect(detail.y).toBeGreaterThan(grid[29]!.y + grid[29]!.size / 2);
      else expect(detail).toEqual({ x: 1300, y: 80, scale: 1 });
      for (const cell of [...grid, ...equipment]) {
        expect(cell.x - cell.size / 2).toBeGreaterThan(0);
        expect(cell.y + cell.size / 2).toBeLessThan(974);
      }
      const win = windows(defaults);
      const state = loadout(defaults);
      for (let source = 0; source < 30; source++) {
        for (let destination = 0; destination < 6; destination++) {
          for (let i = 0; i <= 30; i++) {
            const f = inventoryFrame(i * win.duration / 30, win, layout, { ...state, source, destination });
            const { x, y, size } = f.held;
            if (x < size / 2 || y < size / 2 || x + size / 2 > block.width || y + size / 2 > block.height ||
                f.pointer.x + 24 > block.width || f.pointer.y + 37 > 974) throw new Error('拖动越界');
          }
        }
      }
    }
  });

  it('T-TPL-D016-4 端点与固定种子 50 组参数下，落位瞬间闪光、战力双向收敛、三段总长有界', () => {
    const max = manifest.timeline!.segments.map(({ param }) => {
      const def = defs.find((d) => d.key === param);
      if (def?.type !== 'duration') throw new Error(param);
      return def.max;
    });
    expect(max).toEqual([3, 24, 3]);
    const layout = inventoryLayout(stages[0]!, 'center', 1, 0);
    for (const raw of [...randomParamSets(defs, 50, 16016), { ...defaults, powerTo: 0 }, { ...defaults, powerFrom: 0, powerTo: 9999 }]) {
      const params = sanitizeParams(defs, raw);
      const win = windows(params);
      const state = loadout(params);
      expect(win.duration).toBeLessThanOrEqual(30);
      const at = (t: number) => inventoryFrame(t, win, layout, state);
      expect(at(0).power).toBe(state.before);
      expect(at(win.out.start).power).toBe(state.chosen ? state.after : state.before);
      if (!state.chosen) continue;
      const land = equipAt(win);
      expect(at(land - 1e-6).dragging).toBe(true);
      expect(at(land)).toMatchObject({ flash: 1, dragging: false, landed: true });
      expect(at(land).held.x).toBeCloseTo(layout.equipment[state.destination]!.x);
      expect(at(win.in.end + MOVE.lift * (win.out.start - win.in.end)).held.size).toBeGreaterThan(111);
    }
  });

  it('T-TPL-D016-5 入口重放，物品只读取一次，旧装备归位，声音在落点，首末各留一帧', async () => {
    const params: ParamValues = { ...defaults, portrait: 'custom:hero', grid: 'diamond_sword,28\nbow,20\nbow,10', move: 1, target: 'melee' };
    const r = await replay(params);
    const win = windows(params);
    expect(r.instance.cutTime).toBeNull();
    expect(new Set(r.reads).size).toBe(r.reads.length);
    expect(r.icons.filter((i) => i.view === 'model').map((i) => i.id)).toEqual(['minecraft:diamond_sword']);
    expect(r.cues).toEqual([{ id: params.equipSound, t: equipAt(win), gain: params.volume }]);
    const stamp = r.take(win.duration / 2);
    expect(stamp.alpha).toBe(1);
    r.take(equipAt(win));
    expect(r.icons[0]!.node.position.x).toBe(114);
    expect(r.icons[3]!.node.position.x).toBe(680);
    for (const t of [0, 1 / 60, win.duration - 1 / 60, win.duration]) expect(r.take(t)).toMatchObject({ alpha: 0, visible: false });
    expect(r.take(win.duration / 2)).toEqual(stamp);
    r.instance.dispose?.();
    expect(r.released()).toBe(false);
  });

  it('T-TPL-D016-6 无资源时动作可重放，空来源不冒领战力也不播放声音', async () => {
    for (const stage of stages) {
      const r = await replay({ ...defaults, portrait: 'custom:missing', equipSound: null }, stage, true);
      const landing = r.take(equipAt(windows(defaults)));
      expect(landing.visible).toBe(true);
      expect(landing.pose.flat().every(Number.isFinite)).toBe(true);
      expect(r.cues).toEqual([]);
      r.instance.dispose?.();
    }
    const params = { ...defaults, grid: '-', move: 1 };
    const empty = await replay(params);
    expect(empty.cues).toEqual([]);
    const state = loadout(params);
    const layout = inventoryLayout(stages[0]!, 'center', 1, 0);
    expect(inventoryFrame(3, windows(params), layout, state)).toMatchObject({ power: state.before, flash: 0, landed: false });
    empty.instance.dispose?.();
  });
});

// C101 原片 141，按实际帧率直接喂给模板。结构坐标从远角起，与 chamberGrid 的放置规则一致。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { frameCount, subframeTimes } from '../../packages/engine/src/frames';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { chamberGrid, sectionFilter } from '../../packages/templates/pocket-find/src/chamber';
import { driftOffset, popScale, refFrame } from '../../packages/templates/pocket-find/src/layout';
import template from '../../packages/templates/pocket-find/src/index';
import { chamberLight } from '../../packages/templates/pocket-find/src/light';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, StructureInputSchema, type SetupContext, type StructureInput } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/pocket-find/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const defaults = defaultParams(defs, { locale: 'zh-CN' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const scale = (frame: number) => popScale(frame / 60, win, Number(defaults.overshoot));
const section = { azimuth: 225 * Math.PI / 180, cutTop: 5, cutNearWalls: true, wallKeep: 2, cutDepth: 3 };

describe('T-TPL-C101 掌心拾获', () => {
  it('默认双语参数载入，首尾均计入 226 帧', () => {
    expect(manifest.id).toBe('allay.builtin.pocket-find');
    expect(manifest.category).toBe('overlay');
    for (const locale of ['zh-CN', 'en'] as const) {
      const params = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, params)).toEqual(params);
    }
    expect([defaults.inDuration, defaults.hold, defaults.outDuration]).toEqual([28 / 60, 152 / 60, 45 / 60]);
    expect(defaults.structure).toBe('minecraft:trial_chambers/chamber/chamber_4');
    expect(defaults.sound).toBe('minecraft:entity.item.pickup');
    expect(frameCount(win.duration, 60)).toBe(226);
    expect(refFrame(194 / 60, win)).toBeCloseTo(194, 8);
  });

  it('T-TPL-C101-1 逐帧检验两次峰值、收缩及尾部空场', () => {
    for (const [frame, expected] of [
      [5, 0], [6, 0.009], [10, 0.747], [14, 1.0977], [15, 1.09955], [16, 1.099],
      [22, 1.0386], [28, 1.0005], [100, 1], [184, 1.0529], [190, 1.0995],
      [191, 1.0997], [192, 1.0935], [196, 0.515], [199, 0.031],
    ] as const) expect(scale(frame)).toBeCloseTo(expected, 5);
    for (let n = 200; n <= 225; n++) expect(scale(n)).toBe(0);
    expect(popScale(15 / 60, win, 0)).toBe(1);
  });

  it('T-TPL-C101-2 从第 36 帧墙角追踪到第 100 帧漂移极值，两轴分别回摆', () => {
    for (const [frame, x, y] of [[36, 321, 172], [100, 317.4, 177.91], [160, 320.73, 171.89]] as const) {
      const d = driftOffset(frame / 60, win, 1);
      expect(Math.abs(320 + d.x / 3 - x)).toBeLessThan(0.11);
      expect(Math.abs(180 - d.y / 3 - y)).toBeLessThan(0.11);
    }
    expect(driftOffset(0, win, 0)).toEqual(driftOffset(100 / 60, win, 0));
  });

  it('T-TPL-C101-7 每半帧核对漂移方向、完整振幅和关闭后的固定锚点', () => {
    const xs: number[] = [];
    const ys: number[] = [];
    for (let n = 0; n <= 450; n++) {
      const t = n / 120;
      const d = driftOffset(t, win, 1);
      const x = 320 + d.x / 3;
      const y = 180 - d.y / 3;
      expect(driftOffset(t, win, 0)).toEqual({ x: 0, y: 15 });
      if (n > 0) {
        const dx = x - xs[n - 1]!;
        const dy = y - ys[n - 1]!;
        expect(Math.abs(dx)).toBeLessThan(0.041);
        expect(Math.abs(dy)).toBeLessThan(0.074);
        expect((n <= 200 ? -dx : dx)).toBeGreaterThanOrEqual(-1e-8);
        expect(n <= 80 || n > 200 && n <= 320 ? -dy : dy).toBeGreaterThanOrEqual(-1e-8);
      }
      xs.push(x);
      ys.push(y);
    }
    expect(Math.min(...xs)).toBeCloseTo(317.4, 7);
    expect(Math.max(...xs)).toBeCloseTo(322.2, 7);
    expect(Math.min(...ys)).toBeCloseTo(171.89, 7);
    expect(Math.max(...ys)).toBeCloseTo(177.91, 7);
  });

  it('T-TPL-C101-3 两个预设：平原小屋换结构、不剖开，没有未知键', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map((p) => p.key)).toEqual(['standard', 'small-house']);
    const keys = new Set(defs.map((p) => p.key));
    for (const p of presets) for (const k of Object.keys(p.params)) expect(keys.has(k)).toBe(true);
    const house = applyPreset(defs, presets[1]!, { locale: 'en' });
    expect([house.structure, house.cutNearWalls, house.cutTop]).toEqual(['minecraft:village/plains/houses/plains_small_house_1', false, 0]);
  });

  it('T-TPL-C101-4 乱序跳帧复现，三种帧率下的极端时长留足快门余量', () => {
    const seq = [5, 6, 7, 15, 191, 199, 200];
    const first = seq.map(scale);
    scale(100);
    expect(seq.map(scale)).toEqual(first);
    for (const fps of [24, 30, 60]) {
      for (const [i, h, o] of [[0.2, 0.2, 0.2], [3, 12, 3]] as const) {
        const w = overlayWindows(fps, i, h, o);
        for (const t of [0, 0.5 / fps, w.duration - 0.5 / fps, w.duration]) expect(popScale(t, w, 0.3)).toBe(0);
      }
    }
  });

  it('T-TPL-C101-5 两层剖面保留角柱、横梁、阶梯朝向和两组蛛网；合墙后箱子不穿墙', () => {
    const { grid, chest } = chamberGrid(section);
    expect(StructureInputSchema.safeParse(grid).success).toBe(true);
    const at = (x: number, y: number, z: number) => grid.palette[grid.blocks[(y * 22 + 21 - z) * 22 + 21 - x]!]!;
    expect(at(0, 11, 21)).toBe('minecraft:tuff_bricks');
    expect(at(4, 8, 1)).toContain('copper_bulb[lit=true');
    expect(at(12, 6, 17)).toBe('minecraft:copper_block');
    expect(at(9, 6, 11)).toContain('stairs[facing=south');
    expect(at(9, 2, 15)).toContain('stairs[facing=south');
    expect(at(5, 8, 21)).toBe('minecraft:air');
    // 俯视的井口、右廊内退的铜沿和下层格栅的实心衬墙。
    expect(at(10, 6, 4)).toBe('minecraft:air');
    expect(at(10, 5, 4)).toBe('minecraft:air');
    expect(at(18, 6, 11)).toBe('minecraft:copper_block');
    expect(at(18, 6, 12)).toBe('minecraft:air');
    expect(at(15, 2, 16)).toContain('copper_grate');
    expect(at(14, 2, 16)).toBe('minecraft:tuff_bricks');
    expect(at(2, 8, 4)).toContain('trial_spawner');
    expect(at(21, 2, 19)).toBe('minecraft:copper_block');
    expect(at(21, 3, 19)).toContain('trial_spawner');
    expect(at(21, 4, 19)).toBe('minecraft:air');
    expect(at(20, 2, 20)).toContain('cut_copper_slab');
    expect(at(9, 12, 0)).toBe('minecraft:air');
    const count = (name: string) => Array.from(grid.blocks).filter(i => grid.palette[i]!.includes(name)).length;
    expect(count('trial_spawner')).toBe(4);
    expect(count('cobweb')).toBe(8);
    expect(chest).toBe(true);
    expect(chamberGrid({ ...section, cutNearWalls: false }).chest).toBe(false);
    const cut = sectionFilter([22, 17, 22], section);
    expect([cut(0, 4, 10), cut(0, 1, 10), cut(15, 11, 15)]).toEqual([false, true, true]);
  });

  it('T-TPL-C101-8 井口透光，廊下遮光，铜带与氧化铜分开调色', () => {
    const { grid } = chamberGrid(section);
    const gain = chamberLight(grid);
    const under = gain(17, 1, 5, 17, 2, 5);
    const open = gain(3, 1, 7, 3, 2, 7);
    expect(under[1]).toBeLessThan(open[1] * 0.75);
    expect(open[0]).toBeGreaterThan(open[2]);
    expect(gain(9, 6, 4, 9, 7, 4)[0]).toBeLessThan(open[0]);
    expect(gain(17, 8, 20, 18, 9, 20)[0]).toBeGreaterThan(1);
  });

  it('T-TPL-C101-9 全开快门不侵入空场，陡升与收回在整帧两侧连续', () => {
    for (const n of [0, 5, 200, 225]) {
      for (const t of subframeTimes(n / 60, 16, 360, 60, win.duration)) {
        expect(popScale(t, win, 0.0997)).toBe(0);
      }
    }
    for (const [n, expected] of [[7, 0.051], [9, 0.32], [11, 0.964], [195, 0.895], [197, 0.2]] as const) {
      expect(scale(n)).toBeCloseTo(expected, 6);
    }
    for (const n of [9, 10, 11, 195, 196, 197]) {
      const before = scale(n) - scale(n - 0.001);
      const after = scale(n + 0.001) - scale(n);
      expect(before * after).toBeGreaterThan(0);
      expect(before).toBeCloseTo(after, 5);
    }
  });

  it('T-TPL-C101-6 经公开入口摆放结构和箱子，三画幅在峰值可见，音效对准第 5、194 帧', async () => {
    const requireEngine = createRequire(new URL('../../packages/engine/package.json', import.meta.url));
    const THREE: SetupContext['THREE'] = await import(pathToFileURL(join(dirname(requireEngine.resolve('three')), 'three.module.js')).href);
    for (const [width, height] of [[1920, 1080], [1080, 1920], [1080, 1080]] as const) {
      const scene = new THREE.Scene();
      const cues: number[] = [];
      const chest = new THREE.Group();
      const mesh = new THREE.Group();
      const instance = await template.setup({
        THREE, params: defaults, scene, stage: { width, height, fps: 60 },
        setCamera() {}, post: () => ({ enabled: true }),
        audio: { cue: (_: string, t: number) => cues.push(t * 60) },
        resources: {
          texture: () => new THREE.Texture(),
          entity: (id: string) => {
            expect(id).toBe('minecraft:chest');
            return { object: chest };
          },
          buildStructure(grid: StructureInput) {
            const cells = Array.from(grid.blocks, (id, i) => ({ id, x: i % 22, y: Math.floor(i / 484), z: Math.floor(i / 22) % 22 })).filter(c => c.id);
            return { size: grid.size, blockCount: cells.length, block: (i: number) => cells[i], mesh: () => ({ object: mesh, commit() {}, dispose() {} }) };
          },
        },
      } as unknown as SetupContext);
      expect(cues.map(Math.round)).toEqual([5, 194]);
      expect(chest.position.toArray()).toEqual([1.5, 7, 10.5]);
      expect(chest.parent).toBe(mesh.parent);
      const pivot = scene.children[0]!;
      instance.update(15 / 60);
      expect(pivot.visible).toBe(true);
      const span = mesh.parent!.scale.x * 22 * Math.SQRT2 * pivot.scale.x;
      expect(span).toBeCloseTo(900 * 1.09955, 0);
      instance.update(200 / 60);
      expect(pivot.visible).toBe(false);
      instance.update(100 / 60);
      expect(pivot.visible).toBe(true);
      expect(pivot.scale.x).toBe(1);
      instance.dispose?.();
    }
  });
});

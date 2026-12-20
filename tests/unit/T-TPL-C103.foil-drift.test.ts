// C103 纸片浮光 allay.builtin.foil-drift 的验收测试（docs/templates/foil-drift.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、出场顺序、浮动的相位、盔甲模型的展开图和辉光的层次。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { PlayerOptions, SetupContext } from '../../packages/template-sdk/src/index';
import { frameCount, subframeTimes } from '../../packages/engine/src/frames';
import template from '../../packages/templates/foil-drift/src/index';
import { describe, expect, it } from 'vitest';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { armorBoxes, armorFaces, armorOf, armorTextureId, boxFaces, dyeArmor } from '../../packages/templates/foil-drift/src/armor';
import { blurGrid, haloAlpha, rasterFaces, type HaloFace } from '../../packages/templates/foil-drift/src/halo';
import { HALO, ITEMS, SEG, VIEW, itemPose } from '../../packages/templates/foil-drift/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(pathToFileURL(resolve('three')).href) as SetupContext['THREE'];

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/foil-drift/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C103 纸片浮光', () => {
  it('manifest 合法：默认参数能装载，叠加层；默认时长按参考片三段；预设没有未知键', () => {
    expect(manifest.id).toBe('allay.builtin.foil-drift');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    const r = refDurations(SEG);
    const get = (k: string) => defs.find((d) => d.key === k)?.default;
    expect(get('inDuration')).toBeCloseTo(r.inDuration, 3);
    expect(get('hold')).toBeCloseTo(r.hold, 3);
    expect(get('outDuration')).toBeCloseTo(r.outDuration, 3);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of manifest.presets ?? []) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
    for (const key of ['diamond', 'netherite']) {
      const set = manifest.presets!.find(p => p.key === key)!;
      const preset = applyPreset(defs, set, { locale: 'zh-CN' });
      expect([preset.item1, preset.item2, preset.item3]).toEqual(
        ['helmet', 'leggings', 'chestplate'].map(slot => `minecraft:${key}_${slot}`),
      );
    }
  });

  it('T-TPL-C103-1 默认 189 帧，护腿先起，头盔和胸甲晚四帧，缩没前持续浮动', () => {
    const p = defaultParams(defs, { locale: 'zh-CN' });
    expect([p.item1, p.item2, p.item3]).toEqual(['minecraft:netherite_helmet', 'minecraft:netherite_leggings', 'minecraft:netherite_chestplate']);
    const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
    expect(frameCount(win.duration, 60)).toBe(189);
    for (const n of [1, 5, 17, 21, 39, 92, 165, 182, 183, 186, 187]) {
      expect(refFrameAt(n / 60, win, SEG)).toBeCloseTo(n, 8);
    }
    expect(itemPose(1, 1).scale).toBeCloseTo(0.073);
    expect(itemPose(0, 4).scale).toBeCloseTo(0.023, 3);
    expect(itemPose(2, 5).scale).toBeCloseTo(0.073);
    expect(itemPose(1, 17).scale).toBeCloseTo(1.1105, 6);
    expect(itemPose(1, 100).scale).toBe(1);
    for (let n = 37; n <= 164; n++) {
      for (const i of [0, 1, 2]) expect(itemPose(i, n).scale).toBe(1);
    }
    expect(itemPose(1, 17).scale).toBeGreaterThan(itemPose(1, 16).scale);
    expect(itemPose(1, 17).scale).toBeGreaterThan(itemPose(1, 18).scale);
    expect(itemPose(2, 21).scale).toBeCloseTo(1.1105, 4);
    expect(itemPose(1, 182).scale).toBeCloseTo(0.3);
    expect(itemPose(1, 183).scale).toBe(0);
    expect(itemPose(0, 186).scale).toBeCloseTo(0.3);
    expect(itemPose(2, 187).scale).toBe(0);
  });

  it('T-TPL-C103-2 三列的最高点、最低点及地影随高度变化', () => {
    for (const [i, up, down] of [[0, 92, 130], [1, 107, 69], [2, 44, 84]] as const) {
      const a = itemPose(i, up);
      const b = itemPose(i, down);
      for (const d of [-1, 1]) {
        expect(itemPose(i, up + d).y).toBeGreaterThan(a.y);
        expect(itemPose(i, down + d).y).toBeLessThan(b.y);
      }
      expect(Math.abs(b.y - a.y - 33)).toBeLessThan(0.8);
      expect(a.opacity).toBeLessThan(b.opacity);
      expect(a.shadowWidth).toBeLessThan(b.shadowWidth);
    }
    expect(itemPose(0, 92).y).toBeCloseTo(170.88, 2);
    expect(itemPose(1, 48).y).toBeCloseTo(196.5, 2);
    expect(itemPose(2, 84).y).toBeCloseTo(206.74, 2);
  });

  it('T-TPL-C103-3 盔甲是穿上身的立体模型：槽位、贴图和长方体展开图同游戏', () => {
    expect(armorOf('minecraft:golden_chestplate')).toEqual({ slot: 'chest', material: 'gold' });
    expect(armorOf('minecraft:diamond_leggings')).toEqual({ slot: 'legs', material: 'diamond' });
    expect(armorOf('minecraft:turtle_helmet')).toEqual({ slot: 'head', material: 'turtle_scute' });
    expect(armorOf('minecraft:diamond')).toBeNull();
    expect(armorTextureId('legs', 'gold')).toBe('minecraft:entity/equipment/humanoid_leggings/gold');
    expect(armorTextureId('chest', 'gold')).toBe('minecraft:entity/equipment/humanoid/gold');
    expect(armorBoxes('chest')).toHaveLength(3);
    expect(armorBoxes('head').map((b) => b.grow)).toEqual([1, 1.5]);
    // 身体：8 × 12 × 4，贴图左上 (16, 16)；正面是 (20, 20)–(28, 32)
    const faces = boxFaces(armorBoxes('chest')[0]!);
    expect(faces).toHaveLength(6);
    const front = faces.find((f) => f.normal[2] === 1)!;
    const us = front.uv.map((p) => p[0]);
    const vs = front.uv.map((p) => p[1]);
    expect([Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)]).toEqual([20, 28, 20, 32]);
    // 每个面的法线和面同向（四个角共面、法线垂直于边）
    for (const f of faces) {
      const [a, b] = f.corners;
      const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      expect(Math.abs(e[0]! * f.normal[0] + e[1]! * f.normal[1] + e[2]! * f.normal[2])).toBeLessThan(1e-9);
    }
  });

  it('T-TPL-C103-4 光晕：剪影做高斯模糊乘增益，轮廓外的不透明度剖面和参考片量的一致（0.85 → 0.1，约 100 像素）', () => {
    // 一个 200 × 200 的不透明方块，光晕从它右边往外量
    const px = { data: new Uint8Array([200, 100, 50, 255]), w: 1, h: 1, rowZeroAtBottom: true };
    const face = { corners: [[-100, 100, 0], [100, 100, 0], [100, -100, 0], [-100, -100, 0]] as const, uv: [[0, 0], [1, 0], [1, 1], [0, 1]] as const, normal: [0, 0, 1] as const };
    const g = blurGrid(rasterFaces([face], 0, 1, px, HALO.cell, HALO.margin), HALO.sigma / HALO.cell);
    const at = (d: number) => {
      const gx = Math.floor((100 + d + (g.W * g.cell) / 2) / g.cell);
      const gy = Math.floor(g.H / 2);
      return haloAlpha(g.rgba[(gy * g.W + gx) * 4 + 3]!, HALO.gain);
    };
    // 参考片（第 60、90、120 帧，7 条剖面）：0–20 像素约 0.85，30 约 0.5，50 约 0.35，75 约 0.2，100 约 0.1
    expect(at(2)).toBeGreaterThan(0.7);
    expect(at(30)).toBeGreaterThan(0.4);
    expect(at(30)).toBeLessThan(0.65);
    expect(at(50)).toBeGreaterThan(0.25);
    expect(at(50)).toBeLessThan(0.45);
    expect(at(75)).toBeLessThan(0.25);
    expect(at(100)).toBeLessThan(0.12);
    // 颜色是物品自己的颜色（预乘颜色 / 覆盖率）
    const o = (Math.floor(g.H / 2) * g.W + Math.floor((140 + (g.W * g.cell) / 2) / g.cell)) * 4;
    expect(g.rgba[o]! / g.rgba[o + 3]!).toBeCloseTo(200 / 255, 2);
    // 盔甲的剪影能画出来：胸甲正面占得住
    const chest = rasterFaces(armorFaces('chest'), VIEW.pitch, 19, { data: new Uint8Array(64 * 32 * 4).fill(255), w: 64, h: 32, rowZeroAtBottom: true }, HALO.cell, HALO.margin);
    let n = 0;
    for (let i = 3; i < chest.rgba.length; i += 4) if (chest.rgba[i]! > 0) n++;
    expect(n * HALO.cell * HALO.cell).toBeGreaterThan(18 * 12 * 19 * 19 * 0.8);
  });

  it('T-TPL-C103-5 参考片帧号和时刻互逆（时长改变也成立）；物品没有逐帧偏航', () => {
    expect(ITEMS.every((it) => !('yawPeak' in it))).toBe(true);
    for (const [i, h, o] of [[0.65, 2.1, 23 / 60], [0.2, 0.1, 0.2], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      for (const f of [10, 100, 180]) expect(refFrameAt(timeAtRef(f, w, SEG), w, SEG)).toBeCloseTo(f, 6);
    }
  });

  it('T-TPL-C103-7 镜像腿筒共用两格膝灯，侧面不染金，透孔与原版明暗保留', () => {
    const pixels = new Uint8Array(64 * 32 * 4).fill(74);
    const index = (u: number, v: number) => ((31 - v) * 64 + u) * 4;
    for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
    pixels[index(3, 25) + 3] = 0;
    pixels.fill(45, index(6, 25), index(6, 25) + 3);
    const dyed = dyeArmor({ data: pixels, w: 64, h: 32, rowZeroAtBottom: true }, 'legs');
    const at = (u: number, v: number) => dyed.data.slice(index(u, v), index(u, v) + 4);
    const gold = Array.from({ length: 16 }, (_, u) => u).filter(u => at(u, 25)[1]! > 150 && at(u, 25)[2]! < 90);
    expect(gold).toEqual([5, 6]);
    expect(at(5, 25)[0]).toBeGreaterThan(at(6, 25)[0]!);
    expect(at(3, 25)[3]).toBe(0);
    expect(at(5, 26)[1]).toBeLessThan(80);
    expect(at(5, 28)[2]).toBeGreaterThan(at(5, 28)[0]!);
    expect(pixels[index(5, 25)]).toBe(74);
  });

  it('T-TPL-C103-8 两片交叉时逐点取最近的面，反过来提交仍取同一层', () => {
    const face = (u: number, z: number): HaloFace => ({
      corners: [[-4, 3, z], [4, 3, -z], [4, -3, -z], [-4, -3, z]],
      uv: [[u, 0], [u, 0], [u, 0], [u, 0]], normal: [0, 0, 1],
    });
    const px = { data: new Uint8Array([255, 0, 0, 255, 0, 0, 255, 255]), w: 2, h: 1, rowZeroAtBottom: true };
    const faces = [face(0, 2), face(1, -2)];
    const a = rasterFaces(faces, 0, 1, px, 1, 0);
    const b = rasterFaces(faces.reverse(), 0, 1, px, 1, 0);
    expect(a.rgba).toEqual(b.rgba);
    const color = (x: number) => Array.from(a.rgba.slice(4 * (4 * a.W + x), 4 * (4 * a.W + x + 1)));
    expect(color(1)).toEqual([1, 0, 0, 1]);
    expect(color(6)).toEqual([0, 0, 1, 1]);
  });

  it('T-TPL-C103-6 公开装备接口独立装载，保留原始纹素与透明孔，回跳到第 48 帧时复现姿势与亮度', async () => {
    const params = defaultParams(defs, { locale: 'en' });
    const scene = new THREE.Scene();
    const equipment: PlayerOptions[] = [];
    const pixels = new Uint8Array(64 * 32 * 4).fill(85);
    for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
    pixels[3] = 0;
    const original = pixels.slice();
    const source = new THREE.DataTexture(pixels, 64, 32);
    const instance = await template.setup({
      THREE, params, scene, stage: { width: 1920, height: 1080, fps: 60 },
      resources: {
        texture: async () => source,
        player: async (skin: null, opts: PlayerOptions) => {
          expect(skin).toBeNull();
          equipment.push(opts);
          return { object: new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.2)) };
        },
      },
      audio: { cue() {} },
    } as unknown as SetupContext);
    expect(equipment.map((e) => e.armor)).toEqual([{ head: 'netherite' }, { legs: 'netherite' }, { chest: 'netherite' }]);
    expect(equipment.every((e) => e.hideBody)).toBe(true);
    expect(equipment[1]?.pose?.parts?.rightLeg?.z).toBe(9);
    expect(equipment[1]?.pose?.parts?.leftLeg?.z).toBe(-9);
    expect(equipment[2]?.pose?.parts?.rightArm?.z).toBe(4);
    expect(equipment[2]?.pose?.parts?.leftArm?.z).toBe(-4);
    const groups = scene.children.filter((child) => child instanceof THREE.Group);
    const at = (n: number) => {
      instance.update(n / 60);
      return groups.map((g) => g.visible ? [g.position.x, g.position.y, g.scale.x] : null);
    };
    expect(at(0)).toEqual([null, null, null]);
    expect(at(1).map(Boolean)).toEqual([false, true, false]);
    expect(at(2).map(Boolean)).toEqual([false, true, false]);
    expect(at(3).map(Boolean)).toEqual([true, true, true]);
    const pose = at(48);
    expect(pose[1]?.[1]).toBeCloseTo(-49.5);
    const shadows = scene.children.filter(c => c instanceof THREE.Mesh);
    expect(shadows).toHaveLength(3);
    expect(shadows[0]!.scale.x / 3).toBeCloseTo(1.15 * itemPose(0, 48).shadowWidth, 5);
    expect(shadows[2]!.scale.y / 3).toBe(23);
    expect(at(100)[1]?.[2]).toBe(3);
    expect(at(182).map(Boolean)).toEqual([true, true, true]);
    expect(at(183).map(Boolean)).toEqual([true, false, true]);
    expect(at(186).map(Boolean)).toEqual([true, false, true]);
    expect(at(187)).toEqual([null, null, null]);
    for (const n of [0, 188]) {
      for (const t of subframeTimes(n / 60, 16, 360, 60, instance.duration)) {
        instance.update(t);
        expect([...groups, ...shadows].every(v => !v.visible)).toBe(true);
      }
    }
    expect(at(188)).toEqual([null, null, null]);
    expect(at(48)).toEqual(pose);
    const dyed = dyeArmor({ data: pixels, w: 64, h: 32, rowZeroAtBottom: true }, 'legs');
    expect(dyed.data[3]).toBe(0);
    expect(dyed.data).not.toEqual(original);
    expect(pixels).toEqual(original);
    instance.dispose?.();
    source.dispose();
  });
});

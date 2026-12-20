// C147 格框崩落。时间断言用原片零基帧号，场景测试只建对象，不创建渲染器。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import { defaultParams, parseManifest, sanitizeParams, type SetupContext } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/frame-collapse/src/index';
import { CRACK_FRAMES, SEG, SLOT, SHATTER_FRAME, coverTone, crackStage, panelAt, slotTone, sweepAt } from '../../packages/templates/frame-collapse/src/layout';
import { SHARDS, shardAt } from '../../packages/templates/frame-collapse/src/shards';

const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(pathToFileURL(resolve('three')).href) as SetupContext['THREE'];
const path = new URL('../../packages/templates/frame-collapse/manifest.json', import.meta.url);
const result = parseManifest(JSON.parse(readFileSync(path, 'utf8')));
if (!result.ok) throw new Error(JSON.stringify(result));
const manifest = result.manifest;
const defs = manifest.params ?? [];
// 记录爆开、分批消失和最后一片的边界。末尾回取一次，检查绘制范围能恢复。
const shardCounts = [[79, 0], [80, 67], [90, 67], [98, 50], [100, 38], [110, 5], [116, 1], [117, 0], [120, 0], [90, 67]] as const;

function checkShardDraws(scene: InstanceType<typeof THREE.Scene>, updateFrame: (frame: number) => void) {
  const debris = scene.children.find(child => child instanceof THREE.Mesh);
  if (!(debris instanceof THREE.Mesh)) throw new Error('缺少碎片网格');
  for (const [frame, count] of shardCounts) {
    updateFrame(frame);
    expect(debris.visible ? debris.geometry.drawRange.count : 0, `碎片索引 f=${frame}`).toBe(count * 6);
  }
}

describe('T-TPL-C147 格框崩落', () => {
  it('双语默认值和预设可用，时长对应含端点的 186 帧', () => {
    expect(manifest.id).toBe('allay.builtin.frame-collapse');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject({ ...refDurations(SEG), item: 'minecraft:diamond_chestplate' });
      expect(sanitizeParams(defs, p)).toEqual(p);
      expect(frameCount(Number(p.inDuration) + Number(p.hold) + Number(p.outDuration), 60)).toBe(186);
      for (const preset of manifest.presets ?? []) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
  });

  it('T-TPL-C147-1 两种切角不同，核对第 12 和 160 帧的水平、垂直剖面和物品净空', () => {
    expect([0, 1, 2, 3, 27, 28, 29].map((x) => coverTone(x, 14))).toEqual([0, 237, 197, 197, 197, 79, 0]);
    expect(coverTone(0, 0)).toBe(-1);
    expect(coverTone(1, 1)).toBe(0);
    expect(coverTone(2, 2)).toBe(237);
    expect(slotTone(3, 8)).toBe(-1);
    expect(slotTone(8, 8)).toBe(0);
    expect([2, 9, 23, 31, 39, 128, 134, 149, 160].map((x) => slotTone(x, 82))).toEqual([0, 253, 197, 47, 139, 253, 197, 82, 0]);
    expect([2, 8, 23, 34, 41, 132, 140, 154, 163].map((y) => slotTone(82, y))).toEqual([0, 253, 197, 47, 139, 253, 197, 82, 0]);
    expect(SLOT.item).toBeLessThan(89);
    expect(SLOT.itemX + SLOT.width / 2 - SLOT.item / 2).toBeGreaterThan(35.1);
    // 四条内沿不对称，物品中心也偏左。投影单独向右下偏移。
    expect(SLOT.width / 2 + SLOT.itemX + SLOT.item / 2).toBeLessThan(SLOT.width - 36.4);
    expect((SLOT.height - SLOT.item) / 2).toBeGreaterThan(37.9);
    expect((SLOT.height + SLOT.item) / 2).toBeLessThan(SLOT.height - 36.1);
    expect(slotTone(SLOT.width / 2, SLOT.height / 2)).toBe(139);
  });

  it('T-TPL-C147-2 核对十级裂纹前后帧、过冲、反转和切换', () => {
    expect(CRACK_FRAMES).toEqual([24, 36, 42, 46, 50, 54, 59, 63, 67, 73]);
    for (const [stage, at] of CRACK_FRAMES.entries()) {
      expect([at - 1, at, at + 1].map(crackStage)).toEqual([stage - 1, stage, stage]);
    }
    expect(panelAt(8).width).toBeCloseTo(158.25);
    expect(panelAt(12).width).toBeCloseTo(149.7);
    expect(panelAt(39).angle * 180 / Math.PI).toBeCloseTo(1.99);
    expect(panelAt(74).angle * 180 / Math.PI).toBeCloseTo(-3.97);
    expect(panelAt(78).angle * 180 / Math.PI).toBeCloseTo(3.95);
    expect([79, 80, 81].map((n) => panelAt(n).cover)).toEqual([true, false, false]);
    expect(SHATTER_FRAME).toBe(80);
    expect(panelAt(98).width).toBeCloseTo(175.25);
    expect(panelAt(160).height).toBeCloseTo(164.67, 1);
    expect(panelAt(173).width).toBeGreaterThan(panelAt(174).width);
    expect(panelAt(180).width).toBeGreaterThan(0);
    expect(panelAt(181).width).toBe(0);
  });

  it('T-TPL-C147-3 时间可逆，改时长后碎片随片段伸缩，斜光晚段减速', () => {
    for (const [i, h, o] of [[2, 0.8, 17 / 60], [0.1, 0.1, 0.1], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      for (const f of [1, 10, 80, 98, 125, 175, 181]) expect(refFrameAt(timeAtRef(f, w, SEG), w, SEG)).toBeCloseTo(f, 6);
    }
    expect(sweepAt(134)).toBeCloseTo(0.471);
    expect(sweepAt(142) - sweepAt(140)).toBeLessThan(sweepAt(134) - sweepAt(132));
    const chip = SHARDS.find((part) => part[2] === 354 && part[3] === 63)!;
    expect(shardAt(chip, 90, true)).toMatchObject({ x: 354, y: 63, width: 17, gray: 62 });
    expect(shardAt(chip, 98, true).gray).toBe(62);
    expect(shardAt(chip, 99, true).gray).toBe(197);
    expect(shardAt(chip, 90, false).gray).toBe(197);
    expect(SHARDS.every((p) => !shardAt(p, 79, true).visible && !shardAt(p, 120, true).visible)).toBe(true);
    expect(SHARDS).toHaveLength(67);
    for (const [frame, count] of shardCounts) {
      expect(SHARDS.filter(p => shardAt(p, frame, true).visible), `碎片 f=${frame}`).toHaveLength(count);
    }
  });

  it('T-TPL-C147-4 三画幅实取场景，细柄物品与盖板独立，核对音效帧、回跳和首尾透明', async () => {
    for (const [width, height] of [[1920, 1080], [1080, 1080], [1080, 1920]] as const) {
      const scene = new THREE.Scene();
      const events: number[] = [];
      const icon = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 1), new THREE.MeshBasicMaterial());
      const instance = await template.setup({
        THREE, stage: { width, height, fps: 60 }, scene,
        params: { ...defaultParams(defs, { locale: 'en' }), item: 'minecraft:netherite_sword' },
        resources: {
          texture: async () => new THREE.Texture(),
          item: async () => ({
            single: (opts: { view: string; glint?: boolean }) => {
              expect(opts.view).toBe('gui');
              return opts.glint === false ? icon.clone() : icon;
            },
          }),
        },
        audio: { cue: (_id: string, t: number) => events.push(Math.round(t * 60)) },
      } as unknown as SetupContext);
      expect(events).toEqual([2, ...CRACK_FRAMES, 80]);
      const panel = icon.parent!.parent!;
      const shade = icon.parent!.children.find(child => child !== icon && child.position.z === 0)!;
      expect(icon.position.x * SLOT.width).toBeCloseTo(-3.1, 6);
      expect(Math.abs(icon.position.y)).toBe(0);
      expect(icon.scale.x * SLOT.width).toBeCloseTo(84.3, 6);
      expect(icon.scale.y * SLOT.height).toBeCloseTo(84.3, 6);
      expect((shade.position.x - icon.position.x) * SLOT.width).toBeCloseTo(5.3, 6);
      expect((shade.position.y - icon.position.y) * SLOT.height).toBeCloseTo(-5.3, 6);
      const at = (n: number) => {
        instance.update(n / 60);
        return [panel.visible, panel.visible && icon.parent!.visible, panel.scale.x];
      };
      expect(at(0)[0]).toBe(false);
      expect(at(1)[0]).toBe(true);
      expect(at(79)[1]).toBe(false);
      const reveal = at(80);
      expect(reveal).toEqual([true, true, 396]);
      expect(at(98)[2]).toBeCloseTo(525.75);
      expect(at(181)[0]).toBe(false);
      expect(at(80)).toEqual(reveal);
      expect(at(185)[0]).toBe(false);
      checkShardDraws(scene, at);
      instance.dispose?.();
      icon.geometry.dispose();
      icon.material.dispose();
    }
  });

  it('T-TPL-C147-5 缩短进入段后，碎片的实际绘制数量仍跟随破裂时刻', async () => {
    const scene = new THREE.Scene();
    const instance = await template.setup({
      THREE, scene, stage: { width: 640, height: 360, fps: 60 },
      params: { ...defaultParams(defs, { locale: 'en' }), inDuration: 1, cracks: false },
      resources: { item: async () => ({ single: () => new THREE.Group() }) },
      audio: { cue() {} },
    } as unknown as SetupContext);
    try {
      // 原始第 1–120 帧压到第 1–60 帧，首帧快门余量不变。
      checkShardDraws(scene, frame => instance.update((1 + (frame - 1) * 59 / 119) / 60));
    } finally {
      instance.dispose?.();
    }
  });
});

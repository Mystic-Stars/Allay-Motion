// T-TPL-LIB-DGN：地下城模板共用的 _lib/src/dungeons/（docs/template-catalog-dungeons.md 2.7、P-D3、P-D4、P-D5、P-D8、P-D10）。
// 纯函数直接测；建对象的函数用真实的 three（引擎依赖的那份）拼一个最小的 ctx。着色器本身要在显卡上看，本次没跑（batch-D0.md）。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import { DUNGEONS_VIEW, projectTopDown, topDownCamera } from '../../packages/templates/_lib/src/dungeons/camera';
import { beamAlpha, glowFalloff, glowTexture, lightBeam } from '../../packages/templates/_lib/src/dungeons/glow';
import { REF_HEIGHT, REF_WIDTH, refBlock, refBlockScale, refScreenPoint } from '../../packages/templates/_lib/src/dungeons/layout';
import { cooldownSector, maskedImage, roundRectDistance, sectorCovers, sectorMask, turnsOf } from '../../packages/templates/_lib/src/dungeons/mask';
import { createPanel, PANEL_FALLBACK, PANEL_TEXTURES, panelTexture } from '../../packages/templates/_lib/src/dungeons/panel';
import { RARITIES, RARITY_STYLES, rarityColors, readRarity } from '../../packages/templates/_lib/src/dungeons/rarity';
import { packResourceIds } from '../../scripts/dungeons-pack/index';

// three 是引擎包的依赖、不在仓库根目录：从引擎包解析（同 T-ITEM-GUI），和引擎代码用同一份模块
const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];

const WIDE = { width: 1920, height: 1080 };
const TALL = { width: 1080, height: 1920 };
const SQUARE = { width: 1080, height: 1080 };

function fakeCtx(stage = WIDE, textures: Record<string, unknown> = {}): { ctx: SetupContext; asked: unknown[] } {
  const asked: unknown[] = [];
  const ctx = {
    THREE,
    stage: { ...stage, aspect: stage.width / stage.height, fps: 60, pixelScale: 1 },
    resources: {
      texture: async (id: string, opts?: unknown) => {
        asked.push([id, opts]);
        return (textures[id] as never) ?? null;
      },
    },
    sprite: {
      create: () => {
        const object = new THREE.Group();
        return { object, setSize: (w: number, h: number) => object.scale.set(w, h, 1), setOpacity: () => undefined };
      },
    },
  } as unknown as SetupContext;
  return { ctx, asked };
}

describe('T-TPL-LIB-DGN 地下城的 _lib', () => {
  it('T-TPL-LIB-DGN-1 参考画面布局：16:9 下一参考像素一设计单位，九个停靠位置贴边，放不下时等比缩小、不出画', () => {
    expect(REF_WIDTH / REF_HEIGHT).toBeCloseTo(16 / 9);
    const bar = refBlock(WIDE, 800, 120, { anchor: 'bottom', margin: 20 });
    expect(bar.k).toBe(1);
    expect(bar.rect(0, 0, 800, 120)).toEqual({ x: 0, y: -1080 / 2 + 20 + 60, width: 800, height: 120 });
    const tl = refBlock(WIDE, 100, 50, { anchor: 'topLeft', margin: 10 });
    expect(tl.point(0, 0)).toEqual({ x: -960 + 10, y: 540 - 10 });
    const br = refBlock(WIDE, 100, 50, { anchor: 'bottomRight' });
    expect(br.point(100, 50)).toEqual({ x: 960, y: -540 });
    // 1800 宽的 Boss 血条在 9:16、1:1 下缩到放得下
    for (const stage of [TALL, SQUARE]) {
      const b = refBlock(stage, 1800, 60, { anchor: 'top', margin: 40 });
      expect(b.k).toBeCloseTo(stage.width / (1800 + 80));
      const r = b.rect(0, 0, 1800, 60);
      expect(r.x - r.width / 2).toBeGreaterThanOrEqual(-stage.width / 2 - 1e-9);
      expect(r.x + r.width / 2).toBeLessThanOrEqual(stage.width / 2 + 1e-9);
      expect(r.y + r.height / 2).toBeLessThanOrEqual(stage.height / 2 - 40 * b.k + 1e-9);
    }
    expect(refBlockScale(WIDE, 100, 100, 2)).toBe(2);
    expect(refBlockScale(WIDE, 100, 100, Number.NaN)).toBe(1);
    expect(refBlock(WIDE, 100, 100, { anchor: 'center', offset: [10, 20] }).point(50, 50)).toEqual({ x: 10, y: -20 });
    expect(refScreenPoint(WIDE, 960, 540)).toEqual({ x: 0, y: 0 });
    expect(refScreenPoint(WIDE, 0, 0)).toEqual({ x: -960, y: 540 });
  });

  it('T-TPL-LIB-DGN-2 稀有度表：三档齐全、颜色合法，镀金只换描边；不认识的值当普通', () => {
    expect(RARITIES).toEqual(['common', 'rare', 'unique']);
    for (const r of RARITIES) {
      const s = RARITY_STYLES[r];
      for (const c of [s.color, s.glow, s.back]) expect(c).toMatch(/^#[0-9a-f]{6}$/);
      expect(s.label['zh-CN'].length).toBeGreaterThan(0);
      expect(s.label.en.length).toBeGreaterThan(0);
    }
    expect(readRarity('rare')).toBe('rare');
    expect(readRarity('legendary')).toBe('common');
    expect(readRarity(undefined)).toBe('common');
    const plain = rarityColors('unique', false);
    const gilded = rarityColors('unique', true);
    expect({ ...gilded, edge: plain.edge }).toEqual(plain);
    expect(gilded.edge).not.toBe(plain.edge);
  });

  it('T-TPL-LIB-DGN-3 柔光：光晕中心实心、往外单调变淡、边上为 0；光柱底亮顶淡、两侧软边、中线最亮', () => {
    expect(glowFalloff(0)).toBe(1);
    expect(glowFalloff(1)).toBe(0);
    expect(glowFalloff(2)).toBe(0);
    let prev = 1;
    for (let r = 0; r < 1; r += 0.05) {
      const v = glowFalloff(r);
      expect(v).toBeLessThanOrEqual(prev + 1e-12);
      prev = v;
    }
    const shape = { base: 0.8, falloff: 1.5, soft: 0.6 };
    expect(beamAlpha(0.5, 0, shape)).toBeCloseTo(0.8);
    expect(beamAlpha(0.5, 1, shape)).toBe(0);
    expect(beamAlpha(0, 0.2, shape)).toBe(0);
    expect(beamAlpha(0.5, 0.3, shape)).toBeGreaterThan(beamAlpha(0.1, 0.3, shape));
    expect(beamAlpha(0.5, 0.2, shape)).toBeGreaterThan(beamAlpha(0.5, 0.6, shape));
    const { ctx } = fakeCtx();
    const tex = glowTexture(ctx, 32);
    const img = tex.image as { data: Uint8Array; width: number };
    expect(img.width).toBe(32);
    // 四角透明、中心不透明
    expect(img.data[3]).toBe(0);
    expect(img.data[(16 * 32 + 16) * 4 + 3]).toBeGreaterThan(240);
    const beam = lightBeam(ctx, { width: 40, height: 300, color: '#7cf5dc' });
    beam.setReach(0.5);
    beam.setOpacity(2);
    const u = (beam.mesh.material as InstanceType<typeof THREE.ShaderMaterial>).uniforms;
    expect(u.uReach!.value).toBe(0.5);
    expect(u.uOpacity!.value).toBe(1);
    beam.mesh.geometry.computeBoundingBox();
    expect(beam.mesh.geometry.boundingBox!.min.y).toBeCloseTo(0);
  });

  it('T-TPL-LIB-DGN-4 扇形遮罩：0 在正上方、顺时针；冷却从 12 点顺时针退去；环的内外半径', () => {
    expect(turnsOf(0, 1)).toBe(0);
    expect(turnsOf(1, 0)).toBeCloseTo(0.25);
    expect(turnsOf(0, -1)).toBeCloseTo(0.5);
    expect(turnsOf(-1, 0)).toBeCloseTo(0.75);
    const full = { inner: 0, outer: 1, ...cooldownSector(0) };
    expect(sectorCovers(0.3, 0.3, full)).toBe(true);
    expect(sectorCovers(-0.3, 0.3, full)).toBe(true);
    // 退了四分之一：右上象限露出来，其余还盖着
    const quarter = { inner: 0, outer: 1, ...cooldownSector(0.25) };
    expect(sectorCovers(0.3, 0.3, quarter)).toBe(false);
    expect(sectorCovers(0.3, -0.3, quarter)).toBe(true);
    expect(sectorCovers(-0.3, 0.3, quarter)).toBe(true);
    expect(sectorCovers(0.3, 0.3, { inner: 0, outer: 1, ...cooldownSector(1) })).toBe(false);
    const ring = { inner: 0.6, outer: 0.9, start: 0, end: 1 };
    expect(sectorCovers(0, 0.5, ring)).toBe(false);
    expect(sectorCovers(0, 0.75, ring)).toBe(true);
    expect(sectorCovers(0, 0.95, ring)).toBe(false);
    const { ctx } = fakeCtx();
    const m = sectorMask(ctx, 96, '#000000', { inner: 0, outer: 1, start: 0, end: 1 });
    m.set(cooldownSector(0.4));
    const u = (m.mesh.material as InstanceType<typeof THREE.ShaderMaterial>).uniforms;
    expect([u.uStart!.value, u.uEnd!.value]).toEqual([0.4, 1]);
  });

  it('T-TPL-LIB-DGN-5 图片裁剪：圆角矩形的距离（圆、方角、胶囊），没有图时画纯色', () => {
    expect(roundRectDistance(0, 0, 10, 10, 10)).toBeCloseTo(-10);
    expect(roundRectDistance(10, 0, 10, 10, 10)).toBeCloseTo(0);
    // 圆：对角线上半径 10 处在边上，方角时在里面
    expect(roundRectDistance(7.0710678, 7.0710678, 10, 10, 10)).toBeCloseTo(0, 5);
    expect(roundRectDistance(7.0710678, 7.0710678, 10, 10, 0)).toBeLessThan(0);
    expect(roundRectDistance(20, 0, 20, 5, 99)).toBeCloseTo(0);
    const { ctx } = fakeCtx();
    const img = maskedImage(ctx, null, { width: 80, height: 80, round: 1, fallback: '#336699' });
    const u = (img.mesh.material as InstanceType<typeof THREE.ShaderMaterial>).uniforms;
    expect(u.uHas!.value).toBe(0);
    img.setSize(120, 60);
    expect([img.mesh.scale.x, img.mesh.scale.y]).toEqual([120, 60]);
  });

  it('T-TPL-LIB-DGN-6 俯视角：projectTopDown 和 topDownCamera 建的相机逐点一致；原点在舞台中心', () => {
    for (const stage of [WIDE, TALL, SQUARE]) {
      const { ctx } = fakeCtx(stage);
      const view = DUNGEONS_VIEW[1];
      const cam = topDownCamera(ctx, view);
      cam.updateMatrixWorld(true);
      for (const [x, y, z] of [
        [0, 0, 0],
        [3, 0, -2],
        [-4, 2, 5],
        [1.5, 0.5, 0.25],
      ] as const) {
        const ndc = new THREE.Vector3(x, y, z).project(cam);
        const got = projectTopDown(stage, view, x, y, z);
        expect(got.x).toBeCloseTo((ndc.x * stage.width) / 2, 6);
        expect(got.y).toBeCloseTo((ndc.y * stage.height) / 2, 6);
      }
    }
    // 俯视：离镜头远的地面点（-z 方向）在屏幕上方
    expect(projectTopDown(WIDE, { pitch: 50, yaw: 0, viewHeight: 18 }, 0, 0, -3).y).toBeGreaterThan(0);
  });

  it('T-TPL-LIB-DGN-7 面板：取自建贴图要线性过滤、可选；缺贴图时画纯色面板；柔光在面板后面、四周外扩；面板贴图都在内置层里', async () => {
    const { ctx, asked } = fakeCtx();
    expect(await panelTexture(ctx, PANEL_TEXTURES.hudBar)).toBeNull();
    expect(asked).toEqual([[PANEL_TEXTURES.hudBar, { optional: true, filter: 'linear' }]]);
    const p = createPanel(ctx, null, { width: 300, height: 80, pixelSize: 1, glow: '#ffd77a', glowSpread: 10 });
    expect(p.object.children).toHaveLength(2);
    const [glow, body] = p.object.children as [InstanceType<typeof THREE.Mesh>, InstanceType<typeof THREE.Mesh>];
    expect((body.material as InstanceType<typeof THREE.MeshBasicMaterial>).color.getHexString()).toBe(new THREE.Color(PANEL_FALLBACK).getHexString());
    expect([body.scale.x, body.scale.y]).toEqual([300, 80]);
    expect([glow.scale.x, glow.scale.y]).toEqual([320, 100]);
    p.setOpacity(0.5);
    p.setGlow(0.5);
    expect((glow.material as InstanceType<typeof THREE.MeshBasicMaterial>).opacity).toBeCloseTo(0.25);
    expect((body.material as InstanceType<typeof THREE.MeshBasicMaterial>).opacity).toBeCloseTo(0.5);
    const provided = new Set(packResourceIds().textures);
    for (const id of Object.values(PANEL_TEXTURES)) expect(provided.has(id), id).toBe(true);
  });
});

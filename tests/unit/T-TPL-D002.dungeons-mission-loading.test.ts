// D002 关卡加载 allay.builtin.dungeons-mission-loading 的验收测试（docs/template-catalog-dungeons.md 2.1、6.3）。
// 画面本身（首末帧透明、同一时刻两次渲染一致、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、纯函数和导入 PNG 后的场景图层。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decodePng } from '../../packages/assets/src/index';
import { makeDataTexture } from '../../packages/engine/src/resources';
import { encodePng } from '../../scripts/mascot-bake/png';
import template from '../../packages/templates/dungeons-mission-loading/src/index';
import {
  kenBurns,
  layerAlpha,
  mulberry,
  paintLandscape,
  PALETTES,
  spinnerAlpha,
  textBlock,
  TEXT_H,
  TEXT_W,
  tipAlphas,
} from '../../packages/templates/dungeons-mission-loading/src/layout';
import { transitionWindows } from '../../packages/templates/_lib/src/timing';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type SetupContext } from '../../packages/template-sdk/src/index';

const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/dungeons-mission-loading/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-D002 关卡加载', () => {
  it('T-TPL-D002-1 manifest 合法：转场、第一个标签是 dungeons、默认参数清洗后不变、名字不带游戏名、插画可以换成文件', () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-mission-loading');
    expect(manifest.category).toBe('transition');
    expect(manifest.tags?.[0]).toBe('dungeons');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(JSON.stringify(manifest.name)).not.toMatch(/地下城|Dungeons/);
    expect(defs.find((d) => d.key === 'art')).toMatchObject({ type: 'texture', allowFile: true, default: '' });
  });

  it('T-TPL-D002-7 时间轴三段同时拉到上限时仍在 30 秒以内', () => {
    const limits = manifest.timeline?.segments.map(({ param }) => {
      const def = defs.find((d) => d.key === param);
      if (def?.type !== 'duration') throw new Error(param);
      return def.max;
    });
    expect(limits).toEqual([5, 20, 5]);
    expect(limits?.reduce((total, seconds) => total + seconds, 0)).toBeLessThanOrEqual(30);
  });

  it('T-TPL-D002-2 每个预设都能套上，至少两个、有强制 Unicode 字体', () => {
    const presets = manifest.presets ?? [];
    expect(presets.length).toBeGreaterThanOrEqual(2);
    for (const p of presets) {
      const applied = applyPreset(defs, p, { locale: 'zh-CN' });
      expect(sanitizeParams(defs, applied)).toEqual(applied);
    }
    for (const locale of ['zh-CN', 'en'] as const) {
      const quiet = applyPreset(defs, presets.find(p => p.key === 'quiet')!, { locale });
      expect(quiet).toMatchObject({ region: '', tips: '', spinner: 'none' });
      const unicode = applyPreset(defs, presets.find(p => p.key === 'force-unicode')!, { locale });
      for (const key of ['missionFont', 'regionFont', 'tipFont']) {
        expect(unicode[key]).toMatchObject({ family: 'embedded:uniform' });
      }
    }
  });

  it('T-TPL-D002-3 透明度：首末帧透明；剪辑点前后插画不透明、没有黑幕；退出段中间全黑', () => {
    const win = transitionWindows(60, 0.8, 3.2, 0.8);
    const p = { inStart: win.in.start, inEnd: win.in.end, outStart: win.out.start, outEnd: win.out.end, duration: win.duration };
    expect(layerAlpha(0, p).art).toBe(0);
    expect(layerAlpha(0, p).black).toBe(0);
    for (const t of [win.cutTime - 1 / 60, win.cutTime, win.cutTime + 1 / 60]) expect(layerAlpha(t, p)).toEqual({ art: 1, black: 0 });
    const mid = layerAlpha((win.out.start + win.out.end) / 2, p);
    expect(mid.black).toBeCloseTo(1);
    const end = layerAlpha(win.duration, p);
    expect(end.art + end.black).toBe(0);
  });

  it.each([
    [1920, 1080, 1, 0],
    [1080, 1920, 1, 128],
    [1080, 1080, 3, 0],
    [1920, 1080, 3, 255],
  ])('T-TPL-D002-8 %i×%i 导入边长 %i、中心 alpha 为 %i 的 PNG，剪辑点遮满、首末透明', async (width, height, size, alpha) => {
    // 白图只改中心像素的 alpha。3×3 图能检出只看首像素的错误，白色 RGB 能检出直接丢掉 alpha 的错误。
    const data = new Uint8Array(size * size * 4).fill(255);
    const centerAlpha = Math.floor(size * size / 2) * 4 + 3;
    data[centerAlpha] = alpha;
    const png = encodePng({ width: size, height: size, data });
    const image = await decodePng(png, async (bytes) => new Uint8Array(inflateSync(bytes)));
    const texture = makeDataTexture(image.width, image.height, image.data);
    const texels = texture.image.data;
    if (!texels) throw new Error('导入贴图缺少像素');
    const scene = new THREE.Scene();
    const art = 'file:00000000-0000-4000-8000-000000000002';
    const params = { ...defaultParams(defs), art, mission: '', region: '', tips: '' };
    const instance = await template.setup({
      THREE, scene, params, stage: { width, height, fps: 60 },
      resources: { texture: async (id: string) => id === art ? texture : null },
    } as unknown as SetupContext);
    try {
      const cut = instance.cutTime!;
      expect(cut).toBeCloseTo(2.4);
      const fade = (1 / 60 + 0.8) / 2;
      for (const t of [cut, cut - 1 / 60, cut + 1 / 60, fade]) {
        instance.update(t);
        scene.updateMatrixWorld(true);
        // 插画平面中心始终对应 UV (0.5, 0.5)。按 z 从后往前合成，只让覆盖整个舞台的平面参与遮盖。
        const layers = [...scene.children].sort((a, b) => a.position.z - b.position.z);
        let opacity = 0;
        const rgb = new THREE.Color(0);
        for (const layer of layers) {
          if (!(layer instanceof THREE.Mesh) || !layer.visible) continue;
          const mat = layer.material;
          if (!(mat instanceof THREE.MeshBasicMaterial) || !mat.visible) continue;
          const { min, max } = new THREE.Box3().setFromObject(layer);
          if (min.x > -width / 2 || max.x < width / 2 || min.y > -height / 2 || max.y < height / 2) continue;
          expect(mat.transparent).toBe(true);
          expect(mat.blending).toBe(THREE.NormalBlending);
          if (mat.map) expect(mat.map).toBe(texture);
          const a = mat.opacity * (mat.map ? texels[centerAlpha]! / 255 : 1);
          rgb.lerp(mat.color, a);
          opacity = a + opacity * (1 - a);
        }
        if (t !== fade) expect(opacity).toBe(1);
        else if (alpha === 0 || alpha === 255) expect(opacity).toBeCloseTo(0.5);
        for (const channel of rgb.toArray()) expect(channel).toBeCloseTo((alpha / 255) * (t === fade ? 0.5 : 1));
      }
      for (const t of [instance.duration, 0]) {
        instance.update(t);
        scene.traverseVisible((o) => {
          if (o instanceof THREE.Mesh) expect(o.material).toMatchObject({ transparent: true, opacity: 0 });
        });
      }
    } finally {
      instance.dispose?.();
      texture.dispose();
    }
  });

  it('T-TPL-D002-4 推近、提示轮换、加载图标', () => {
    expect(kenBurns(0, 4, 0.08, 0.03)).toEqual({ scale: 1, dx: -0.015 });
    expect(kenBurns(4, 4, 0.08, 0.03).scale).toBeCloseTo(1.08);
    expect(tipAlphas(0.5, 3, 0, 2.4)).toEqual([1, 0, 0]);
    expect(tipAlphas(2.4 + 0.5, 3, 0, 2.4)).toEqual([0, 1, 0]);
    const cross = tipAlphas(2.4 - 0.1, 3, 0, 2.4);
    expect(cross[0]! + cross[1]!).toBeCloseTo(1);
    expect(tipAlphas(1, 0, 0, 2)).toEqual([]);
    expect(tipAlphas(9, 1, 0, 2)).toEqual([1]);
    const a = Array.from({ length: 8 }, (_, i) => spinnerAlpha(i, 0.3));
    expect(Math.max(...a)).toBeLessThanOrEqual(1);
    expect(Math.min(...a)).toBeGreaterThanOrEqual(0.25);
  });

  it('T-TPL-D002-5 默认插画：同一组随机数逐字节相同、不透明、上面是天空下面是山', () => {
    for (const pal of Object.keys(PALETTES) as (keyof typeof PALETTES)[]) {
      const a = paintLandscape(160, 90, pal, mulberry(3));
      const b = paintLandscape(160, 90, pal, mulberry(3));
      expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
      for (let i = 3; i < a.length; i += 4) expect(a[i]).toBe(255);
    }
    const c = paintLandscape(160, 90, 'forest', mulberry(3));
    expect(Buffer.from(c).equals(Buffer.from(paintLandscape(160, 90, 'forest', mulberry(4))))).toBe(false);
  });

  it('T-TPL-D002-6 文字块：16:9 时左下角离边 96、70；三种画幅不出画', () => {
    const wide = textBlock({ width: 1920, height: 1080 }, 1);
    expect(wide.x(0) + 960).toBeCloseTo(96);
    expect(540 + wide.y(TEXT_H)).toBeCloseTo(70);
    for (const stage of [{ width: 1080, height: 1920 }, { width: 1080, height: 1080 }])
      for (const scale of [0.5, 1, 2]) {
        const b = textBlock(stage, scale);
        expect(b.x(0)).toBeGreaterThanOrEqual(-stage.width / 2);
        expect(b.x(TEXT_W)).toBeLessThanOrEqual(stage.width / 2 + 1e-6);
        expect(b.y(TEXT_H)).toBeGreaterThanOrEqual(-stage.height / 2 - 1e-6);
      }
  });
});

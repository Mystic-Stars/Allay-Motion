import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/revision-ledger/src/index';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, CHANGE, deltaText, lineAt, poseAt } from '../../packages/templates/revision-ledger/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/revision-ledger/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C204-7 金头盔与下界合金胸甲使用受光外壳，硬切前后只能看见其中一件', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
  const scene = new THREE.Scene();
  const textures = new Map<string, InstanceType<typeof THREE.Texture>>();
  const instance = await template.setup({
    THREE, scene, stage: { width: 640, height: 360, aspect: 16 / 9, fps: 60 },
    params: applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' }),
    resources: { texture: async (id: string) => {
      const texture = new THREE.Texture(); textures.set(id, texture); return texture;
    } },
    text: { rasterize: () => ({ width: 20, height: 8, data: new Uint8Array(160) }) }, audio: { cue: () => {} },
  } as unknown as SetupContext);
  try {
    for (const frame of [123, 124, 182, 123]) {
      instance.update(frame / 60);
      const seen: string[] = [];
      scene.traverseVisible(o => {
        if (!(o instanceof THREE.Mesh && o.material instanceof THREE.MeshLambertMaterial)) return;
        expect(Math.abs(o.parent!.rotation.y)).toBeGreaterThan(.3);
        expect(o.geometry.getAttribute('position')!.count).toBeGreaterThan(16);
        for (const [id, texture] of textures) if (o.material.map === texture) seen.push(id);
      });
      expect(seen).toEqual([`minecraft:entity/equipment/humanoid/${frame < 124 ? 'gold' : 'netherite'}`]);
    }
  } finally { instance.dispose?.(); }
});

it('T-TPL-C204-1 正负号和零值', () => {
  expect([3, 0, -4].map(deltaText)).toEqual(['+3', '0', '-4']);
  expect(poseAt(20).width).toBe(290);
});

it('T-TPL-C204-2 替换瞬间不混用两套说明', () => {
  expect([CHANGE - 1, CHANGE, CHANGE + 1].map(f => poseAt(f).upgraded)).toEqual([false, true, true]);
  for (const dt of [-0.25, 0, 0.25]) {
    expect(poseAt(CHANGE + dt, CHANGE).upgraded).toBe(true);
    expect(poseAt(CHANGE - 1 + dt, CHANGE - 1).upgraded).toBe(false);
  }
  expect(poseAt(328).scale).toBe(0);
  expect(poseAt(123).upgraded).toBe(false);
});

it('T-TPL-C204-5 标题前沿按横坐标展开，长正文受右框裁切', () => {
  for (const [f, x] of [[12, 274], [14, 314], [16, 354], [20, 402], [24, 413]] as const) {
    expect(lineAt(f, 0, poseAt(f).width).front + 252).toBe(x);
  }
  expect(lineAt(16, 1, 260).front).toBeGreaterThan(0);
  expect(lineAt(16, 2, 260).front).toBeLessThan(0);
  expect(lineAt(20, 3, 290).front).toBeLessThan(0);
  expect(lineAt(25, 2, poseAt(25).width).clip).toBe(196);
});

it('T-TPL-C204-6 升级时左右两处框顶不等高，抬升在下一帧达到峰值', () => {
  for (const [f, left, right] of [[123, 125, 120], [124, 123, 116], [125, 123, 114], [126, 123, 115], [130, 125, 120]] as const) {
    const { lift, angle } = poseAt(f);
    const edge = (x: number) => 180 - lift - 53.3 / Math.cos(angle) - (x - 328) * Math.tan(angle);
    expect(Math.abs(edge(240) - left)).toBeLessThan(1);
    expect(Math.abs(edge(490) - right)).toBeLessThan(1);
  }
  expect(poseAt(125).lift).toBeGreaterThan(poseAt(124).lift);
  expect(poseAt(150).lift).toBe(0);
});

it('T-TPL-C204-3 中英文预设与原片分段时长', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, alternate] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(standard).toMatchObject({ ...refDurations(SEG), motionBlur: true });
    expect(alternate).toMatchObject({'delta': -4});
    expect(sanitizeParams(manifest.params!, alternate!, { locale })).toEqual(alternate);
  }
});

it('T-TPL-C204-4 调时后分界和声音事件仍能逆向定位', () => {
  const win = overlayWindows(30, 0.37, 4.2, 0.9);
  for (const f of [SEG.inStart, SEG.inEnd, SEG.outStart, SEG.outEnd, 25, 123, 124, 125, 133, 324]) {
    expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  }
});

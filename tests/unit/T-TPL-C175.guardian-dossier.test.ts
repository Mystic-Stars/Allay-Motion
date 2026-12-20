import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/guardian-dossier/src/index';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { frameCount, subframeTimes } from '../../packages/engine/src/frames';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { CUES, SEG, pose } from '../../packages/templates/guardian-dossier/src/layout';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/guardian-dossier/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C175-1 中缝扩至全幅，左右同步裁切', () => {
  expect(pose(3).open).toBe(36);
  expect(pose(15).open).toBe(362);
  expect(pose(47).open).toBeGreaterThan(640);
});
it('T-TPL-C175-2 第 226 帧只剩 254 像素，234 帧闭合', () => {
  expect(pose(226).open).toBe(254);
  expect(pose(234).open).toBe(0);
  expect(manifest.params!.find(p => p.key === 'guardian')?.default).toBe('none');
  expect(manifest.params!.find(p => p.key === 'portrait')?.default).toBe('');
});
it('T-TPL-C175-3 双语预设可往返，默认总帧数和参考片一致', () => {
  for (const locale of ['zh-CN', 'en']) {
    const values = manifest.presets!.map(p => applyPreset(manifest.params!, p, {
      locale
    }));
    expect(values[0]).not.toEqual(values[1]);
    for (const p of values) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), {
        locale
      })).toEqual(p);
      const duration = Number(p.inDuration) + Number(p.hold) + Number(p.outDuration);
      // 首末两帧都计入输出，N 帧只有 N−1 个时间间隔。
      expect(duration * 60).toBeCloseTo(242, 10);
      expect(frameCount(duration, 60)).toBe(243);
    }
  }
});
it('T-TPL-C175-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});

it('T-TPL-C175-6 六组导航分开对齐，两行光晕由各自的字形生成', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = (await import(pathToFileURL(resolve('three')).href)) as SetupContext['THREE'];
  const scene = new THREE.Scene();
  const labels: InstanceType<typeof THREE.Group>[] = [];
  const ctx = {
    THREE, scene, stage: { width: 640, height: 360, fps: 60 },
    params: applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' }),
    resources: { player: async () => null },
    audio: { cue() {} }, text: { create() {
      const object = new THREE.Group();
      labels.push(object);
      return { object, width: 50, setOpacity() {} };
    } }
  } as unknown as SetupContext;
  const instance = await template.setup(ctx);
  expect(labels.filter(o => o.position.y === 163).map(o => o.position.x + 320)).toEqual([39, 94, 150, 503.5, 543, 595.5]);
  const widths: number[] = [];
  scene.traverse(o => {
    if (o.renderOrder !== 129 || !(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshBasicMaterial)) return;
    const image = o.material.map?.image as { width: number; data: Uint8Array };
    widths.push(image.width);
    const alpha = image.data.filter((_, j) => j % 4 === 3);
    expect(alpha.some(a => a > 20)).toBe(true);
    expect(alpha[0]).toBe(0);
  });
  expect(widths).toEqual([244, 340]);
  instance.dispose?.();
});

it('T-TPL-C175-5 按手动矩阵量生物，照片优先，照片丢失再取生物', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = (await import(pathToFileURL(resolve('three')).href)) as SetupContext['THREE'];
  for (const [preset, withImage] of [[0, false], [1, true], [1, false]] as const) {
    const object = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(16, 32, 8), new THREE.MeshBasicMaterial());
    body.matrixAutoUpdate = false;
    body.matrix.makeScale(1 / 16, 1 / 16, 1 / 16);
    object.add(body);
    const portrait = new THREE.DataTexture(new Uint8Array(8), 1, 2);
    const ids: string[] = [];
    const sizes: number[][] = [];
    const params = applyPreset(manifest.params!, manifest.presets![preset]!, { locale: 'en' });
    const ctx = {
      THREE, scene: new THREE.Scene(), stage: { width: 1920, height: 1080, fps: 60 },
      params: { ...params, portrait: preset ? 'fixture:portrait' : '' }, audio: { cue() {} },
      resources: {
        player: async () => null,
        texture: async () => withImage ? portrait : null,
        entity: async (id: string) => { ids.push(id); return { object, setPose() {} }; }
      },
      sprite: { create: () => ({ object: new THREE.Group(), setSize: (w: number, h: number) => sizes.push([w, h]) }) },
      text: { create: () => ({ object: new THREE.Group(), width: 20, setOpacity() {} }) }
    } as unknown as SetupContext;
    const instance = await template.setup(ctx);
    instance.update(90 / 60);
    expect(ids).toEqual(withImage || !preset ? [] : [params.guardian]);
    expect(sizes).toEqual(withImage ? [[175, 350]] : []);
    if (!withImage && preset) expect(object.scale.y).toBeCloseTo(201);
    instance.dispose?.();
    portrait.dispose();
    body.geometry.dispose();
    body.material.dispose();
  }
});

it('T-TPL-C175-7 从 F1 开缝，F46 全开，第二次打光与左侧烟分开，F234 闭合', () => {
  expect([1, 2, 7, 10, 231, 232, 234].map(f => pose(f).open)).toEqual([10, 22, 111, 211, 77, 53, 0]);
  expect(pose(45).open).toBeLessThan(645);
  expect(pose(46).open).toBeGreaterThanOrEqual(645);
  expect(pose(161).flare).toBeGreaterThan(pose(141).flare);
  expect(pose(193).flash).toBeGreaterThan(pose(24).flash);
  expect(pose(90).flash).toBe(0);
  expect(pose(216).flash).toBe(0);
});

it('T-TPL-C175-8 缺立绘可用原版重甲玩家，关掉后不取装备，整段恰好 243 帧', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = (await import(pathToFileURL(resolve('three')).href)) as SetupContext['THREE'];
  const params = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  expect(params.armored).toBe(true);
  for (const armored of [true, false]) {
    const scene = new THREE.Scene(), model = new THREE.Group(), overlay = new THREE.Group();
    const layer = new THREE.Scene(), items: string[] = [];
    const poses: unknown[] = [];
    let disposed = 0;
    const inst = await template.setup({
      THREE, scene, stage: { width: 640, height: 360, fps: 60 }, params: { ...params, armored },
      audio: { cue() {} }, text: { create: () => ({ object: new THREE.Group(), width: 20, setOpacity() {} }) },
      resources: {
        player: async (skin: unknown, options: unknown) => {
          expect(armored).toBe(true);
          expect(skin).toBeNull();
          expect(options).toMatchObject({ armor: { head: 'netherite' }, items: { offHand: 'minecraft:shield' } });
          return { object: model, setPose(p: unknown) { poses.push(p); } };
        },
        item: async (id: string) => {
          items.push(id);
          return { single(opts: unknown) { expect(opts).toMatchObject({ view: 'model' }); return new THREE.Group(); } };
        },
      },
      compositions: { create: () => ({ scene: layer, object: overlay, setEffects() {}, dispose() { disposed++; } }) },
    } as unknown as SetupContext);
    expect(frameCount(inst.duration, 60)).toBe(243);
    expect(items).toEqual(armored ? ['minecraft:netherite_sword'] : []);
    if (armored) {
      expect(model.parent?.parent).toBe(layer);
      for (const edge of [0, inst.duration]) {
        for (const t of subframeTimes(edge, 8, 360, 60, inst.duration)) {
          inst.update(t);
          expect(overlay.parent!.visible).toBe(false);
        }
      }
      inst.update(90 / 60);
      expect(overlay.parent!.visible).toBe(true);
      const hold = poses.at(-1);
      inst.update(196 / 60);
      inst.update(90 / 60);
      expect(poses.at(-1)).toEqual(hold);
    }
    inst.dispose?.();
    expect(disposed).toBe(Number(armored));
  }
});

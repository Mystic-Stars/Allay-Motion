import { frameCount } from '../../packages/engine/src/frames';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/festival-agenda/src/index';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { CUES, SEG, pose, cellCenter, hiddenHeights, lidAt } from '../../packages/templates/festival-agenda/src/layout';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/festival-agenda/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C300-1 首帧留空，卷页二次翻折', () => {
  expect(pose(0).faces.every(([a, b]) => a === b)).toBe(true);
  expect(pose(16).faces[0].slice(0, 2)).toEqual([75, 78]);
  expect(pose(22).faces.map(([a, b]) => [a, b])).toEqual([[73, 79], [79, 84], [84, 111], [111, 172], [172, 251], [251, 294]]);
  expect([26, 34, 37, 39, 41].map(f => pose(f).faces[0][1])).toEqual([80, 97, 109, 122, 138]);
  expect([32, 33, 34, 37, 39, 40, 41, 42, 53].map(f => pose(f).faces[1][1])).toEqual([136, 146, 157, 210, 257, 284, 302, 305, 271]);
  expect([32, 33, 34].map(f => pose(f).faces[2][1])).toEqual([256, 283, 302]);
  for (let f = 0; f <= 55; f += .25) {
    const { faces } = pose(f);
    expect(faces.every(([a, b], i) => a <= b && (!i || a === faces[i - 1]![1]))).toBe(true);
    expect(hiddenHeights(f)).toHaveLength(faces.length);
  }
  expect(hiddenHeights(39)[2]).toBeGreaterThan(120);
  expect(pose(30).heading).toBe(0);
  expect(pose(45).heading).toBe(1);
});
it('T-TPL-C300-2 十格错拍展开，末段等比缩小', () => {
  for (const [i, first] of [45, 48, 53, 57, 60, 65, 71, 75, 82, 86].entries()) {
    expect(pose(first - 1, i).icon).toBe(0);
    expect(pose(first, i).icon).toBeGreaterThan(0);
    expect(pose(first + 3, i).icon).toBeGreaterThan(1);
    expect(pose(first + 6, i).icon).toBe(1);
  }
  expect(pose(50, 1).icon).toBeCloseTo(.94);
  expect(pose(70, 0).icon).toBe(1);
  expect(pose(70, 9).icon).toBe(0);
  expect(Math.round(466 * pose(160).size)).toBe(168);
  expect(Math.round(466 * pose(161).size)).toBe(112);
  expect(pose(162).size).toBe(0);
});
it('T-TPL-C300-3 双语预设可往返，默认总帧数和参考片一致', () => {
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
      expect(duration * 60).toBeCloseTo(165, 9);
      expect(frameCount(duration, 60)).toBe(166);
    }
  }
});
it('T-TPL-C300-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});

it('T-TPL-C300-5 纸面保留方块深度，十个格子和四个镜像在跳帧后仍对齐', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = (await import(pathToFileURL(resolve('three')).href)) as SetupContext['THREE'];
  const scene = new THREE.Scene();
  const icons: InstanceType<typeof THREE.Group>[] = [];
  const ctx = {
    THREE, scene, stage: { width: 1920, height: 1080, fps: 60 },
    params: { ...applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' }), picturesAsItems: true, item1: 'minecraft:stone', item5: 'minecraft:andesite' },
    audio: { cue() {} }, text: { create: () => ({ object: new THREE.Group(), width: 80, setOpacity() {} }) },
    resources: { entity: async () => null, item: async () => ({ kind: 'block', single() {
      const icon = new THREE.Group();
      icons.push(icon);
      return icon;
    } }) }
  } as unknown as SetupContext;
  const instance = await template.setup(ctx);
  const sheet = scene.children.find(o => o instanceof THREE.Mesh && o.material instanceof THREE.ShaderMaterial);
  expect(sheet).toMatchObject({ material: { depthTest: true } });
  expect(sheet!.position.z).toBeLessThan(0);
  const sample = (frame: number) => {
    instance.update(frame / 60);
    return icons.map(icon => {
      const holder = icon.parent!;
      return [holder.position.x, holder.position.y, holder.scale.x, holder.scale.y];
    });
  };
  expect(frameCount(instance.duration, 60)).toBe(166);
  for (const f of [161, 161.49, 161.51, 162, 163, 164, 165, 0]) {
    sample(f);
    expect(sheet!.visible).toBe(f > 0 && f < 161.5);
  }
  const open = sample(100);
  expect(open).toHaveLength(14);
  expect(open.filter(([, , sx]) => sx === -1)).toHaveLength(4);
  expect(new Set(open.map(([x, y]) => `${x},${y}`)).size).toBe(10);
  for (const y of [0, -64]) {
    const row = open.filter(([, cy]) => Math.abs(cy! - y) < .001);
    expect(row).toHaveLength(7);
    expect(row.map(([x]) => Math.round(x! * 10)).sort((a, b) => a - b)).toEqual([-1288, -644, -644, 0, 644, 644, 1288]);
  }
  expect(sample(30).every(([, , , sy]) => sy === 0)).toBe(true);
  sample(160);
  const root = icons[0]!.parent!.parent!;
  expect(root.scale.x).toBeCloseTo(3 * .36);
  expect(root.scale.y).toBeCloseTo(root.scale.x);
  expect(sample(100)).toEqual(open);
  instance.dispose?.();
});

it('T-TPL-C300-6 标准预设四格插画可留空，横图居中裁切，箱盖在第 124 帧闭合', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = (await import(pathToFileURL(resolve('three')).href)) as SetupContext['THREE'];
  const params = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  expect(params.picturesAsItems).toBe(false);
  for (const i of [3, 6, 8, 10]) expect(params[`image${i}`]).toBe('');
  const image = new THREE.DataTexture(new Uint8Array(32).fill(255), 4, 2);
  const scene = new THREE.Scene();
  const items: string[] = [], lids: number[] = [], pictures: string[] = [];
  const blocks: InstanceType<typeof THREE.Group>[] = [];
  const ctx = {
    THREE, scene, stage: { width: 640, height: 360, fps: 60 },
    params: { ...params, image3: 'fixture:wide', image8: 'fixture:missing' },
    audio: { cue() {} }, text: { create: () => ({ object: new THREE.Group(), width: 12, setOpacity() {} }) },
    resources: {
      texture: async (id: string) => { pictures.push(id); return id === 'fixture:wide' ? image : null; },
      item: async (id: string) => { items.push(id); return { single: () => new THREE.Group() }; },
      block: async (id: string, options: unknown) => {
        expect(id).toBe('minecraft:obsidian');
        expect(options).toEqual({ optional: true, shading: true });
        return { single() {
          const block = new THREE.Group();
          blocks.push(block);
          return block;
        } };
      },
      entity: async (id: string) => {
        expect(id).toBe('minecraft:chest');
        return { object: new THREE.Group(), setPose(p: { controls: { lid: number } }) { lids.push(p.controls.lid); } };
      }
    }
  } as unknown as SetupContext;
  const instance = await template.setup(ctx);
  expect(pictures).toEqual(['fixture:wide', 'fixture:missing']);
  expect(new Set(items)).toEqual(new Set(['minecraft:wooden_sword']));
  expect(blocks).toHaveLength(14);
  expect(new Set(blocks.map(b => b.position.toArray().join(','))).size).toBe(14);
  expect(blocks.every(b => Math.abs(b.position.x) === 1.5 || Math.abs(b.position.y) === 2)).toBe(true);
  expect(blocks[0]!.parent!.rotation.y).toBeCloseTo(-.69);
  for (const f of [95, 124, 46, 120, 95]) instance.update(f / 60);
  expect(lids).toHaveLength(5);
  const angle = (control: number) => 1 - (1 - control) ** 3;
  for (const [i, expected] of [1, 0, .14, .81, 1].entries()) expect(angle(lids[i]!)).toBeCloseTo(expected);
  expect(angle(lidAt(50))).toBeCloseTo(.58);
  expect(angle(lidAt(123))).toBeCloseTo(.43);
  const widths: number[] = [];
  scene.traverse(o => {
    if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshBasicMaterial) || o.material.map !== image) return;
    const uv = o.geometry.getAttribute('uv')!;
    expect([uv.getX(0), uv.getX(2)]).toEqual([.25, .75]);
    const pos = o.geometry.getAttribute('position')!;
    widths.push(pos.getX(2) - pos.getX(0));
  });
  expect(widths).toEqual([43]);
  instance.dispose?.();
  image.dispose();
});

it('T-TPL-C300-7 回弹期间十格的屏幕坐标可反投影到原来的两排格心', () => {
  for (const f of [45, 50, 53, 59.5, 70, 85, 120]) {
    const face = pose(f).faces[1];
    const [top, bottom, near, far] = face;
    for (let i = 0; i < 10; i++) {
      const { x, y } = cellCenter(face, i);
      const t = (y - top) / (bottom - top);
      const w = near + (far - near) * t;
      expect(t * far / w * 161).toBeCloseTo(i < 5 ? 40 : 104);
      expect(x * 188 / w).toBeCloseTo((i % 5 - 2) * 64.4);
    }
  }
  expect(cellCenter(pose(50).faces[1], 2).y).toBeCloseTo(172, 0);
  expect(cellCenter(pose(50).faces[1], 7).y).toBeCloseTo(226, 0);
});

it('T-TPL-C300-8 缩短一帧空场后，出场段与 f156 提示音仍对应同号帧', () => {
  const p = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  for (let f = 0; f <= 165; f++) expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 9);
  for (const f of CUES) expect(timeAtRef(f, win, SEG) * 60).toBeCloseTo(f, 9);
  expect(pose(16).faces[0][3] * 466).toBeCloseTo(456.68);
});

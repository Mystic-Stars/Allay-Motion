import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/choice-dossier/src/index';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, aperture, displayStyle, dossierPose, headingPose, position, reveal, selection, stoneHeight } from '../../packages/templates/choice-dossier/src/layout';
import { gridRadii } from '../../packages/templates/choice-dossier/src/opening';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/choice-dossier/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C201-10 四张选卡与详情模型有偏航，投影在卡下部，只有能力图标走 GUI', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
  const params = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const calls: { id: string; view: string; mesh: InstanceType<typeof THREE.Mesh> }[] = [];
  const instance = await template.setup({
    THREE, scene: new THREE.Scene(), params, stage: { width: 640, height: 360, aspect: 16 / 9, fps: 60 },
    resources: { item: async (id: string) => ({ single({ view }: { view: string }) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ map: new THREE.Texture() }));
      mesh.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(12).fill(1), 3));
      calls.push({ id, view, mesh });
      return mesh;
    } }) },
    text: { create: () => ({ object: new THREE.Group(), width: 8, setOpacity: () => {} }),
      rasterize: () => ({ width: 4, height: 8, data: new Uint8Array(32) }) }, audio: { cue: () => {} },
  } as unknown as SetupContext);
  try {
    expect(calls.map(c => c.view)).toEqual([...Array(5).fill('model'), 'gui', 'gui']);
    expect(calls.slice(5).map(c => c.id)).toEqual([params.icon1, params.icon2]);
    expect(calls[4]!.id).toBe(params.slot2);
    for (const [i, palette] of [4, 1, 2, 3, 1].entries()) {
      const material = calls[i]!.mesh.material;
      expect(material).toBeInstanceOf(THREE.ShaderMaterial);
      if (!(material instanceof THREE.ShaderMaterial)) throw new Error('缺少默认展品材质');
      expect(material.uniforms.palette!.value).toBe(palette);
      expect(material.uniforms.itemMap!.value).toBeInstanceOf(THREE.Texture);
    }
    for (const { mesh } of calls.slice(5)) expect(mesh.material).toBeInstanceOf(THREE.MeshBasicMaterial);
    for (const f of [66, 262, 263, 308, 396, 66]) {
      instance.update(f / 60);
      for (const { mesh } of calls.slice(0, 5)) {
        const mount = mesh.parent!;
        expect(Math.abs(mount.rotation.x)).toBeGreaterThan(.1);
        expect(Math.abs(mount.rotation.y)).toBeGreaterThan(.2);
        if (mesh === calls[4]!.mesh) {
          expect(mount.parent!.visible).toBe(f >= 263);
          continue;
        }
        const pivot = mount.parent!;
        const shadows = pivot.parent!.children.filter(o => o instanceof THREE.Mesh && o.position.y < -50);
        expect(shadows).toHaveLength(1);
        expect(shadows[0]!.visible).toBe(pivot.visible);
      }
    }
  } finally { instance.dispose?.(); }
});

it('T-TPL-C201-1 三次换卡完成后，选定项位于中心', () => {
  for (const i of [1, 2, 3]) expect(selection(i)).toEqual({ item: `slot${i}`, title: `name${i}`, detail: `detail${i}` });
  for (const selected of [1, 2, 3]) expect(position(264, selected - 1, selected).x).toBe(0);
  expect(reveal(286).half).toBe(18);
  expect(reveal(372).icon).toBe(0);
  expect([516, 521, 524].map(f => 140 + aperture(f))).toEqual([315, 542, 648]);
  expect([505, 507, 508, 511, 514].map(aperture)).toEqual([0, 5, 11, 42, 105]);
  for (const hold of [0.1, 439 / 60, 20]) {
    const win = overlayWindows(60, 66 / 60, hold, 33 / 60);
    expect(aperture(refFrameAt(win.out.start + 2 / 60, win, SEG))).toBeCloseTo(5);
  }
});

it('T-TPL-C201-2 邻卡留在内框，停靠不受跳帧影响', () => {
  for (const i of [0, 2]) expect(Math.abs(position(264, i, 2).x) + 70).toBeLessThan(215);
  expect(position(264, 1, 2).scale).toBe(1);
});

it('T-TPL-C201-5 四卡独立入场，首屏中卡与最终中卡使用独立的物品槽', () => {
  const standard = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  expect(standard).toMatchObject({ slot2: 'minecraft:mace', slot3: 'minecraft:mace', slot4: 'minecraft:iron_sword' });
  // f22 的 y158 属于红色后卡，前方蓝卡在 y293 刚露出，两张在 f44 仍能同时看到。
  for (const [frame, i, y] of [[22, 1, 203], [22, 0, 158], [22, 2, 293], [22, 3, 178], [44, 0, 120], [44, 2, 137]] as const) {
    const p = position(frame, i, 2);
    expect(Math.abs(180 + p.y - 101 * p.scale - y)).toBeLessThanOrEqual(1);
  }
  expect(position(66, 2, 2).x).toBe(-5);
  expect(position(264, 1, 2).x).toBe(0);
  expect(228 - reveal(308).half).toBe(135);
});

it('T-TPL-C201-6 菱格先开两侧，换位时四张卡保持各自尺寸和前后关系', () => {
  const radii = gridRadii(12);
  expect([radii[0], radii[6], radii[8], radii[12]]).toEqual([11, 17, 23, 38]);
  expect([...gridRadii(30, radii)].every(r => r > 45.3)).toBe(true);
  expect([...gridRadii(1, radii)].every(r => r === 0)).toBe(true);
  for (const [frame, index, center] of [[86, 2, 298], [96, 3, 391], [156, 0, 385], [218, 1, 358]] as const) {
    const front = position(frame, index, 2);
    expect(320 + front.x).toBeCloseTo(center, 0);
    for (const i of [0, 1, 2, 3]) {
      const p = position(frame, i, 2);
      expect(p.scale).toBeGreaterThan(0.75);
      if (i !== index) expect(p.z).toBeLessThan(front.z);
    }
  }
});

it('T-TPL-C201-7 详情标题逐字入场后静止，分隔线下方双框同步展开', () => {
  expect(headingPose(286, 0, 17, true).scale).toBe(1);
  expect(headingPose(286, 16, 17, true).scale).toBe(0);
  expect(headingPose(308, 16, 17, true).dy).toBeLessThan(0);
  for (const i of [0, 7, 16]) {
    expect(headingPose(330, i, 17, true)).toEqual({ dy: 0, angle: 0, scale: 1 });
    expect(headingPose(396, i, 17, true)).toEqual(headingPose(330, i, 17, true));
  }
  for (const [frame, y] of [[288, 200], [296, 155], [300, 144], [304, 138], [308, 135], [312, 134]] as const) {
    expect(228 - reveal(frame).half).toBe(y);
  }
});

it('T-TPL-C201-8 砖带在 f283 消失，三个词分别上移', () => {
  for (const [f, height] of [[260, 53], [267, 36], [274, 21.5], [280, 7], [282, 2], [283, 0]] as const) {
    expect(stoneHeight(f)).toBeCloseTo(height);
  }
  for (let f = 261; f <= 283; f++) expect(stoneHeight(f)).toBeLessThan(stoneHeight(f - 1));
  const words = (f: number) => [0, 7, 12].map(i => headingPose(f, i, 16, false).dy);
  expect(words(22)).toEqual([0, -7, -30]);
  expect(words(66)).toEqual([0, 0, 0]);
  expect(words(267)[2]).toBe(-12);
  expect(words(277)).toEqual([0, -7, -34]);
  expect(words(305).every(y => y < -40)).toBe(true);
  for (let f = 1; f <= 30; f++) {
    const r = gridRadii(f);
    for (let i = 1; i < r.length; i++) expect(r[i]).toBeGreaterThanOrEqual(r[i - 1]!);
  }
});

it('T-TPL-C201-3 中英文预设与原片分段时长', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, alternate] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(standard).toMatchObject({ ...refDurations(SEG), motionBlur: true });
    expect(alternate).toMatchObject({'selected': 3});
    expect(sanitizeParams(manifest.params!, alternate!, { locale })).toEqual(alternate);
  }
});

it('T-TPL-C201-4 调时后分界和声音事件仍能逆向定位', () => {
  const win = overlayWindows(30, 0.37, 4.2, 0.9);
  for (const f of [SEG.inStart, SEG.inEnd, SEG.outStart, SEG.outEnd, 16, 95, 96, 97, 155, 156, 157, 217, 218, 219, 277, 524]) {
    expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  }
});

it('T-TPL-C201-11 红锤和冰锤各自取色，展开后主展品回到左框，调色可关闭', () => {
  const red = displayStyle('minecraft:mace', 1);
  const ice = displayStyle('minecraft:mace', 2);
  expect(red.palette).not.toBe(ice.palette);
  expect(ice.width).toBeGreaterThan(red.width);
  expect(displayStyle('minecraft:diamond', 1)).toEqual({ palette: 0, width: 1, size: 110 });
  const p = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  expect(p.tintStrength).toBe(0.94);
  expect(sanitizeParams(manifest.params!, { ...p, tintStrength: 0 }).tintStrength).toBe(0);
  expect(dossierPose(263).size).toBe(.625);
  expect(dossierPose(308).x).toBe(-168);
  expect(dossierPose(396)).toMatchObject({ x: -192, y: 3, size: 1, tilt: 6.87 });
  expect(dossierPose(396).width).toBeCloseTo(1.41);
  expect(dossierPose(505)).toEqual(dossierPose(396));
});

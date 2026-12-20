import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { defaultParams, TemplateManifestSchema, type SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/hover-spark-token/src/index';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/hover-spark-token/manifest.json', import.meta.url), 'utf8')));
const defaults = defaultParams(manifest.params!, { locale: 'en' });

it('T-REV-C181 按当前厚度重新测量模型侧壁，粗细两端都保持同一包围盒、镂空遮罩与光带时序', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = await import(pathToFileURL(resolve('three')).href) as SetupContext['THREE'];
  expect(defaults).toMatchObject({ item: 'minecraft:bow', thickness: .25, shadow: .26 });
  for (const thickness of [.25, .75, 8]) {
    // 仅用两块相离的测试几何模拟带孔侧壁，不读取或复刻物品贴图。
    const model = new THREE.Group();
    const shape = new THREE.BoxGeometry(.12, .78, 1 / 16);
    const material = new THREE.MeshBasicMaterial();
    for (const x of [-.28, .18]) {
      const part = new THREE.Mesh(shape, material);
      part.position.x = x;
      model.add(part);
    }
    const scenes: InstanceType<typeof THREE.Scene>[] = [];
    const effects: unknown[] = [];
    const instance = await template.setup({
      THREE, stage: { width: 640, height: 360, fps: 60 }, scene: new THREE.Scene(),
      params: { ...defaults, thickness }, audio: { cue() {} },
      resources: { item: async () => ({ kind: 'item', single: () => model }) },
      compositions: { create() {
        const scene = new THREE.Scene();
        scenes.push(scene);
        return { scene, object: new THREE.Group(), setEffects(e: unknown) { effects.push(e); },
          setMatte() {}, dispose() {} };
      } },
    } as unknown as SetupContext);
    expect(model.parent!.scale.z).toBe(thickness);
    expect(effects[0]).toMatchObject({ shadow: .26, shadowX: 4.25, blur: .54 });
    for (const s of scenes.slice(0, 2)) {
      const box = new THREE.Box3().setFromObject(s, true);
      const size = box.getSize(new THREE.Vector3());
      expect(size.x).toBeCloseTo(196.5, 4);
      expect(size.y).toBeCloseTo(234.5, 4);
      expect(box.getCenter(new THREE.Vector3()).x).toBeCloseTo(-2.5, 4);
    }
    const sweep = scenes[2]!.children[1]!;
    instance.update(191 / 60);
    const width = sweep.scale.y;
    instance.update(178 / 60);
    expect(sweep.scale.y).toBeGreaterThan(width);
    instance.update(191 / 60);
    expect(sweep.scale.y).toBe(width);
    instance.update(200 / 60);
    expect(sweep.visible).toBe(false);
    instance.dispose?.();
    shape.dispose();
    material.dispose();
  }
});

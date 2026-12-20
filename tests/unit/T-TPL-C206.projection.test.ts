import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import type { CompositionEffects, SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/locator-tab/src/index';

it('T-REV-C206-1 宽臂默认层校正外套留白，用户皮肤和替换物品不套用默认调色', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
  for (const standard of [true, false]) {
    const layers: { scene: InstanceType<typeof THREE.Scene>; effects: CompositionEffects }[] = [];
    const player = new THREE.Group();
    const cube = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    player.add(cube);
    const instance = await template.setup({
      THREE, scene: new THREE.Scene(), stage: { width: 1920, height: 1080, fps: 60 },
      params: {
        skin: standard ? { source: 'default', model: 'wide' } : { source: 'user', model: 'wide', id: 'local' },
        item: standard ? 'minecraft:ender_dragon_spawn_egg' : 'minecraft:diamond',
      },
      resources: { player: async () => ({ object: player }), item: async () => ({ single: () => new THREE.Group() }) },
      compositions: { create() {
        const layer = { scene: new THREE.Scene(), effects: {} as CompositionEffects };
        layers.push(layer);
        return { scene: layer.scene, object: new THREE.Group(), setOpacity() {}, dispose() {},
          setEffects(effects: CompositionEffects) { layer.effects = effects; } };
      } },
    } as unknown as SetupContext);
    try {
      instance.update(40 / 60);
      const box = new THREE.Box3().setFromObject(player.parent!.parent!);
      const extent = box.getSize(new THREE.Vector3());
      expect(extent.x).toBeCloseTo(standard ? 534 : 510);
      expect(extent.y).toBeCloseTo(standard ? 579 : 555);
      expect(box.getCenter(new THREE.Vector3()).y).toBeCloseTo(standard ? 6 : 0);
      expect(layers.flatMap(l => l.effects.tintColor ?? [])).toEqual(standard ? [0x69647c, 0xff12ff] : []);
    } finally { instance.dispose?.(); cube.geometry.dispose(); cube.material.dispose(); }
  }
});

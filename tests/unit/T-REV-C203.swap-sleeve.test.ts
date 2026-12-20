import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import { makePortal } from '../../packages/templates/swap-sleeve/src/portal';
import { unitSize } from '../../packages/templates/swap-sleeve/src/layout';

it('T-REV-C203-1 两个状态共用投影和侧壁补光，只有开启后才生成并释放星幕', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
  const unit = unitSize(640, 360);
  for (const active of [false, true]) {
    const geom = new THREE.BufferGeometry();
    const colors = new THREE.Float32BufferAttribute([1, 1, 1, .604, .604, .604, .319, .319, .319], 3);
    geom.setAttribute('color', colors);
    const object = new THREE.Mesh(geom, new THREE.MeshBasicMaterial());
    let released = 0;
    const ctx = { THREE, resources: { buildStructure: async () => ({
      mesh: () => ({ object, dispose() { geom.dispose(); object.material.dispose(); released++; } }),
    }) } } as unknown as SetupContext;
    const portal = await makePortal(ctx, active);
    try {
      const { root } = portal;
      expect(root.children).toHaveLength(active ? 2 : 1);
      expect(root.position.x * unit).toBeCloseTo(.05, 2);
      expect(root.position.y * unit).toBeCloseTo(-.085, 2);
      const axis = new THREE.Vector3(1, 0, -1).applyQuaternion(root.quaternion);
      expect(-Math.atan2(axis.y, axis.x) * 180 / Math.PI).toBeCloseTo(.104, 4);
      expect(colors.getX(0)).toBeLessThan(colors.getY(0));
      expect(colors.getY(1)).toBeGreaterThan(.604);
      expect(colors.getZ(2)).toBeCloseTo(.348, 3);
      if (active) {
        const sky = root.children[1];
        if (!(sky instanceof THREE.Mesh)) throw new Error('缺少星幕');
        expect(sky.position.y - object.position.y).toBeCloseTo(.75);
        sky.geometry.addEventListener('dispose', () => released++);
        sky.material.addEventListener('dispose', () => released++);
      }
    } finally { portal.dispose(); }
    expect(released).toBe(active ? 3 : 1);
  }
});

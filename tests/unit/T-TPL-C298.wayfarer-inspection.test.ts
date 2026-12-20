import { expect, it } from 'vitest';
import template from '../../packages/templates/wayfarer-inspection/src/index';
import type { TemplateModule } from '../../packages/template-sdk/src/index';
import { inspection } from '../../packages/templates/wayfarer-inspection/src/layout';
import { mountPortrait, portraitTests } from './helpers/portrait-stage';

const scene: TemplateModule = {
  setup: ctx => template.setup({ ...ctx, post: () => ({ enabled: true }) }),
};

portraitTests('C298', 'wayfarer-inspection', scene, 380, s => {
  expect(s.blocks).toEqual(['minecraft:smithing_table']);
  expect(s.items[0]).toMatchObject({ id: 'minecraft:iron_sword', view: 'model' });
  expect(s.items[0]!.object.parent!.rotation.z).toBeCloseTo(-.73);
  expect(s.items[0]!.object.matrixWorld.elements[5]).toBeLessThan(150);
}, [13, 39, 260, 366]);

it('T-TPL-C298-5 亮月先显、暗部先退，末六帧及其曝光子帧无残留', async () => {
  const effect = { enabled: false };
  const sample: TemplateModule = { setup: ctx => template.setup({ ...ctx, post: () => effect }) };
  const s = await mountPortrait(sample, 'wayfarer-inspection');
  try {
    for (const [frame, visible] of [[0,false],[.49,false],[1,true],[374,true],[374.51,false],
      [375,false],[379,false],[380,false],[3,true]] as const) {
      s.at(frame);
      expect(s.root.visible).toBe(visible);
      expect(effect.enabled).toBe(visible);
    }
    expect(inspection(3).dark).toBe(0);
    expect(inspection(3).bright).toBeCloseTo(.945);
    expect(inspection(190)).toMatchObject({ bright: 1, mid: 1, dark: 1 });
    expect(inspection(370)).toMatchObject({ bright: 1, dark: 0 });
    for (const [f, width, y, edge] of [[13,497,230,291],[190,336,209,247],
      [220,337,206,246],[370,444,220,262],[13,497,230,291]] as const) {
      s.at(f);
      expect(Number(s.mat.uniforms.zoom!.value) * 336).toBeCloseTo(width);
      expect(s.items[0]!.object.parent!.position.y).toBeCloseTo(180 - y);
      expect(inspection(f).deckY).toBe(edge);
    }
  } finally { s.instance.dispose?.(); }
});

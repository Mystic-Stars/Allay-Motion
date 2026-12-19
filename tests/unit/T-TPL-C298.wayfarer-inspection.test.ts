import { expect } from 'vitest';
import template from '../../packages/templates/wayfarer-inspection/src/index';
import { portraitTests } from './helpers/portrait-stage';

portraitTests('C298', 'wayfarer-inspection', template, 380, s => {
  expect(s.blocks).toEqual(['minecraft:smithing_table']);
  expect(s.items[0]).toMatchObject({ id: 'minecraft:iron_sword', view: 'model' });
  expect(s.items[0]!.object.parent!.rotation.z).toBeCloseTo(-.73);
  expect(s.items[0]!.object.matrixWorld.elements[5]).toBeLessThan(150);
}, [13, 39, 260, 366]);

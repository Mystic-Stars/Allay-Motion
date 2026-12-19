import { expect } from 'vitest';
import template from '../../packages/templates/affinity-portrait/src/index';
import { portraitTests } from './helpers/portrait-stage';

portraitTests('C164', 'affinity-portrait', template, 256, s => {
  expect(s.items[0]).toMatchObject({ id: 'minecraft:diamond_sword', view: 'model' });
  s.at(48); expect(s.items[0]!.object.parent!.scale.x).toBe(0);
  s.at(90); expect(s.items[0]!.object.parent!.scale.x).toBe(1);
  expect(s.labels.at(-1)!.alpha).toBe(1);
}, [24, 35, 47, 52, 61, 73, 97, 220]);

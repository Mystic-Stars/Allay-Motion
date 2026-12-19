import { expect } from 'vitest';
import template from '../../packages/templates/rollcall-portrait/src/index';
import { portraitTests } from './helpers/portrait-stage';

portraitTests('C289', 'rollcall-portrait', template, 195, s => {
  s.at(23); expect(s.labels[0]!.alpha).toBeGreaterThan(s.labels[4]!.alpha);
  s.at(48); expect(s.labels.every(l => l.alpha === 1)).toBe(true);
  expect(s.players[0]!.object.parent!.position.x).toBeLessThan(-100);
}, [14, 17, 20, 23, 26, 34, 189]);

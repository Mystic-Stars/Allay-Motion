import { expect } from 'vitest';
import template from '../../packages/templates/speaker-take/src/index';
import { portraitTests } from './helpers/portrait-stage';

portraitTests('C304', 'speaker-take', template, 209, s => {
  s.at(120); expect(s.players[0]!.pose.parts!.rightArm!.z).toBeGreaterThan(60);
  s.at(151); expect(s.players[0]!.pose.parts!.rightArm!.z).toBeLessThan(10);
}, [22, 92, 112, 114, 124, 144, 191]);

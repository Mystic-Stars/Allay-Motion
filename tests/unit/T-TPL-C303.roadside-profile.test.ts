import { expect } from 'vitest';
import template from '../../packages/templates/roadside-profile/src/index';
import { portraitTests } from './helpers/portrait-stage';

portraitTests('C303', 'roadside-profile', template, 447, s => {
  s.at(140); expect(s.labels[0]!.object.parent!.visible).toBe(true);
  s.at(264); expect(s.labels[0]!.object.parent!.visible).toBe(false);
  expect(s.labels.slice(-20).filter(l => l.object.parent!.visible).map(l => l.text)).toEqual(['3', '4']);
  for (const [frame, radius] of [[430, 325.2], [440, 232], [444, 155.5], [446, 96.5]] as const) {
    s.at(frame);
    expect(s.root.visible).toBe(true);
    expect(s.mat.uniforms.open!.value * Math.hypot(321.5, 184.5)).toBeCloseTo(radius, 6);
  }
  s.at(447);
  expect(s.root.visible).toBe(false);
}, [28, 155, 193, 264, 410, 440, 446]);

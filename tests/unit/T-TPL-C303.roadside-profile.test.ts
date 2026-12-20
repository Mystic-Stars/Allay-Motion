import { expect, it } from 'vitest';
import template from '../../packages/templates/roadside-profile/src/index';
import { pageAt } from '../../packages/templates/roadside-profile/src/motion';
import { portraitTests } from './helpers/portrait-stage';

portraitTests('C303', 'roadside-profile', template, 447, s => {
  expect(s.effects).toHaveLength(1);
  const effect = s.effects[0]!;
  expect(s.mat.uniforms.size!.value).toMatchObject({ x: 640, y: 360 });
  expect(effect.uniforms!.extent).toBe(s.mat.uniforms.size);
  expect(effect.uniforms!.open).toBe(s.mat.uniforms.open);
  s.at(140); expect(s.labels[0]!.object.parent!.visible).toBe(true);
  s.at(174); expect(s.labels[0]!.object.parent!.visible).toBe(true);
  const goldPose = s.players[0]!.pose;
  s.at(175);
  expect(s.labels[0]!.object.parent!.visible).toBe(false);
  expect(s.players[0]!.pose.bodyYaw).toBeLessThan(0);
  expect(s.players[0]!.pose.bodyYaw).not.toBe(goldPose.bodyYaw);
  s.at(264); expect(s.labels[0]!.object.parent!.visible).toBe(false);
  expect(s.labels.slice(-20).filter(l => l.object.parent!.visible).map(l => l.text)).toEqual(['3', '4']);
  s.at(292);
  expect(s.mat.uniforms.open!.value * Math.hypot(321.5, 184.5)).toBeGreaterThan(300);
  s.at(417);
  expect(s.root.visible).toBe(true);
  expect(effect.enabled).toBe(true);
  expect(s.mat.uniforms.open!.value * Math.hypot(321.5, 184.5)).toBeCloseTo(368.6, 1);
  for (const [frame, radius] of [[430, 325.2], [440, 232], [444, 155.5], [446, 96.5]] as const) {
    s.at(frame);
    expect(s.root.visible).toBe(true);
    expect(s.mat.uniforms.open!.value * Math.hypot(321.5, 184.5)).toBeCloseTo(radius, 6);
  }
  s.at(447);
  expect(s.root.visible).toBe(false);
  expect(effect.enabled).toBe(false);
}, [28, 155, 175, 193, 210, 264, 292, 410, 440, 446]);

it('T-TPL-C303-6 右栏、滚动条和等级牌的三个运动中心独立', () => {
  for (const [f, top, rail, level] of [[190, 345, 204, 0], [209, 174, 139, .15], [224, 93, 110, .73], [238, 65, 99, 1], [270, 52, 95, 1]] as const) {
    const p = pageAt(f);
    expect(p.drop + 52).toBeCloseTo(top, 6);
    expect(p.rail + 95).toBeCloseTo(rail, 6);
    expect(p.level).toBeCloseTo(level, 6);
  }
  expect(pageAt(203).title).toBeGreaterThan(1);
  expect(pageAt(222).title).toBe(1);
});

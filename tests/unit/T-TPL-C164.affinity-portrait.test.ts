import { expect, it } from 'vitest';
import { panelsAt, playerAt, radiusAt, titleSize } from '../../packages/templates/affinity-portrait/src/layout';
import template from '../../packages/templates/affinity-portrait/src/index';
import { mountPortrait, portraitTests } from './helpers/portrait-stage';

portraitTests('C164', 'affinity-portrait', template, 256, s => {
  expect(s.items[0]).toMatchObject({ id: 'minecraft:diamond_sword', view: 'model' });
  s.at(48); expect(s.items[0]!.object.parent!.scale.x).toBe(0);
  s.at(90); expect(s.items[0]!.object.parent!.scale.x).toBe(1);
  expect(s.labels.at(-1)!.alpha).toBe(1);
}, [24, 35, 47, 52, 61, 73, 97, 220]);

it('T-TPL-C164-5 257 帧的揭幕、收窗和空尾按参考片解码序号', async () => {
  const stage = await mountPortrait(template, 'affinity-portrait');
  try {
    expect(stage.mat.uniforms.density!.value).toBe(.99);
    for (let f = 0; f <= 256; f++) {
      stage.at(f);
      expect(stage.root.visible).toBe(f >= 12 && f <= 236);
      expect(stage.mat.uniforms.open!.value).toBeCloseTo(Math.min(1, radiusAt(f) / Math.hypot(320, 180)), 8);
    }
    for (const [f, r] of [[12, 12], [19, 113], [26, 267.4], [35, 361.5], [235, 146.6], [236, 95.6], [237, 0]] as const) {
      expect(radiusAt(f)).toBeCloseTo(r);
    }
    stage.at(59);
    expect(stage.items[0]!.object.parent!.visible).toBe(false);
    stage.at(60);
    expect(stage.items[0]!.object.parent!.visible).toBe(true);
    expect(stage.labels.at(-1)!.alpha).toBe(0);
    stage.at(89);
    expect(stage.labels.at(-1)!.alpha).toBe(1);
  } finally {
    stage.instance.dispose?.();
  }
});

it('T-TPL-C164-6 先展开标题和双牌，剑和角色分别推近', () => {
  expect(titleSize(26, 0)).toBeGreaterThan(.95);
  expect(titleSize(26, 1)).toBe(0);
  expect(panelsAt(35).roll).toBe(0);
  expect(panelsAt(44).roll).toBe(49);
  expect(panelsAt(47).panel).toBe(0);
  expect(panelsAt(48).panel).toBe(8);
  expect(panelsAt(64).sword).toBe(51);
  expect(panelsAt(80).sword).toBe(156);
  expect(panelsAt(120).sword).toBe(208);
  expect(playerAt(19).scale).toBeLessThan(playerAt(79).scale);
  expect(playerAt(225).turn).toBeGreaterThan(playerAt(79).turn);
  expect(playerAt(225).floor).toBe(328);
});

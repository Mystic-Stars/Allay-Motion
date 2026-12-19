import { expect, it } from 'vitest';
import type { TemplateModule } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/procession-roster/src/index';
import { mountPortrait, portraitTests } from './helpers/portrait-stage';

const scene: TemplateModule = {
  setup: ctx => template.setup({ ...ctx, post: () => ({ enabled: true }) }),
};

portraitTests('C299', 'procession-roster', scene, 192, s => {
  expect(s.players).toHaveLength(5);
  expect(s.heads).toHaveLength(5);
  expect(s.labels.map(l => l.text)).toContain('選手団');
  expect(s.labels.map(l => l.text)).toContain('4/5');
  expect(s.labels.map(l => l.text)).not.toContain('5/5');
  s.at(60);
  expect(s.heads[4]!.visible).toBe(false);
  expect(s.players[4]!.object.parent!.visible).toBe(false);
  s.at(105);
  expect(s.heads[4]!.visible).toBe(true);
  expect(s.players[4]!.object.parent!.visible).toBe(true);
});

it('T-TPL-C299-3 门架按帧上升，四名队员已经落地', async () => {
  const s = await mountPortrait(scene, 'procession-roster');
  try {
    for (const [frame, y] of [[22,228], [29,210], [30,196], [60,139], [100,130]] as const) {
      s.at(frame);
      expect(s.mat.uniforms.gate!.value).toBe(y);
      expect(s.players.slice(0,4).map(p => p.object.parent!.position.y)).toEqual([-106,-114,-128,-111]);
    }
  } finally { s.instance.dispose?.(); }
});

it('T-TPL-C299-4 第五人和头像异步放大，越过峰值后归位，倒拖复现', async () => {
  const s = await mountPortrait(scene, 'procession-roster');
  try {
    const fifth = s.players[4]!.object.parent!;
    const badge = s.heads[4]!;
    for (const [frame, size, face] of [[91,0,0], [92,.018,0], [93,.018,0], [94,.018,0], [95,.053,.17],
      [96,.053,.17], [100,.255,1], [112,1.066,1], [120,1,1], [92,.018,0]] as const) {
      s.at(frame);
      expect(fifth.visible).toBe(size > 0);
      expect(fifth.scale.x).toBeCloseTo(size);
      expect(fifth.position.y).toBeCloseTo(-36 - 66 * size);
      expect(badge.visible).toBe(face > 0);
      expect(badge.scale.x).toBeCloseTo(51.5 * face);
    }
    expect(s.cues).toContainEqual(expect.closeTo(92/60));
    s.at(192);
    expect(s.root.visible).toBe(false);
  } finally { s.instance.dispose?.(); }
});
it('T-TPL-C299-5 两端的实底和后处理同时关闭', async () => {
  const post = { enabled: true };
  const withPost: TemplateModule = { setup: ctx => template.setup({ ...ctx, post: () => post }) };
  const s = await mountPortrait(withPost, 'procession-roster', true);
  try {
    for (const [frame, enabled] of [[0,false], [9,true], [45,false], [184,true], [192,false]] as const) {
      s.at(frame);
      expect(post.enabled).toBe(enabled);
    }
  } finally { s.instance.dispose?.(); }
});

it('T-TPL-C299-6 两种语言的默认说明都按五行出现在队伍下方', async () => {
  for (const [solid, first, last] of [
    [false, 'TEAM 007 MEETS AT THE GATE.', 'WE MOVE OUT!'],
    [true, '第七小队在山门前集合。', '全队出发！'],
  ] as const) {
    const s = await mountPortrait(scene, 'procession-roster', solid);
    try {
      s.at(60);
      const labels = s.labels.map(l => l.text);
      const start = labels.indexOf(first);
      expect(start).toBeGreaterThanOrEqual(0);
      expect(labels[start + 4]).toBe(last);
    } finally { s.instance.dispose?.(); }
  }
});

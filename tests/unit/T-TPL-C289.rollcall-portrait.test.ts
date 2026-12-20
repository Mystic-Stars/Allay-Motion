import { expect, it } from 'vitest';
import type { TemplateModule } from '../../packages/template-sdk/src/index';
import { curtain, walk, typeAt } from '../../packages/templates/rollcall-portrait/src/layout';
import template from '../../packages/templates/rollcall-portrait/src/index';
import { mountPortrait, portraitTests } from './helpers/portrait-stage';

function withPost(post: { enabled: boolean }, values: Record<string, { value: unknown }>): TemplateModule {
  return {
    setup(ctx) {
      return template.setup({ ...ctx, post(fragment, uniforms) {
        expect(fragment).toContain('vec4 post(');
        Object.assign(values, uniforms);
        return post;
      } });
    },
  };
}

portraitTests('C289', 'rollcall-portrait', withPost({ enabled: true }, {}), 195, s => {
  s.at(23); expect(s.labels[0]!.alpha).toBeGreaterThan(s.labels[4]!.alpha);
  s.at(48); expect(s.labels.every(l => l.alpha === 1)).toBe(true);
  expect(s.players[0]!.object.parent!.position.x).toBeLessThan(-100);
}, [14, 17, 20, 23, 26, 34, 189]);

it('T-TPL-C289-5 人物先于林地，退场从左向右，倒数第二帧还有右侧圆弧', async () => {
  const values: Record<string, { value: unknown }> = {};
  const post = { enabled: true };
  const s = await mountPortrait(withPost(post, values), 'rollcall-portrait');
  try {
    for (const [frame, enabled, painted] of [[2, false, false], [3, true, false], [7, true, false],
      [8, true, true], [194, true, true], [195, false, true], [2, false, false]] as const) {
      s.at(frame);
      expect(s.root.visible).toBe(enabled);
      expect(post.enabled).toBe(enabled);
      expect(values.painted!.value).toBe(painted);
    }
    for (const [f, edge] of [[9, 208], [12, 380], [24, 635], [189, 27], [193, 436], [194, 616]] as const) {
      s.at(f);
      expect(values.edgeX!.value).toBeCloseTo(edge);
      expect(values.exiting!.value).toBe(f >= 186);
    }
    expect(s.labels.slice(0, 5).map(l => l.text)).toEqual(['U', 'G', 'T', 't', 'V']);
    expect(s.cues.map(t => Math.round(t * 60))).toEqual([15, 189]);
  } finally { s.instance.dispose?.(); }
});

it('T-TPL-C289-6 眼线继续右移，分列起字，尾帧右上角早于右边中点退出', () => {
  expect([30, 80, 120, 180].map(f => walk(f).x)).toEqual([81.4, 101.35, 114.75, 130.65]);
  expect(typeAt(12, 0, 0, 8).k).toBeGreaterThan(0);
  expect(typeAt(12, 0, 7, 8).k).toBe(0);
  expect(typeAt(23, 4, 0, 11).k).toBe(0);
  const c = curtain(194);
  expect(Math.hypot(c.edge + c.radius - 640, 187)).toBeGreaterThan(c.radius);
  expect(Math.abs(c.edge + c.radius - 640)).toBeLessThan(c.radius);
});

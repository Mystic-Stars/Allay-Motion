import { expect, it } from 'vitest';
import type { TemplateModule } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/tile-built-portrait/src/index';
import { mountPortrait } from './helpers/portrait-stage';

async function mount(solid = false, missing = false, width = 640, height = 360) {
  const uniforms: Record<string, { value: unknown }> = {};
  const labels: string[] = [];
  const post = { enabled: true };
  const wrapped: TemplateModule = {
    setup(ctx) {
      return template.setup({
        ...ctx,
        stage: { ...ctx.stage, width, height, aspect: width / height },
        post(fragment, inputs) {
          expect(fragment).toContain('vec4 post(');
          Object.assign(uniforms, inputs);
          return post;
        },
        text: {
          ...ctx.text,
          rasterize(opts) {
            labels.push(String(opts.text));
            return { width: 3, height: 2, data: new Uint8Array([1, 0, 1, 1, 1, 1]) };
          },
        },
      });
    },
  };
  const stage = await mountPortrait(wrapped, 'tile-built-portrait', solid, missing);
  return { ...stage, uniforms, post, labels };
}

it('T-TPL-C288-1 首末帧、默认皮肤、分段时长与声音', async () => {
  const { at, instance, players, root, post, uniforms, cues } = await mount();
  try {
    expect(instance.duration * 60).toBeCloseTo(147);
    expect(Math.round(instance.duration * 60) + 1).toBe(148);
    expect(instance.cutTime).toBeNull();
    expect(players[0]!.skin).toBeNull();
    expect(uniforms.solid!.value).toBe(false);
    expect(cues.map(t => Math.round(t * 60))).toEqual([10, 36]);
    for (const n of [0, .49, 147 - .49, 147]) {
      at(n);
      expect(root.visible).toBe(false);
      expect(post.enabled).toBe(false);
    }
    at(74);
    expect(root.visible && post.enabled).toBe(true);
  } finally { instance.dispose?.(); }
});

it('T-TPL-C288-2 实底预设、资源缺失与非默认时长', async () => {
  const { at, instance, root, post, uniforms, cues } = await mount(true, true);
  try {
    expect(uniforms.solid!.value).toBe(true);
    expect(instance.duration).toBe(.75);
    expect(cues.length).toBeGreaterThanOrEqual(2);
    expect(cues.every(t => t > 0 && t < instance.duration)).toBe(true);
    at(22);
    expect(root.visible && post.enabled).toBe(true);
    at(45);
    expect(root.visible || post.enabled).toBe(false);
  } finally { instance.dispose?.(); }
});

it('T-TPL-C288-3 姓名垂直落位，菱格闭合，网点继续上移', async () => {
  for (const [w, h] of [[640, 360], [360, 360], [360, 640]] as const) {
    const { instance, at, labels, uniforms, players } = await mount(false, false, w, h);
    try {
      expect(labels).toEqual(['Player']);
      at(8);
      expect(uniforms.letterY!.value).toBeCloseTo(0);
      at(23);
      expect(uniforms.letterY!.value).toBeGreaterThan(12);
      expect(players[0]!.pose.headYaw).not.toBe(0);
      at(44);
      expect(uniforms.letterY!.value).toBeCloseTo(17);
      expect(uniforms.holes!.value).toMatchObject({ x: -15.2 });
      at(60);
      expect(uniforms.lift!.value).toBeCloseTo(6.3);
      at(94);
      expect(uniforms.lift!.value).toBeCloseTo(0);
    } finally { instance.dispose?.(); }
  }
});

it('T-TPL-C288-4 头先向右转，圆形退场跟随原片逐帧收口，倒放无残留', async () => {
  const { instance, at, players, uniforms, post } = await mount();
  const actor = players[0]!;
  try {
    at(1);
    expect(post.enabled).toBe(true);
    expect(actor.pose.bodyYaw! + actor.pose.headYaw!).toBeCloseTo(32);
    at(120);
    expect(actor.pose.bodyYaw! + actor.pose.headYaw!).toBeCloseTo(-39);
    for (const [frame, radius] of [[130, 316], [139, 203], [140, 181.5], [141, 157], [146, 11.5]] as const) {
      at(frame);
      expect(uniforms.iris!.value).toBeCloseTo(radius);
      const pose = actor.pose;
      const matrix = actor.object.matrixWorld.elements.slice();
      at(6);
      at(frame);
      expect(actor.pose).toEqual(pose);
      expect(actor.object.matrixWorld.elements).toEqual(matrix);
    }
    at(147);
    expect(post.enabled).toBe(false);
  } finally { instance.dispose?.(); }
});

it('T-TPL-C288-5 首拍菱格收窄，斜网两角独立定位，字体由资源栈加粗', async () => {
  const s = await mount();
  try {
    s.at(1);
    expect(s.uniforms.holes!.value).toMatchObject({ x: 43.15 });
    expect(s.uniforms.heavy!.value).toBe(true);
    expect(s.uniforms.pitch!.value).toMatchObject({ x: 350.76, y: 9.11, z: .52, w: 191.42 });
    s.at(75);
    expect(s.players[0]!.pose.headPitch).toBe(9);
    expect(s.players[0]!.object.scale.y).toBe(201);
    expect(s.uniforms.wordWidth!.value).toBe(168);
    s.at(146);
    expect(s.post.enabled).toBe(true);
    s.at(147);
    expect(s.post.enabled).toBe(false);
  } finally { s.instance.dispose?.(); }
});

import { expect, it } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import type { ParamValues, TemplateModule } from '../../packages/template-sdk/src/index';
import manifest from '../../packages/templates/courier-chapter/manifest.json';
import template from '../../packages/templates/courier-chapter/src/index';
import { mountPortrait } from './helpers/portrait-stage';

async function mount(solid = false, missing = false, width = 640, height = 360, overrides: ParamValues = {}) {
  const uniforms: Record<string, { value: unknown }> = {};
  const labels: string[] = [];
  const post = { enabled: true, fragment: '' };
  const wrapped: TemplateModule = {
    setup(ctx) {
      return template.setup({
        ...ctx,
        params: { ...ctx.params, ...overrides },
        stage: { ...ctx.stage, width, height, aspect: width / height },
        post(fragment, inputs) {
          expect(fragment).toContain('vec4 post(');
          post.fragment = fragment;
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
  const stage = await mountPortrait(wrapped, 'courier-chapter', solid, missing);
  return { ...stage, uniforms, post, labels };
}

it('T-TPL-C269-1 首末帧、默认皮肤、分段时长与声音', async () => {
  const { at, instance, players, root, post, uniforms, cues } = await mount();
  try {
    expect(instance.duration * 60).toBeCloseTo(160, 9);
    expect(frameCount(instance.duration, 60)).toBe(161);
    expect(instance.cutTime).toBeNull();
    expect(players[0]!.skin).toBeNull();
    expect(uniforms.solid!.value).toBe(false);
    expect(uniforms.ink!.value).toMatchObject({ r: 1, g: 1, b: 1 });
    expect(cues.map(t => Math.round(t * 60))).toEqual([15, 141]);
    for (const n of [158, 159, 159.49]) {
      at(n);
      expect(root.visible && post.enabled).toBe(true);
      expect(uniforms.frame!.value).toBeCloseTo(n, 9);
    }
    for (const n of [0, .49, 160 - .49, 160]) {
      at(n);
      expect(root.visible).toBe(false);
      expect(post.enabled).toBe(false);
    }
    at(80);
    expect(root.visible && post.enabled).toBe(true);
  } finally { instance.dispose?.(); }
});

it('T-TPL-C269-2 实底预设、资源缺失与非默认时长', async () => {
  const { at, instance, root, post, uniforms, cues } = await mount(true, true);
  try {
    expect(uniforms.solid!.value).toBe(true);
    expect(instance.duration).toBe(.75);
    expect(cues.length).toBeGreaterThanOrEqual(2);
    expect(cues.every(t => t > 0 && t < instance.duration)).toBe(true);
    for (const n of [1, 22, 44]) {
      at(n);
      expect(root.visible && post.enabled).toBe(true);
    }
    for (const n of [0, .49, 45 - .49, 45]) {
      at(n);
      expect(root.visible || post.enabled).toBe(false);
    }
    // Node 单测不执行 GLSL，检查传给后处理的零覆盖分支。
    expect(post.fragment).toContain('if (alpha <= 0.) return solid ? vec4(matte, 1.) : vec4(0.);');
  } finally { instance.dispose?.(); }
});

it('T-TPL-C269-3 白字、透视字和角色在三种画幅共用同一个中心', async () => {
  for (const [w, h] of [[640, 360], [360, 640], [360, 360]] as const) {
    const { at, instance, labels, players, uniforms } = await mount(false, false, w, h);
    try {
      expect(labels).toEqual(['CHAPTER ONE', 'THE PEAK', 'THE ULTIMATE TRAVEL STORE', '第 4 章', 'そのテスト']);
      at(80);
      expect(players[0]!.pose.bodyYaw).toBe(180);
      expect(players[0]!.object.matrixWorld.elements[12]).toBeCloseTo(-1.5 * w / 640);
      expect(uniforms.runner!.value).toMatchObject({ x: 318.5, y: 106, z: 198 });
    } finally { instance.dispose?.(); }
  }
});

it('T-TPL-C269-4 烟头、头顶和摆臂随推镜独立变化，回取事件帧可复现', async () => {
  const { at, instance, uniforms, players } = await mount();
  try {
    const actor = players[0]!;
    at(1);
    expect(uniforms.plumes!.value).toMatchObject({ x: 24, y: 15 });
    at(16);
    expect(uniforms.runner!.value).toMatchObject({ y: 175, z: 139 });
    at(26);
    expect(uniforms.plumes!.value).toMatchObject({ z: 169, w: 81 });
    at(32);
    const scale = actor.object.parent!.scale.x;
    at(120);
    expect(actor.object.parent!.scale.x).toBeGreaterThan(scale);
    for (const f of [94, 95, 96, 123, 124, 125, 126, 127, 128, 140, 141, 142]) {
      at(f);
      const state = [actor.pose, ...actor.object.matrixWorld.elements];
      if (f === 95) expect(actor.pose.parts!.leftArm!.z).toBe(-46);
      if (f >= 124) expect(uniforms.runner!.value).toMatchObject({ y: 91 });
      at(15);
      at(f);
      expect([actor.pose, ...actor.object.matrixWorld.elements]).toEqual(state);
    }
  } finally { instance.dispose?.(); }
});

it('T-TPL-C269-5 章节号与章节名共用原色值参数，自选细臂皮肤传给角色', async () => {
  const skin = { source: 'user', id: 'a'.repeat(64), model: 'slim' };
  const { instance, players, uniforms } = await mount(false, false, 640, 360, { titleColor: '#00FF00', skin });
  try {
    expect(manifest.params.find(p => p.key === 'titleColor')?.label).toEqual({
      'zh-CN': '章节号与章节名颜色', en: 'Chapter number and name color',
    });
    expect(uniforms.ink!.value).toMatchObject({ r: 0, g: 1, b: 0 });
    expect(players[0]!.skin).toEqual(skin);
    expect(uniforms.neutralCoat!.value).toBe(false);
  } finally { instance.dispose?.(); }
});

it('T-TPL-C269-7 两种底色共用非负烟团半径，残烟留到 f159，f160 透明', async () => {
  for (const solid of [false, true]) {
    const { at, instance, uniforms, post } = await mount(solid);
    try {
      expect(uniforms.solid!.value).toBe(solid);
      expect(uniforms.neutralCoat!.value).toBe(true);
      for (const f of [12.75, 13, 13.25, 14, 21, 22, 26, 13]) {
        at(f);
        const { z, w } = uniforms.plumes!.value as { z: number; w: number };
        expect(z).toBeGreaterThanOrEqual(0);
        expect(w).toBeGreaterThanOrEqual(0);
        expect(z > 0).toBe(f > 13);
        expect(w > 0).toBe(f > 21);
      }
      at(159);
      expect(post.enabled).toBe(true);
      expect(uniforms.smoke!.value).toMatchObject({ x: .023, y: .18 });
      at(160);
      expect(post.enabled).toBe(false);
    } finally { instance.dispose?.(); }
  }
});

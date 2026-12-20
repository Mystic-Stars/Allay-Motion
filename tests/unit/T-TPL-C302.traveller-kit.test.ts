import { expect, it } from 'vitest';
import type { TemplateModule } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/traveller-kit/src/index';
import { mountPortrait, portraitTests } from './helpers/portrait-stage';

const scene: TemplateModule = {
  setup: ctx => template.setup({ ...ctx, post: () => ({ enabled: true }) }),
};

portraitTests('C302', 'traveller-kit', scene, 179, s => {
  expect(s.items.map(i => i.view)).toEqual(['gui', 'gui', 'gui', 'gui']);
  expect(s.items.map(i => i.id)).toEqual(['minecraft:golden_helmet','minecraft:netherite_chestplate',
    'minecraft:netherite_leggings','minecraft:netherite_boots']);
  expect(s.items.map(i => Math.round(i.object.parent!.position.x))).toEqual([30,96,161,227]);
  expect(s.labels.map(l => l.text)).toEqual(expect.arrayContaining(['伝説的な','武士','戻る','次へ']));
  const title = s.labels.slice(0, 9);
  expect(title.map(l => l.text).join('')).toBe('INVENTORY');
  expect(title.map(l => l.object.parent!.position.x + 320)).toEqual([322.5,338,359,379.5,400,417,436,455,476]);
  expect(title.map(l => l.object.scale.x * 8)).toEqual([7,20,20,15,18,16,18,17,22]);
  s.at(24);
  expect(s.items[0]!.object.parent!.scale.x).toBeGreaterThan(s.items[3]!.object.parent!.scale.x);
});

it('T-TPL-C302-3 绿框、装备和加号按三条轨迹依次展开', async () => {
  const s = await mountPortrait(scene,'traveller-kit');
  try {
    const panel = s.root.children[1]!;
    const uniforms = (panel as typeof panel & { material: { uniforms: Record<string, { value: { x: number } }> } }).material.uniforms;
    for (const [frame, upper, icon, lower] of [[14,.32,0,0],[15,.66,.035,0],[18,.94,.23,0],
      [24,1.065,1.04,.32],[29,1.0885714,1.14,.96],[80,1,1,1]] as const) {
      s.at(frame);
      expect(uniforms.topSize!.value.x).toBeCloseTo(upper,3);
      expect(s.items[0]!.object.parent!.scale.x).toBeCloseTo(icon,3);
      expect(uniforms.bottomSize!.value.x).toBeCloseTo(lower,3);
    }
  } finally { s.instance.dispose?.(); }
});

it('T-TPL-C302-4 玩家以胸口为轴回正，末格起跳前后和反向拖动一致', async () => {
  const s = await mountPortrait(scene,'traveller-kit');
  try {
    const last = s.items[3]!.object.parent!;
    for (const [f, scale] of [[21,0],[22,0],[23,.035],[80,1],[23,.035]] as const) {
      s.at(f);
      expect(last.scale.x).toBeCloseTo(scale);
      expect(last.visible).toBe(scale>0);
    }
    s.at(10);
    expect(s.players[0]!.object.parent!.rotation.z).toBeCloseTo(-.131);
    s.at(80);
    expect(s.players[0]!.pose.headYaw).toBeCloseTo(13);
    s.at(149);
    expect(s.players[0]!.pose.headYaw).toBeCloseTo(-5);
    s.at(179);
    expect(s.root.visible).toBe(false);
  } finally { s.instance.dispose?.(); }
});

it('T-TPL-C302-5 扩展汉字、组合字符和带肤色的连字 emoji 各占一个标题格和一个入场节拍', async () => {
  const parts = ['𠮷', 'e\u0301', '👩🏽‍🚀', '旅'];
  const custom: TemplateModule = {
    setup: ctx => scene.setup({ ...ctx, params: { ...ctx.params, title: `  ${parts.join('')}  ` } }),
  };
  const s = await mountPortrait(custom, 'traveller-kit');
  try {
    s.at(80);
    const title = s.labels.filter(l => l.object.parent!.position.y === 180 - 133);
    expect(title.map(l => l.text)).toEqual(parts);
    expect(title.map(l => l.object.parent!.position.x + 320)).toEqual([340, 382, 424, 466]);
    // 测试舞台为每个文字对象返回 8 px 原始宽度。
    for (const { object } of title) expect(object.scale.x * 8).toBeCloseTo(158 / 4);
    s.at(8);
    expect(title.map(l => l.object.parent!.visible)).toEqual([true, false, true, false]);
  } finally { s.instance.dispose?.(); }
});

it('T-TPL-C302-6 两种预设只在擦入擦出时启用遮罩，首末帧均隐藏场景', async () => {
  for (const solid of [false, true]) {
    const wipe = { enabled: true };
    const withPost: TemplateModule = {
      setup: ctx => template.setup({ ...ctx, post: (_fragment, uniforms) => {
        expect(uniforms?.solid?.value).toBe(solid);
        return wipe;
      } }),
    };
    const s = await mountPortrait(withPost, 'traveller-kit', solid);
    try {
      for (const [frame, visible, wiping] of [
        [0, false, false], [9, true, true], [80, true, false], [170, true, true], [179, false, false],
      ] as const) {
        s.at(frame);
        expect(s.root.visible).toBe(visible);
        expect(wipe.enabled).toBe(wiping);
      }
    } finally { s.instance.dispose?.(); }
  }
});

it('T-TPL-C302-7 竖屏和方屏擦幕在切换前扫过四角，横屏保留取样轨迹', async () => {
  for (const [width, height] of [[1080, 1920], [1080, 1080], [1920, 1080]] as const) {
    const wipe = { enabled: false };
    let reach: { value: unknown } | undefined;
    const withPost: TemplateModule = {
      setup: ctx => template.setup({
        ...ctx, stage: { ...ctx.stage, width, height, aspect: width / height },
        post: (_fragment, uniforms) => {
          reach = uniforms?.reach;
          return wipe;
        },
      }),
    };
    const s = await mountPortrait(withPost, 'traveller-kit');
    try {
      const at = (f: number) => {
        s.at(f);
        expect(wipe.enabled).toBe(true);
        return Number(reach?.value);
      };
      expect(at(6)).toBeCloseTo(177);
      if (width > height) {
        expect(at(14)).toBeCloseTo(382);
        expect(at(175)).toBeCloseTo(259);
      } else {
        const enter = at(18), exit = at(177);
        expect(at(13)).toBeLessThan(enter);
        expect(at(172)).toBeLessThan(exit);
        // 用噪声最大正偏移和羽化内沿，检查最不利的透明度。
        for (const x of [0, 640]) for (const y of [180 - 320 * height / width, 180 + 320 * height / width]) {
          const opening = Math.hypot((x - 344) * .91, (y - 375) * .84);
          const closing = Math.min(Math.hypot((x - 638) * .86, (y - 126) * .91),
            Math.hypot((x - 162) * .81, (y - 409) * .95));
          expect(enter - 38).toBeGreaterThanOrEqual(opening + 56.5);
          expect(exit - 38).toBeGreaterThanOrEqual(closing + 56.5);
        }
        expect(at(18.75)).toBeCloseTo(enter);
        expect(at(177.75)).toBeCloseTo(exit);
        expect(at(18)).toBeCloseTo(enter);
      }
      s.at(19);
      expect(wipe.enabled).toBe(false);
      expect(s.root.visible).toBe(true);
      s.at(179);
      expect(s.root.visible).toBe(false);
    } finally { s.instance.dispose?.(); }
  }
});

it('T-TPL-C302-8 横屏开合覆盖 f1 和 f178，胸口和标题随跳帧复现', async () => {
  const wipe = { enabled: false };
  let reach: { value: unknown } | undefined;
  const sampled: TemplateModule = { setup: ctx => template.setup({ ...ctx, post: (_, u) => {
    reach = u?.reach;
    return wipe;
  } }) };
  const s = await mountPortrait(sampled, 'traveller-kit');
  try {
    for (const [f, radius] of [[1,80],[6,177],[10,277],[14,382],[163,76],[170,175],
      [175,259],[178,348],[10,277]] as const) {
      s.at(f);
      expect(wipe.enabled).toBe(true);
      expect(s.root.visible).toBe(true);
      expect(Number(reach?.value)).toBeCloseTo(radius);
    }
    s.at(80);
    expect(s.players[0]!.object.scale.y).toBe(230);
    expect(s.players[0]!.object.parent!.position.x).toBeCloseTo(-151.68);
    expect(s.labels[0]!.object.parent!.children).toHaveLength(3);
    for (const f of [0,.49,178.51,179]) {
      s.at(f);
      expect(s.root.visible).toBe(false);
      expect(wipe.enabled).toBe(false);
    }
  } finally { s.instance.dispose?.(); }
});

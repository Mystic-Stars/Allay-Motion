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

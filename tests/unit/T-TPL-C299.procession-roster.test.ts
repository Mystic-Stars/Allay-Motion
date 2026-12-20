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

it('T-TPL-C299-7 竖屏和方屏擦幕在切换前扫过四角，横屏保留取样轨迹', async () => {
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
    const s = await mountPortrait(withPost, 'procession-roster');
    try {
      const at = (f: number) => {
        s.at(f);
        expect(wipe.enabled).toBe(true);
        return Number(reach?.value);
      };
      expect(at(7)).toBeCloseTo(145);
      if (width > height) {
        expect(at(18)).toBeCloseTo(319);
        expect(at(188)).toBeCloseTo(-254);
      } else {
        const enter = at(23), exit = -at(190);
        expect(at(18)).toBeLessThan(enter);
        expect(-at(185)).toBeLessThan(exit);
        // 用噪声最大正偏移和羽化内沿，检查最不利的透明度。
        for (const x of [0, 640]) for (const y of [180 - 320 * height / width, 180 + 320 * height / width]) {
          const dist = Math.min(Math.hypot((x - 648) * .73, (y - 179) * .89),
            Math.hypot((x - 117) * .83, (y - 367) * .85), Math.hypot((x - 306) * .93, y - 392) + 16);
          expect(Math.min(enter, exit) - 36).toBeGreaterThanOrEqual(dist + 59);
        }
        expect(at(23.75)).toBeCloseTo(enter);
        expect(-at(190.75)).toBeCloseTo(exit);
        expect(at(23)).toBeCloseTo(enter);
      }
      s.at(24);
      expect(wipe.enabled).toBe(false);
      expect(s.root.visible).toBe(true);
      s.at(192);
      expect(s.root.visible).toBe(false);
    } finally { s.instance.dispose?.(); }
  }
});

it('T-TPL-C299-8 横屏保留首尾两次烟幕曝光，分段加速不影响倒拖', async () => {
  const wipe = { enabled: false };
  let reach: { value: unknown } | undefined;
  const sampled: TemplateModule = { setup: ctx => template.setup({ ...ctx, post: (_, u) => {
    reach = u?.reach;
    return wipe;
  } }) };
  const s = await mountPortrait(sampled, 'procession-roster');
  try {
    for (const [f, radius] of [[1,69.5],[2,89],[7,145],[14,283],[179,-106],[186,-197],
      [188,-254],[191,-324],[2,89]] as const) {
      s.at(f);
      expect(wipe.enabled).toBe(true);
      expect(s.root.visible).toBe(true);
      expect(Number(reach?.value)).toBeCloseTo(radius);
    }
    for (const f of [0,.49,191.51,192]) {
      s.at(f);
      expect(s.root.visible).toBe(false);
      expect(wipe.enabled).toBe(false);
    }
  } finally { s.instance.dispose?.(); }
});

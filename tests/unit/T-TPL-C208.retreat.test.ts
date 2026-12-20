import { expect, it } from 'vitest';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { itemOptics, pilePose, PILE } from '../../packages/templates/loot-pile/src/layout';

it('T-REV-C208-1 提前鼓起不改变各自的峰值与离场顺序，替换物品不继承校色', () => {
  const win = overlayWindows(60, 85 / 60, 189 / 60, 34 / 60);
  const offsets = [[.24, .15], [.18, -.08], [.3, .42], [-.11, -.44], [-.54, -.37]];
  for (const [i, item] of PILE.entries()) {
    const optical = itemOptics(i, item.id)!;
    expect([optical.dx, optical.dy]).toEqual(offsets[i]);
    expect(itemOptics(i, 'minecraft:iron_ingot')).toBeUndefined();
    const at = (delta: number) => pilePose(i, (item.last + delta) / 60, win).scale;
    expect(at(-26)).toBeCloseTo(1);
    expect(at(-19)).toBeCloseTo(1.064, 5);
    expect(at(-12)).toBeCloseTo(1.1, 5);
    for (let d = -25; d <= -12; d++) expect(at(d)).toBeGreaterThan(at(d - 1));
    expect(at(1)).toBe(0);
    expect(at(-19)).toBeCloseTo(1.064, 5);
  }
});

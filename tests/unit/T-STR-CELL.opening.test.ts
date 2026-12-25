// T-STR-CELL 结构里能单独动的一格（docs/structures.md 6.6）：开合的几何、成对的格子、换状态。
// 方块状态和模型是测试里手写的，尺寸照游戏里门、活板门、栅栏门的外形；期望的位置从“打开”那个模型自己量，不从实现里抄。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { bakeBlockStates, type BakedQuad, type ReadJson } from '../../packages/assets/src/index';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import { openingOf, openStates, partnerOf, quadsOf } from '../../packages/engine/src/block-opening';
import { blockEntityQuads } from '../../packages/engine/src/block-entities';
import { mergeState, planMovable, resolveMovable } from '../../packages/engine/src/structure-cells';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];
type V3 = [number, number, number];

const box = (from: V3, to: V3) => ({ from, to, faces: Object.fromEntries(['up', 'down', 'north', 'south', 'east', 'west'].map((f) => [f, { texture: '#t' }])) });
const model = (...elements: object[]) => ({ textures: { t: 'test:block/wood' }, elements });
const TURN = { east: 0, south: 90, west: 180, north: 270 } as const;
type Side = keyof typeof TURN;
const SIDES = Object.keys(TURN) as Side[];
const variant = (m: string, y: number) => ({ model: `test:block/${m}`, y: ((y % 360) + 360) % 360 });

const FILES: Record<string, unknown> = {
  'assets/test/models/block/door.json': model(box([0, 0, 0], [3, 16, 16])),
  'assets/test/models/block/stone.json': model(box([0, 0, 0], [16, 16, 16])),
  'assets/test/blockstates/stone.json': { variants: { '': variant('stone', 0) } },
  'assets/test/blockstates/door.json': {
    variants: Object.fromEntries(SIDES.flatMap((facing) => ['left', 'right'].flatMap((hinge) => ['lower', 'upper'].flatMap((half) => ['false', 'true'].map((open) => [
      `facing=${facing},half=${half},hinge=${hinge},open=${open}`,
      variant('door', TURN[facing] + (open === 'false' ? 0 : hinge === 'left' ? 90 : -90)),
    ]))))),
  },
  'assets/test/models/block/flap_bottom.json': model(box([0, 0, 0], [16, 3, 16])),
  'assets/test/models/block/flap_top.json': model(box([0, 13, 0], [16, 16, 16])),
  'assets/test/models/block/flap_open.json': model(box([0, 0, 13], [16, 16, 16])),
  'assets/test/blockstates/flap.json': {
    variants: Object.fromEntries(SIDES.flatMap((facing) => ['bottom', 'top'].flatMap((half) => ['false', 'true'].map((open) => [
      `facing=${facing},half=${half},open=${open}`,
      variant(open === 'true' ? 'flap_open' : `flap_${half}`, TURN[facing] + 90),
    ])))),
  },
  'assets/test/models/block/gate.json': model(box([0, 5, 7], [2, 16, 9]), box([14, 5, 7], [16, 16, 9]), box([6, 6, 7], [8, 15, 9]), box([8, 6, 7], [10, 15, 9]), box([2, 6, 7], [6, 9, 9]), box([2, 12, 7], [6, 15, 9]), box([10, 6, 7], [14, 9, 9]), box([10, 12, 7], [14, 15, 9])),
  'assets/test/models/block/gate_open.json': model(box([0, 5, 7], [2, 16, 9]), box([14, 5, 7], [16, 16, 9]), box([0, 6, 13], [2, 15, 15]), box([14, 6, 13], [16, 15, 15]), box([0, 6, 9], [2, 9, 13]), box([0, 12, 9], [2, 15, 13]), box([14, 6, 9], [16, 9, 13]), box([14, 12, 9], [16, 15, 13])),
  'assets/test/blockstates/gate.json': {
    variants: Object.fromEntries(SIDES.flatMap((facing) => ['false', 'true'].map((open) => [`facing=${facing},in_wall=false,open=${open}`, variant(open === 'true' ? 'gate_open' : 'gate', TURN[facing] - 90)]))),
  },
};
const read: ReadJson = async (p) => FILES[p] ?? null;
const faces = async (state: string) => quadsOf((await bakeBlockStates([state], read)).blocks[0]!, () => 0);

type Matrix = InstanceType<typeof THREE.Matrix4>;
const corners = (quads: readonly BakedQuad[], m?: Matrix) => quads.flatMap((q) => [0, 1, 2, 3].map((i) => {
  const v = new THREE.Vector3(q.pos[i * 3], q.pos[i * 3 + 1], q.pos[i * 3 + 2]);
  return m ? v.applyMatrix4(m) : v;
}));
const bounds = (points: ReturnType<typeof corners>) => {
  const b = new THREE.Box3().setFromPoints(points);
  return [...b.min.toArray(), ...b.max.toArray()];
};
const near = (a: number[], b: number[], what: string) => a.forEach((v, i) => expect(v, `${what} [${i}] ${a.map((x) => x.toFixed(3)).join()} / ${b.map((x) => x.toFixed(3)).join()}`).toBeCloseTo(b[i]!, 4));

const lidOf = (state: string) => openingOf(state, blockEntityQuads(state)!, null)!;
async function open(state: string) {
  const ends = openStates(state)!;
  const [closed, opened] = [await faces(ends.closed), await faces(ends.opened)];
  const o = openingOf(state, closed, opened)!;
  expect(o, state).not.toBeNull();
  const at = (k: number) => [...corners(o.still), ...o.moving.flatMap((p) => corners(p.quads, p.at(k)))];
  return { o, at, closed, opened };
}

describe('T-STR-CELL 开合', () => {
  it('门：四个朝向、两种合页、上下两半，关着是关着的模型，转到头正好是打开的模型', async () => {
    for (const facing of SIDES) for (const hinge of ['left', 'right']) for (const half of ['lower', 'upper']) {
      const state = `test:door[facing=${facing},half=${half},hinge=${hinge},open=false]`;
      const d = await open(state);
      near(bounds(d.at(0)), bounds(corners(d.closed)), `${state} 关`);
      near(bounds(d.at(1)), bounds(corners(d.opened)), `${state} 开`);
      // 中间是转过去的，不是穿过去的：每个点离合页（竖着的轴）的距离一直不变，转的一路都在格子和门扇扫过的那一角里
      const [m0, m1] = [d.o.moving[0]!.at(0.5), d.o.moving[0]!.at(1)];
      const angle = (m: Matrix) => Math.acos(Math.min(1, Math.max(-1, m.elements[0]!)));
      expect(angle(m1) / Math.PI * 180, state).toBeCloseTo(90, 3);
      expect(angle(m0) / Math.PI * 180, state).toBeCloseTo(45, 3);
      expect(m0.determinant()).toBeCloseTo(1, 5);
    }
  });

  it('活板门：上下两种、四个朝向；栅栏门：两扇各绕自己的柱子转，柱子不动', async () => {
    for (const facing of SIDES) {
      for (const half of ['bottom', 'top']) {
        const state = `test:flap[facing=${facing},half=${half},open=false]`;
        const d = await open(state);
        near(bounds(d.at(0)), bounds(corners(d.closed)), `${state} 关`);
        near(bounds(d.at(1)), bounds(corners(d.opened)), `${state} 开`);
      }
      const state = `test:gate[facing=${facing},in_wall=false,open=false]`;
      const d = await open(state);
      expect(d.o.moving, state).toHaveLength(2);
      near(bounds(corners(d.o.still)), bounds(corners((await faces(state)).slice(0, 12))), `${state} 柱子`);
      near(bounds(d.at(1)), bounds(corners(d.opened)), `${state} 开`);
    }
  });

  it('本来就开着的状态：两头照样是关和开', async () => {
    const d = await open('test:door[facing=east,half=lower,hinge=left,open=true]');
    near(bounds(d.at(0)), bounds(corners(d.closed)), '关');
    near(bounds(d.at(1)), bounds(corners(d.opened)), '开');
  });

  it('箱子的盖：合着和不会动的箱子一模一样；掀到头是竖起来的，绕后边转；潜影盒升半格', () => {
    for (const state of ['minecraft:chest[facing=north,type=single]', 'minecraft:chest[facing=east,type=left]', 'minecraft:shulker_box[facing=up]']) {
      const o = lidOf(state);
      const pose = (k: number) => [...corners(o.still), ...o.moving.flatMap((p) => corners(p.quads, p.at(k)))];
      near(bounds(pose(0)), bounds(corners(blockEntityQuads(state)!)), state);
    }
    const chest = lidOf('minecraft:chest[facing=north,type=single]');
    const lid = bounds(chest.moving.flatMap((p) => corners(p.quads, p.at(1))));
    // 朝北的箱子后边在南面（z 大的一侧）：盖 5 像素厚，转过去以后竖在后边外面（z 15 到 20），锁扣朝前伸 2 像素
    expect(lid[4]! * 16).toBeGreaterThan(22);
    expect(lid[2]! * 16).toBeCloseTo(13, 3);
    expect(lid[5]! * 16).toBeCloseTo(20, 3);
    const top = (k: number) => bounds(lidOf('minecraft:shulker_box[facing=up]').moving.flatMap((p) => corners(p.quads, p.at(k))))[4]!;
    expect(top(1) - top(0)).toBeCloseTo(0.5, 2);
  });

  it('不能开合的方块没有开合；红石火把有 powered 也不算', () => {
    expect(openStates('minecraft:stone')).toBeNull();
    expect(openStates('minecraft:stone_pressure_plate[powered=false]')).toBeNull();
    expect(openStates('minecraft:lever[face=wall,facing=north,powered=false]')?.opened).toContain('powered=true');
  });
});

describe('T-STR-CELL 格子', () => {
  it('成对：门的上下、床的头脚、大箱子的左右，互相指着对方', () => {
    for (const [a, b] of [
      ['test:door[facing=east,half=lower,hinge=left,open=false]', 'test:door[facing=east,half=upper,hinge=left,open=false]'],
      ['minecraft:red_bed[facing=south,occupied=false,part=foot]', 'minecraft:red_bed[facing=south,occupied=false,part=head]'],
      ['minecraft:chest[facing=west,type=left]', 'minecraft:chest[facing=west,type=right]'],
    ] as const) expect(partnerOf(a)!.step.map((v) => v + 0), a).toEqual(partnerOf(b)!.step.map((v) => 0 - v));
    expect(partnerOf('minecraft:chest[facing=west,type=single]')).toBeNull();
  });

  it('只写状态时接在原来的方块上；空气上不变', () => {
    expect(mergeState('test:door[facing=east,open=false]', '[open=true]')).toBe('test:door[facing=east,open=true]');
    expect(mergeState('test:door[facing=east,open=false]', 'test:door[open=true]')).toBe('test:door[facing=east,open=true]');
    expect(mergeState('test:door[facing=east]', 'test:stone')).toBe('test:stone');
    expect(mergeState('', '[open=true]')).toBe('');
  });

  it('门写哪一半都是同一个；换样子时两半一起换；挖掉的格子留空，邻居不动', async () => {
    const door = (half: string) => `test:door[facing=east,half=${half},hinge=left,open=false]`;
    const palette = ['minecraft:air', door('lower'), door('upper'), 'test:stone'];
    const baked = (await bakeBlockStates(palette, read)).blocks;
    const data = { size: [2, 2, 1] as V3, palette, blocks: Uint16Array.from([1, 3, 2, 3]) };
    const resolved = await resolveMovable([{ at: [0, 0, 0] }, { at: [0, 1, 0], states: ['[open=true]'] }, { at: [5, 0, 0] }, { at: [1, 0, 0] }], {
      loaded: { data, baked } as unknown as Parameters<typeof resolveMovable>[1]['loaded'],
      cells: new Map(),
      bake: async (s) => (await bakeBlockStates([s], read)).blocks[0]!,
    });
    expect(resolved.index).toEqual([0, 0, -1, 1]);
    expect(resolved.groups[0]!.center).toEqual([0.5, 1, 0.5]);
    expect(resolved.groups[0]!.members.map((m) => m.at)).toEqual([[0, 0, 0], [0, 1, 0]]);
    expect(resolved.groups[0]!.members.every((m) => m.blocks.length === 2 && m.blocks.every((b) => b?.opens))).toBe(true);
    expect([...resolved.holes.keys()].sort()).toEqual([0, 1, 2]);
    for (const h of resolved.holes.values()) expect(h).toMatchObject({ parts: [], fullFaces: 0 });
    const plan = planMovable(data.size, resolved, { shading: true, renderOf: () => 'opaque' });
    expect(plan.cells).toHaveLength(2);
    expect(plan.cells[0]!.asked).toEqual(['', '[open=true]']);
  });
});

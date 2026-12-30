// 结构里能单独动的格子（docs/structures.md 6.6）：StructureOptions.movable 列出的格子不进整个结构的网格，各画各的一小份，
// 有自己的位置、旋转、缩放、不透明度，能开合、换状态。没列出的格子和没有这个选项的结构走原来的路径，一点不多花。
import { canonicalBlockState, missingBlockModel, parseBlockState, pickWeighted, positionHash, type BiomeGrid, type BakedBlock, type BakedQuad } from '@allay/assets';
import type { StructureCell, StructureOptions } from '@allay/template-sdk';
import * as THREE from 'three';
import { withBlockEntities } from './block-entities';
import { openingOf, openStates, partnerOf, quadsOf, restOpen } from './block-opening';
import type { LoadedStructure } from './structure-payload';
import { buildStructureObject, planStructureMesh, type PlanOptions, type StructurePlan } from './structure-mesh';

type At = readonly [number, number, number];
const FLUID = /^minecraft:block\/(water|lava)_(still|flow)$/;

/** 一格的一种样子：不动的面、会动的几组、打开过半换成的面、没写开合时的面 */
interface Look {
  still: StructurePlan | null;
  moving: { plan: StructurePlan; at(k: number): THREE.Matrix4 }[];
  opened: StructurePlan | null;
  /** 本来就开着的、不能开合的：没写开合时画这一份；null 是画合着的 */
  rest: StructurePlan | null;
  /** 能不能开合 */
  opens: boolean;
}
interface Member {
  at: At;
  /** 每种样子的画法；这一格在那种样子里没有东西时为 null */
  looks: (Look | null)[];
}
/** 一个能单独动的东西：一格，或者门、床、大箱子那样的两格 */
export interface CellPlan {
  center: At;
  members: Member[];
  /** 每种样子的方块状态；第 0 种是结构里原来的，空气时为空串 */
  states: string[];
  /** 每种样子在 movable 里是怎么写的，第 0 种为空串 */
  asked: string[];
}
export interface MovablePlan {
  cells: CellPlan[];
  /** movable 的第 i 项是 cells 里的第几个；不在结构里、什么都没有时为 −1 */
  index: number[];
  /** 从整个结构的网格里拿掉的格子：只留下里面的水 */
  holes: Map<number, BakedBlock>;
}

/** 结构里的这一格 */
const cellOf = ([X, Y, Z]: At, [x, y, z]: At): number => (x < 0 || y < 0 || z < 0 || x >= X || y >= Y || z >= Z ? -1 : (y * Z + z) * X + x);

/** 只写了几个状态的（minecraft:lever[powered=true]，或不写方块的 [powered=true]）：同一种方块时，别的状态照原来的 */
export function mergeState(own: string, wanted: string): string {
  const a = parseBlockState(own);
  if (wanted.startsWith('[') && !a) return own;
  const b = parseBlockState(wanted.startsWith('[') ? a!.name + wanted : wanted);
  if (!b) return wanted;
  return canonicalBlockState(a?.name === b.name ? { name: b.name, props: { ...a.props, ...b.props } } : b);
}

const quadsAll = (b: BakedBlock) => b.parts.flatMap((p) => p.choices.flatMap((c) => c.quads));

export interface MovableSource {
  loaded: LoadedStructure;
  /** 带告示牌文字、陶片这些的格子 */
  cells: ReadonlyMap<number, BakedBlock>;
  bake(state: string): Promise<BakedBlock | null>;
}

/** 第一步：哪些格子、有哪些样子，各是哪些面 */
export async function resolveMovable(movable: NonNullable<StructureOptions['movable']>, { loaded, cells, bake }: MovableSource): Promise<{ groups: { center: At; states: string[]; asked: string[]; members: { at: At; cell: number; blocks: (LookBlocks | null)[] }[] }[]; index: number[]; holes: Map<number, BakedBlock> }> {
  const { size, palette, blocks } = loaded.data;
  const stateAt = (cell: number) => (cell < 0 || blocks[cell] === 0 ? '' : palette[blocks[cell]!]!);
  const baked = (cell: number) => cells.get(cell) ?? loaded.baked[blocks[cell]!] ?? null;
  const holes = new Map<number, BakedBlock>();
  const byCell = new Map<number, number>();
  const index: number[] = [];
  const groups: { center: At; states: string[]; extra: { from: number; state: string }[]; members: { at: At; cell: number }[] }[] = [];
  for (const { at, states = [] } of movable) {
    const cell = cellOf(size, at);
    const own = stateAt(cell);
    if (cell < 0 || (own === '' && states.length === 0)) {
      index.push(-1);
      continue;
    }
    let g = byCell.get(cell);
    if (g === undefined) {
      const members = [{ at, cell }];
      const partner = partnerOf(own);
      if (partner) {
        const to: At = [at[0] + partner.step[0], at[1] + partner.step[1], at[2] + partner.step[2]];
        const other = cellOf(size, to);
        const [a, b] = [parseBlockState(own), parseBlockState(stateAt(other))];
        if (a && b?.name === a.name && b.props[partner.prop] === partner.value) members.push({ at: to, cell: other });
      }
      g = groups.length;
      for (const m of members) byCell.set(m.cell, g);
      const middle = (k: 0 | 1 | 2) => members.reduce((sum, m) => sum + m.at[k] + 0.5, 0) / members.length;
      groups.push({ center: [middle(0), middle(1), middle(2)], states: [own], extra: [], members });
    }
    index.push(g);
    const group = groups[g]!;
    for (const state of states) group.extra.push({ from: group.members.findIndex((m) => m.cell === cell), state });
  }
  const out = await Promise.all(groups.map(async (g) => {
    // 每种样子里两格各是什么
    const looks: string[][] = [g.members.map((m) => stateAt(m.cell))];
    for (const { from, state } of g.extra) {
      const wanted = mergeState(stateAt(g.members[from]!.cell), state);
      const partner = partnerOf(wanted);
      looks.push(g.members.map((m, i) => {
        if (i === from) return wanted;
        const [a, b] = [parseBlockState(wanted), parseBlockState(stateAt(m.cell))];
        return a && b && partner && a.name === b.name ? canonicalBlockState({ name: a.name, props: { ...a.props, [partner.prop]: partner.value } }) : '';
      }));
    }
    const members = await Promise.all(g.members.map(async (m, i) => ({
      ...m,
      blocks: await Promise.all(looks.map((l, k) => (l[i] === '' ? null : lookBlocks(l[i]!, m.at, blocks[m.cell]!, k === 0 ? baked(m.cell) : null, bake)))),
    })));
    return { center: g.center, states: looks.map((l) => l[0]!), asked: ['', ...g.extra.map((e) => e.state)], members };
  }));
  for (const cell of byCell.keys()) {
    const b = blocks[cell] === 0 ? null : baked(cell);
    if (b) holes.set(cell, hole(b));
  }
  return { groups: out, index, holes };
}

/** 拿掉方块以后剩下的：含水的留着水（本身就是水的一起拿走），邻居照空气处理 */
function hole(b: BakedBlock): BakedBlock {
  const wet = b.fluid !== null && quadsAll(b).some((q) => !FLUID.test(q.texture));
  const parts = wet ? b.parts.map((p) => ({ choices: p.choices.map((c) => ({ ...c, quads: c.quads.filter((q) => FLUID.test(q.texture)) })) })) : [];
  return { ...b, name: '', parts, fullFaces: 0, fluid: wet ? b.fluid : null };
}

export interface LookBlocks {
  still: BakedBlock | null;
  moving: { block: BakedBlock; at(k: number): THREE.Matrix4 }[];
  opened: BakedBlock | null;
  rest: BakedBlock | null;
  opens: boolean;
}

async function lookBlocks(state: string, [x, y, z]: At, seed: number, given: BakedBlock | null, bake: MovableSource['bake']): Promise<LookBlocks> {
  const model = async (s: string) => withBlockEntities([(await bake(s)) ?? missingBlockModel(s)])[0]!;
  const own = given ?? (await model(state));
  // 含水的方块动起来时水留在原地
  const dry = (b: BakedBlock) => {
    const quads = quadsOf(b, (part, weights) => pickWeighted([...weights], positionHash(x, y, z, seed * 31 + part)));
    const solid = quads.filter((q) => !FLUID.test(q.texture));
    return solid.length > 0 ? solid : quads;
  };
  const part = (b: BakedBlock, quads: BakedQuad[]): BakedBlock | null => (quads.length > 0 ? { ...b, parts: [{ choices: [{ weight: 1, quads }] }] } : null);
  // 画成占位方块的（没有这个方块的素材）照样是占位方块
  const ends = own.fallback === 'placeholder' ? null : openStates(state);
  if (ends) {
    const closed = ends.closed === own.state ? own : await model(ends.closed);
    const opened = ends.opened === ends.closed ? null : ends.opened === own.state ? own : await model(ends.opened);
    const o = openingOf(state, dry(closed), opened && dry(opened));
    if (o)
      return {
        still: part(closed, o.still),
        moving: o.moving.flatMap((m) => {
          const block = part(closed, m.quads);
          return block ? [{ block, at: m.at }] : [];
        }),
        opened: o.opened && opened ? part(opened, o.opened) : null,
        rest: restOpen(state) === 1 ? part(own, dry(own)) : null,
        opens: true,
      };
  }
  return { still: null, moving: [], opened: null, rest: part(own, dry(own)), opens: false };
}

/** 第二步：各自规划网格。没有邻居挡着，六面都画 */
export function planMovable(size: At, resolved: Awaited<ReturnType<typeof resolveMovable>>, opts: Pick<PlanOptions, 'shading' | 'renderOf' | 'luminanceOf'>, biomes?: BiomeGrid): MovablePlan {
  const plan = (block: BakedBlock | null, at: At): StructurePlan | null => {
    if (!block) return null;
    const p = planStructureMesh({ size, biomes, palette: ['minecraft:air', block.state], blocks: { length: size[0] * size[1] * size[2], [cellOf(size, at)]: 1 } }, [null, block], { ...opts, region: { min: at, max: [at[0] + 1, at[1] + 1, at[2] + 1] } });
    return p.blockCount > 0 ? p : null;
  };
  const cells = resolved.groups.map((g): CellPlan => ({
    center: g.center,
    states: g.states,
    asked: g.asked,
    members: g.members.map((m) => ({
      at: m.at,
      looks: m.blocks.map((b) => b && {
        still: plan(b.still, m.at),
        moving: b.moving.flatMap((part) => {
          const p = plan(part.block, m.at);
          return p ? [{ plan: p, at: part.at }] : [];
        }),
        opened: plan(b.opened, m.at),
        rest: plan(b.rest, m.at),
        opens: b.opens,
      }),
    })),
  }));
  return { cells, index: resolved.index, holes: resolved.holes };
}

/** 里面用到的贴图 */
export function texturesOf(resolved: Awaited<ReturnType<typeof resolveMovable>>): Set<string> {
  const out = new Set<string>();
  for (const g of resolved.groups) for (const m of g.members) for (const b of m.blocks) if (b) for (const block of [b.still, b.opened, b.rest, ...b.moving.map((p) => p.block)]) if (block) for (const q of quadsAll(block)) out.add(q.texture);
  return out;
}

/** 给一份建好的网格接上不透明度等，返回改不透明度的办法（structures.ts） */
export type FinishCell = (object: THREE.Group, plan: StructurePlan, state: string) => { setOpacity(k: number): void; dispose(): void };

/** 第三步：建对象，挂到 into（结构的网格，原点在最小角）下面。返回的次序同 movable */
export function buildCells(plan: MovablePlan, textures: ReadonlyMap<string, THREE.Texture>, into: THREE.Object3D, finish: FinishCell): { cells: (StructureCell | null)[]; dispose(): void } {
  const finished: ReturnType<FinishCell>[] = [];
  const cells = plan.cells.map((c): StructureCell => {
    const [cx, cy, cz] = c.center;
    const anchor = new THREE.Group();
    anchor.position.set(cx, cy, cz);
    const object = new THREE.Group();
    const inner = new THREE.Group();
    inner.position.set(-cx, -cy, -cz);
    // 编辑器量这一格在画面上的位置用（rig.ts）：里面的坐标是结构的格坐标
    inner.userData.cells = c.members.map((m) => m.at);
    into.add(anchor.add(object.add(inner)));
    interface Built {
      show(on: boolean, open: number | null): void;
      opens: boolean;
    }
    const fades: ((k: number) => void)[] = [];
    let faded = false;
    const add = (p: StructurePlan | null, state: string): THREE.Group | null => {
      if (!p) return null;
      const made = buildStructureObject(p, textures).object;
      const f = finish(made, p, state);
      finished.push(f);
      fades.push(f.setOpacity);
      made.visible = false;
      inner.add(made);
      return made;
    };
    const looks = c.states.map((state, k): Built[] => c.members.flatMap((m): Built[] => {
      const look = m.looks[k];
      if (!look) return [];
      const [still, opened, rest] = [add(look.still, state), add(look.opened, state), add(look.rest, state)];
      const place = new THREE.Matrix4().makeTranslation(...m.at);
      const back = new THREE.Matrix4().makeTranslation(-m.at[0], -m.at[1], -m.at[2]);
      const moving = look.moving.map((part) => {
        const g = add(part.plan, state)!;
        g.matrixAutoUpdate = false;
        return { g, at: part.at };
      });
      return [{
        opens: look.opens,
        show: (on, open) => {
          const asIs = rest !== null && (open === null || !look.opens);
          const swapped = !asIs && opened !== null && (open ?? 0) >= 0.5;
          if (rest) rest.visible = on && asIs;
          if (opened) opened.visible = on && swapped;
          if (still) still.visible = on && !asIs && !swapped;
          for (const { g, at } of moving) {
            g.visible = on && !asIs;
            if (!g.visible) continue;
            g.matrix.copy(place).multiply(at(open ?? 0)).multiply(back);
            g.matrixWorldNeedsUpdate = true;
          }
        },
      }];
    }));
    const set: StructureCell['set'] = ({ state = '', open = null, opacity = 1 } = {}) => {
      const chosen = Math.max(0, c.asked.indexOf(state));
      const k = open === null || !Number.isFinite(open) ? null : Math.min(1.5, Math.max(-0.5, open));
      looks.forEach((members, i) => i !== chosen && members.forEach((m) => m.show(false, null)));
      looks[chosen]!.forEach((m) => m.show(opacity > 0, k));
      const o = Math.min(1, Math.max(0, opacity));
      if (o < 1 || faded) for (const f of fades) f(o);
      faded = o < 1;
    };
    set();
    return { object, cells: c.members.map((m) => m.at), center: [cx, cy, cz], state: c.states[0]!, opens: looks[0]!.some((m) => m.opens), set };
  });
  return {
    cells: plan.index.map((i) => (i < 0 ? null : cells[i]!)),
    dispose: () => {
      for (const f of finished) f.dispose();
    },
  };
}

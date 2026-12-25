// T-ANIM-CELL 方块格图层和方块的开合（docs/animation-editor.md 12.12）：格式校验、一键写的关键帧、跟着结构删、客户端的 blockMotion。
import { describe, expect, it } from 'vitest';
import { sampleTrack } from '../../apps/desktop/src/shared/animation/edit';
import { applyBlockMotion, blockStateOf, cellsOf, openingKind, openingOfBlock, openingTrack, visibleTrack, withCell } from '../../apps/desktop/src/shared/animation/cells';
import { groupLayers, removeLayer } from '../../apps/desktop/src/shared/animation/layers';
import { parseAnimation, type AnimationDoc, type Track } from '../../apps/desktop/src/shared/animation/schema';
import { easeEval } from '../../apps/desktop/src/renderer/features/animation/easeEval';

const DOOR = 'minecraft:oak_door[facing=east,half=lower,hinge=left,open=false,powered=false]';
const DATA = { size: [3, 1, 1] as [number, number, number], palette: ['minecraft:air', DOOR, 'minecraft:stone'], blocks: Uint16Array.from([1, 2, 0]) };
const build = (...layers: object[]) => parseAnimation(JSON.stringify({ kind: 'allay-animation', formatVersion: 3, name: 'a', duration: 10, layers: [{ id: 'house', name: 'house', type: 'structure', structure: 'minecraft:test/row', props: {} }, ...layers] }));
const doc = (...layers: object[]): AnimationDoc => {
  const r = build(...layers);
  if (!('doc' in r) || !r.doc) throw new Error(JSON.stringify(r));
  return r.doc;
};
const refused = (...layers: object[]) => {
  const r = build(...layers) as { doc?: unknown; issues?: unknown };
  expect(r.doc ?? null, JSON.stringify(layers)).toBeNull();
  return JSON.stringify(r.issues);
};
const cell = (patch: object = {}) => ({ id: 'c', name: 'c', type: 'cell', parent: 'house', at: [0, 0, 0], props: {}, ...patch });
const at = (track: Track | null, t: number) => sampleTrack(track as Parameters<typeof sampleTrack>[0], 0, t, easeEval);

describe('T-ANIM-CELL 格式', () => {
  it('方块格要放在结构下面；不能当父级、走路径，只有自己那几条属性；复制的结构不行', () => {
    expect(doc(cell({ props: { open: 0.5, y: 1, opacity: 0.5 }, state: { open: 'true' } })).layers).toHaveLength(2);
    expect(refused(cell({ parent: undefined }))).toContain('structure layer');
    expect(refused({ id: 'b', name: 'b', type: 'block', block: 'minecraft:stone', props: {} }, cell({ parent: 'b' }))).toContain('structure layer');
    expect(refused(cell(), { id: 'b', name: 'b', type: 'block', block: 'minecraft:stone', parent: 'c', props: {} })).toContain('cannot be a parent');
    expect(refused(cell({ props: { emission: 1 } }))).toContain('a cell only has');
    expect(refused({ id: 'h2', name: 'h2', type: 'structure', structure: 'minecraft:test/row', repeat: { mode: 'grid', cols: 2 }, props: {} }, cell({ parent: 'h2' }))).toContain('repeated');
    expect(refused({ id: 'x', name: 'x', type: 'text', text: 'x', props: { open: 1 } })).toContain('open belongs');
    expect(doc({ id: 'b', name: 'b', type: 'block', block: 'minecraft:chest', props: { open: 1 } }).layers).toHaveLength(2);
  });

  it('删结构时一起删，不能单独成组；同一格只加一个图层', () => {
    const d = doc(cell());
    expect(removeLayer(d, 'house')?.layers ?? []).toEqual([]);
    expect(groupLayers(d, ['c'], 'g')).toBeNull();
    expect(withCell(d, 'house', [0, 0, 0], 'n')).toEqual({ doc: d, id: 'c' });
    const more = withCell(d, 'house', [1, 0, 0], 'n')!;
    expect(cellsOf(more.doc, 'house').map((l) => l.at)).toEqual([[0, 0, 0], [1, 0, 0]]);
  });
});

describe('T-ANIM-CELL 一键开合', () => {
  it('认得出怎么开：看状态，箱子看名字', () => {
    expect(openingKind(DOOR)).toBe('door');
    expect(openingKind('minecraft:oak_trapdoor[facing=north,half=top,open=false]')).toBe('door');
    expect(openingKind('minecraft:barrel[facing=up,open=false]')).toBe('swap');
    expect(openingKind('minecraft:chest[facing=north,type=single]')).toBe('lid');
    expect(openingKind('minecraft:light_blue_shulker_box[facing=up]')).toBe('lid');
    expect(openingKind('minecraft:lever[face=wall,facing=north,powered=false]')).toBe('lever');
    expect(openingKind('minecraft:stone_button[face=wall,facing=north,powered=false]')).toBe('button');
    expect(openingKind('minecraft:stone')).toBeNull();
    for (const [id, kind] of [['minecraft:iron_door', 'door'], ['minecraft:ender_chest', 'lid'], ['minecraft:barrel', 'swap'], ['minecraft:lever', 'lever'], ['minecraft:stone', null]] as const) expect(openingOfBlock(id)).toBe(kind);
  });

  it('开门再关门：前后都停住，过头不到一成，中间不跳', () => {
    for (const kind of ['door', 'lid', 'lever'] as const) {
      const opened = openingTrack(undefined, kind, 'open', 1, 0)!;
      const both = openingTrack(opened, kind, 'close', 4, 1)!;
      for (const [t, v] of [[0, 0], [1, 0], [2.5, 1], [4, 1], [6, 0]] as const) expect(at(both, t), `${kind} ${t}`).toBeCloseTo(v, 4);
      let last = at(both, 0);
      for (let t = 0; t <= 6; t += 1 / 60) {
        const v = at(both, t);
        expect(v).toBeGreaterThan(-0.1);
        expect(v).toBeLessThan(1.1);
        expect(Math.abs(v - last), `${kind} ${t}`).toBeLessThan(0.35);
        last = v;
      }
    }
  });

  it('开到一半又关：从当时的位置接着走', () => {
    const opened = openingTrack(undefined, 'door', 'open', 1, 0)!;
    const half = at(opened, 1.1);
    const back = openingTrack(opened, 'door', 'close', 1.1, half)!;
    expect(at(back, 1.1)).toBeCloseTo(half, 3);
    expect(at(back, 3)).toBe(0);
  });

  it('按钮自己弹回来；木桶直接换；隐藏和出现从那一刻起', () => {
    const press = openingTrack(undefined, 'button', 'open', 1, 0);
    expect([at(press, 1.5), at(press, 3)]).toEqual([1, 0]);
    const barrel = openingTrack(undefined, 'swap', 'open', 1, 0);
    expect([at(barrel, 0.99), at(barrel, 1)]).toEqual([0, 1]);
    const gone = visibleTrack(undefined, 'hide', 1);
    expect([at(gone, 0.99), at(gone, 1)]).toEqual([1, 0]);
    const back = visibleTrack(gone!, 'show', 2);
    expect([0.5, 1.5, 2].map((t) => at(back, t))).toEqual([1, 0, 1]);
    expect([at(visibleTrack(undefined, 'show', 1), 0.5), at(visibleTrack(undefined, 'show', 1), 1)]).toEqual([0, 1]);
    expect(openingTrack({ $param: 'k' } as unknown as Track, 'door', 'open', 1, 0)).toBeNull();
  });

  it('对结构里的一格：没有图层就加上，不能开的、空的、外面的说明原因', () => {
    const d = doc();
    const run = (where: [number, number, number] | undefined, motion: 'open' | 'hide' = 'open') => applyBlockMotion(d, 'house', { motion, t: 1, at: where }, easeEval, DATA, () => 'door');
    const made = run([0, 0, 0]);
    if ('error' in made) throw new Error(made.error);
    expect(made.added).toBe(true);
    expect(at(made.doc.layers.find((l) => l.id === made.id)!.props.open as Track, 3)).toBe(1);
    expect(d.layers).toHaveLength(1);
    expect(run([1, 0, 0])).toEqual({ error: 'opens' });
    expect('doc' in run([1, 0, 0], 'hide')).toBe(true);
    expect(run([2, 0, 0])).toEqual({ error: 'cell' });
    expect(run([9, 0, 0])).toEqual({ error: 'cell' });
    expect(run(undefined)).toEqual({ error: 'at' });
  });

  it('换了状态的格子：方块照结构里的，状态照写的', () => {
    const l = doc(cell({ state: { open: 'true' } })).layers[1]!;
    expect(blockStateOf(l, DATA)).toContain('open=true');
    expect(blockStateOf(l, DATA)).toContain('hinge=left');
    // 本来开着的门按“关上”：从开着的样子开始关
    const shut = applyBlockMotion(doc(cell({ state: { open: 'true' } })), 'c', { motion: 'close', t: 1 }, easeEval, DATA, () => '');
    if ('error' in shut) throw new Error(shut.error);
    const track = shut.doc.layers[1]!.props.open as Track;
    expect([at(track, 0), at(track, 3)]).toEqual([1, 0]);
  });
});

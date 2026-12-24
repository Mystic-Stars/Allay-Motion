// T-STR-MCP：外部客户端搭结构（docs/code-editing-and-mcp-plan.md 第 10 节）。方块状态文件是自己拼的。
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { UserStructureStore, StructureService } from '../../apps/desktop/src/main/resources/structures';
import { localAnimationCommand } from '../../apps/desktop/src/renderer/app/localAnimation';
import { dispatch, registerCommand } from '../../apps/desktop/src/renderer/app/registry';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { keepStructures } from '../../apps/desktop/src/renderer/features/structure-editor/clientStructures';
import { buildGrid, emptyGrid, readGrid, resizeGrid, stateIssue, type SpecGrid } from '../../apps/desktop/src/renderer/features/structure-editor/spec';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { clearHistory, undo, undoInfo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { AnimationAction, AnimationResult, type LocalAnimationRequest } from '../../apps/desktop/src/shared/local-animation';
import { StructureStep } from '../../apps/desktop/src/shared/structure-spec';
import { gz, vanillaNbt } from './helpers/nbt-writer';

vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: vi.fn(), requestRender: vi.fn() } }));
const STAIRS = { variants: { 'facing=east,half=top': {}, 'facing=west,half=bottom': {} } };
vi.mock('../../apps/desktop/src/renderer/engine-host/structure-client', () => ({
  readBlockstateJson: async (id: string) => (id === 'minecraft:oak_stairs' ? STAIRS : ['minecraft:stone', 'minecraft:oak_log', 'minecraft:snow_block'].includes(id) ? { variants: { '': {} } } : null),
}));

const build = (size: [number, number, number], steps: object[], palette: Record<string, string> = {}, start: SpecGrid = emptyGrid(size)) => buildGrid(start, palette, steps.map((s) => StructureStep.parse(s)));
const layers = (size: [number, number, number], steps: object[], palette?: Record<string, string>) => {
  const out = build(size, steps, palette);
  if ('issues' in out) throw new Error(JSON.stringify(out.issues));
  return readGrid(out.grid).content!;
};

describe('T-STR-MCP-1 步骤落到格子上', () => {
  it('字符图：层从下到上、行从北到南、字从西到东；读回来是同一种写法', () => {
    const rows = [['a.', '.b'], ['..', 'ab']];
    const out = layers([2, 2, 2], [{ op: 'rows', at: [0, 0, 0], layers: rows }], { a: 'stone', b: 'oak_log[axis=x]' });
    expect(out).toEqual({ from: [0, 0, 0], palette: { a: 'minecraft:stone', b: 'minecraft:oak_log[axis=x]' }, counts: { a: 2, b: 2 }, layers: rows });
  });

  it('长方体、外壳、只填空的地方', () => {
    expect(layers([3, 3, 3], [{ op: 'fill', block: 'stone', from: [2, 2, 2], to: [0, 0, 0], hollow: true }]).counts).toEqual({ a: 26 });
    expect(layers([3, 1, 1], [{ op: 'place', block: 'oak_log', at: [[1, 0, 0]] }, { op: 'fill', block: 'stone', from: [0, 0, 0], to: [2, 0, 0], onlyAir: true }]).layers).toEqual([['aba']]);
  });

  it('圆柱、椭球、圆锥撑满给的框，左右对称；圆锥的尖在 to 那一头', () => {
    const at = (shape: string, size: [number, number, number], flip = false) => {
      const a = [0, flip ? size[1] - 1 : 0, 0];
      const b = [size[0] - 1, flip ? 0 : size[1] - 1, size[2] - 1];
      return layers(size, [{ op: 'fill', block: 'stone', shape, from: a, to: b }]).layers;
    };
    expect(at('cylinder', [5, 1, 5])).toEqual([['.aaa.', 'aaaaa', 'aaaaa', 'aaaaa', '.aaa.']]);
    const ball = at('ellipsoid', [5, 5, 5]);
    expect(ball[2]![2]).toBe('aaaaa');
    expect(ball[0]).toEqual(ball[4]);
    for (const width of [4, 5]) {
      const cone = at('cone', [width, 4, width]);
      const solid = cone.map((l) => l.join('').replaceAll('.', '').length);
      expect(solid).toEqual([...solid].sort((x, y) => y - x));
      expect(solid[3]).toBe(width === 4 ? 4 : 1);
      expect(at('cone', [width, 4, width], true)).toEqual([...cone].reverse());
    }
  });

  it('复制：重复、镜像、转向时方块状态跟着变；空气不盖掉原来的', () => {
    const stairs = { op: 'place', block: 'oak_stairs[facing=east,half=top]', at: [[0, 0, 0]] };
    const state = (extra: object) => layers([4, 1, 1], [stairs, { op: 'copy', from: [0, 0, 0], to: [0, 0, 0], at: [1, 0, 0], ...extra }]);
    expect(state({ times: 3, step: [1, 0, 0] }).layers).toEqual([['aaaa']]);
    expect(state({ mirror: 'x' }).palette.b).toBe('minecraft:oak_stairs[facing=west,half=top]');
    expect(state({ turns: 1 }).palette.b).toBe('minecraft:oak_stairs[facing=south,half=top]');
    // 一行两格 ab 顺时针转 90°：西头转到北头
    expect(layers([2, 1, 4], [{ op: 'rows', at: [0, 0, 0], layers: [['ab']] }, { op: 'copy', from: [0, 0, 0], to: [1, 0, 0], at: [0, 0, 1], turns: 1 }], { a: 'stone', b: 'oak_log' }).layers).toEqual([['ab', 'a.', 'b.', '..']]);
    expect(layers([4, 1, 1], [{ op: 'rows', at: [0, 0, 0], layers: [['a.bb']] }, { op: 'copy', from: [0, 0, 0], to: [1, 0, 0], at: [2, 0, 0] }], { a: 'stone', b: 'oak_log' }).layers).toEqual([['a.ab']]);
  });

  it('替换按写出来的状态认；门给一半补另一半；换大小从 0 角对齐', () => {
    expect(layers([2, 1, 1], [{ op: 'rows', at: [0, 0, 0], layers: [['ab']] }, { op: 'replace', block: 'oak_log[axis=x]', with: 'air' }], { a: 'oak_log[axis=x]', b: 'oak_log[axis=z]' }).layers).toEqual([['.a']]);
    expect(layers([1, 2, 1], [{ op: 'place', block: 'oak_door[half=lower]', at: [[0, 0, 0]] }]).palette).toEqual({ a: 'minecraft:oak_door[half=lower]', b: 'minecraft:oak_door[half=upper]' });
    const small = build([2, 2, 2], [{ op: 'rows', at: [0, 0, 0], layers: [['a.', '.a'], ['aa']] }], { a: 'stone' });
    if ('issues' in small) throw new Error();
    expect(readGrid(resizeGrid(small.grid, [3, 1, 2])).content!.layers).toEqual([['a..', '.a.']]);
  });

  it('出界、调色板里没有、重复不给步长、太大、空的：整个不做，指到哪一步', () => {
    const stone = { op: 'fill', block: 'stone', from: [0, 0, 0], to: [1, 1, 1] };
    for (const [step, path] of [
      [{ ...stone, to: [2, 0, 0] }, 'steps.1.to'],
      [{ op: 'place', block: 'stone', at: [[0, 0, 0], [0, -1, 0]] }, 'steps.1.at.1'],
      [{ op: 'rows', at: [0, 0, 0], layers: [['x']] }, 'steps.1.layers.0.0'],
      [{ op: 'copy', from: [0, 0, 0], to: [1, 0, 0], at: [1, 0, 0] }, 'steps.1.at'],
      [{ op: 'copy', from: [0, 0, 0], to: [0, 0, 0], at: [1, 0, 0], times: 2 }, 'steps.1.step'],
      [{ op: 'replace', block: 'stone', with: 'air' }, 'steps'],
    ] as const) expect(build([2, 2, 2], [stone, step]), path).toMatchObject({ issues: [{ path }] });
    expect(build([200, 100, 100], Array.from({ length: 11 }, () => ({ ...stone, to: [199, 99, 99] })))).toMatchObject({ issues: [{ path: 'steps.10.op' }] });
  });
});

describe('T-STR-MCP-2 方块和状态要存在', () => {
  it('写错时说清楚有哪些；看不见的不收；不影响样子的属性放行', () => {
    expect(stateIssue('oak_stairs[facing=east,waterlogged=true]', STAIRS, true)).toBeNull();
    expect(stateIssue('oak_stairs[facing=up]', STAIRS, true)).toContain('east, west');
    expect(stateIssue('oak_stairs[axis=x]', STAIRS, true)).toContain('half=top|bottom');
    expect(stateIssue('oak_stairs[facing', STAIRS, true)).toContain('not a block state');
    expect(stateIssue('nope', null, false)).toContain('unknown block');
    expect(stateIssue('barrier', { variants: { '': {} } }, true)).toContain('invisible');
    // 没有原版素材：只核对方块名
    expect(stateIssue('oak_stairs[facing=east]', null, true)).toBeNull();
    expect(stateIssue('oak_wall[north=none]', { multipart: [{ when: { north: 'low' }, apply: {} }] }, true)).toBeNull();
  });
});

describe('T-STR-MCP-3 存进结构库、换进动画、清掉没用上的', () => {
  let dir: string;
  let store: UserStructureStore;
  let connection: string;
  const project = useProjectStore.getState;
  const open = (name: string) => {
    project().reset({ template: sourceFromDoc(draftRef(), newAnimationDoc(name, undefined, { blank: true, duration: 2 })), name: null, handle: null });
    clearHistory();
  };
  const invoke = (action: LocalAnimationRequest['action']) => dispatch('local.animation', { connection, action }, { source: 'main' });
  const run = async (name: string, args: object = {}) => AnimationResult.parse(await invoke(AnimationAction.parse({ name, args }))) as unknown as Record<string, never>;
  const grant = async () => expect(await invoke({ grant: z.object({ target: z.string() }).parse(await invoke('describe')).target })).toEqual({ ok: true });
  const revision = () => project().revision;
  const layer = () => project().template!.animation!.doc.layers.map((l) => l.type === 'structure' && l.structure);
  const cabin = (block = 'stone') => ({ name: 'Cabin', size: [3, 2, 2], steps: [{ op: 'fill', block, from: [0, 0, 0], to: [2, 1, 1] }] });
  const library = async () => (await store.list()).map((s) => `${s.name}:${s.solid}:${s.client ?? 'user'}`);
  /** 清理是不等结果的，等它排进队并做完 */
  const settled = async () => {
    await new Promise((done) => setTimeout(done, 0));
    await store.keep([]);
  };

  beforeAll(async () => {
    await initI18n('en');
    registerCommand(localAnimationCommand);
  });
  beforeEach(async () => {
    dir = mkdtempSync(join(process.cwd(), '.allay-str-'));
    store = new UserStructureStore(dir);
    const service = new StructureService(store, { vanillaStructures: () => ({ available: false, gameVersion: null, ids: [] }), readVanillaStructure: async () => null });
    vi.stubGlobal('window', { allay: { structures: {
      list: () => service.list(), info: (id: string) => service.info(id), read: (id: string) => service.read(id),
      save: (r: never) => store.saveData(r), keep: (ids: string[]) => store.keep(ids), removeDrafts: (ids: string[]) => store.removeDrafts(ids),
    } } });
    connection = randomUUID();
    useProjectStore.setState(useProjectStore.getInitialState(), true);
    open('Train');
    await grant();
  });
  afterEach(async () => {
    await invoke('revoke');
    await settled();
    vi.unstubAllGlobals();
    rmSync(dir, { recursive: true, force: true });
  });

  it('新建返回占位编号，动画不动；加成图层、改、读回、撤销', async () => {
    const before = project().template;
    const made = await run('create_structure', cabin());
    expect(made).toEqual({ structure: 'local:structure-1', size: [3, 2, 2], blocks: 12 });
    expect(project().template).toBe(before);
    expect(await run('edit_layers', { revision: revision(), operations: [{ op: 'add', layer: { type: 'structure', structure: made.structure } }] })).toHaveProperty('ids');
    const [first] = layer();
    expect(first).toMatch(/^user:/);

    const changed = await run('update_structure', { revision: revision(), structure: made.structure, size: [4, 2, 2], steps: [{ op: 'place', block: 'oak_log', at: [[3, 0, 0]] }] });
    expect(changed).toEqual({ structure: 'local:structure-2', size: [4, 2, 2], blocks: 13, revision: revision() });
    expect(layer()[0]).not.toBe(first);
    expect(undoInfo().undo?.labelKey).toBe('anim.history.structure');
    expect(await run('get_structure', { structure: changed.structure, from: [2, 0, 0], to: [3, 0, 1] })).toEqual({
      structure: 'local:structure-2', name: 'Cabin', size: [4, 2, 2], from: [2, 0, 0], palette: { a: 'minecraft:stone', b: 'minecraft:oak_log' }, counts: { a: 2, b: 1 }, layers: [['ab', 'a.']],
    });
    undo();
    expect(layer()).toEqual([first]);
    expect(JSON.stringify(await run('list_structures'))).not.toContain('user:');
  });

  it('不成立时什么都不存；过期的修订号、收回授权也一样', async () => {
    expect(await run('create_structure', cabin('nope'))).toMatchObject({ error: 'invalid', issues: [{ path: 'steps.0.block' }] });
    expect(await run('create_structure', { ...cabin(), steps: [{ op: 'fill', block: 'stone', from: [0, 0, 0], to: [3, 0, 0] }] })).toMatchObject({ error: 'invalid', issues: [{ path: 'steps.0.to' }] });
    expect(AnimationAction.safeParse({ name: 'create_structure', args: { ...cabin(), size: [256, 256, 256] } }).success).toBe(false);
    expect(await library()).toEqual([]);
    const { structure } = await run('create_structure', cabin());
    expect(await run('update_structure', { revision: revision() + 1, structure, steps: cabin('snow_block').steps })).toMatchObject({ error: 'conflict' });
    expect(await run('get_structure', { structure: `user:${'0'.repeat(32)}` })).toMatchObject({ error: 'invalid', issues: [{ path: 'structure' }] });
    await invoke('revoke');
    expect(await run('create_structure', cabin('snow_block'))).toEqual({ error: 'inactive' });
    await settled();
    expect(await library()).toEqual([]);
  });

  it('用户的结构只在动画用到时列出，读不到、改不了、不覆盖；写出一样的内容也不动它', async () => {
    const file = join(dir, 'castle.nbt');
    writeFileSync(file, gz(vanillaNbt({ size: [1, 1, 1], palette: [{ Name: 'minecraft:stone' }], blocks: [{ pos: [0, 0, 0], state: 0 }] })));
    const imported = await store.importFile(file);
    if (!('ok' in imported) || !imported.ok) throw new Error();
    expect(await run('list_structures')).toEqual({ structures: [] });
    await invoke('revoke');
    const doc = project().template!.animation!.doc;
    project().reset({ template: sourceFromDoc(draftRef(), { ...doc, layers: [{ id: 's', name: 's', type: 'structure', structure: imported.structure.id, size: 40, props: {} }] as never }), name: null, handle: null });
    await grant();
    const [listed] = (await run('list_structures')).structures as unknown as [{ structure: string }];
    expect(listed).toEqual({ structure: 'local:structure-1', name: 'castle', size: [1, 1, 1], blocks: 1, editable: false, used: true });
    expect(await run('get_structure', { structure: listed.structure })).toMatchObject({ error: 'invalid' });
    expect(await run('update_structure', { revision: revision(), structure: listed.structure, steps: [{ op: 'place', block: 'snow_block', at: [[0, 0, 0]] }] })).toMatchObject({ error: 'invalid' });

    const saved = await store.saveData({ name: 'Mine', size: [3, 2, 2], palette: ['minecraft:air', 'minecraft:stone'], blocks: new Uint16Array(12).fill(1), order: null, dataVersion: null });
    expect(await run('create_structure', cabin())).toMatchObject({ blocks: 12 });
    await invoke('revoke');
    await settled();
    expect(await library()).toEqual(['castle:1:user', 'Mine:12:user']);
    expect(saved.ok).toBe(true);
  });

  it('没用上的在授权结束时删；撤销里还有的等换工程；存过文件、改过名的留着', async () => {
    const unused = await run('create_structure', cabin('snow_block'));
    const used = await run('create_structure', cabin());
    await run('edit_layers', { revision: revision(), operations: [{ op: 'add', layer: { type: 'structure', structure: used.structure } }] });
    await run('update_structure', { revision: revision(), structure: used.structure, steps: [{ op: 'place', block: 'air', at: [[0, 0, 0]] }] });
    await settled();
    expect(await library()).toEqual(['Cabin:12:draft', 'Cabin:12:draft', 'Cabin:11:draft']);
    expect(unused).toHaveProperty('structure');
    await invoke('revoke');
    await settled();
    expect(await library()).toEqual(['Cabin:12:draft', 'Cabin:11:draft']);
    keepStructures();
    open('Next');
    await settled();
    expect(await library()).toEqual(['Cabin:11:kept']);

    const a = await store.saveData({ ...{ name: 'A', size: [1, 1, 1], palette: ['minecraft:air', 'minecraft:stone'], blocks: Uint16Array.of(1), order: null, dataVersion: null }, draft: true });
    if (!a.ok) throw new Error();
    await store.rename(a.structure.id, 'Named');
    // 退出时：剩下的草稿都删，别的不动；重新打开还记得
    await store.saveData({ name: 'B', size: [1, 1, 1], palette: ['minecraft:air', 'minecraft:oak_log'], blocks: Uint16Array.of(1), order: null, dataVersion: null, draft: true });
    await store.removeDrafts();
    expect((await new UserStructureStore(dir).list()).map((s) => `${s.name}:${s.client}`)).toEqual(['Cabin:kept', 'Named:kept']);
    expect(readdirSync(join(dir, 'structures')).filter((f) => f.endsWith('.nbt'))).toHaveLength(2);
  });
});

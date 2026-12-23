// 本地连接写结构、读结构、列结构（docs/code-editing-and-mcp-plan.md 第 10 节）。
// 只读得到、改得到它自己写的；用户导入和自己搭的，只有当前动画用到时才列出编号、名字和尺寸。
import { BLOCKS, parseBlockState } from '@allay/assets';
import type { z } from 'zod';
import type { FieldIssue } from '../../shared/animation/issues';
import type { AnimationDoc } from '../../shared/animation/schema';
import { MAX_SPEC_LIST, MAX_SPEC_VOLUME, type CreateStructureArgs, type GetStructureArgs, type UpdateStructureArgs } from '../../shared/structure-spec';
import { readBlockstateJson } from '../engine-host/structure-client';
import { structureMade } from '../features/structure-editor/clientStructures';
import { structureLibrary } from '../features/structure-editor/library';
import type { Vec3 } from '../features/structure-editor/selection';
import { buildGrid, emptyGrid, readGrid, resizeGrid, stateIssue, statesIn, type SpecGrid } from '../features/structure-editor/spec';

type WriteArgs = z.infer<typeof CreateStructureArgs> | z.infer<typeof UpdateStructureArgs>;
type Issues = { issues: FieldIssue[] };
const issue = (path: string, message: string): Issues => ({ issues: [{ path, message }] });

/** 动画里直接写着的结构编号（图层和参数的缺省值） */
export const structureIdsIn = (doc: AnimationDoc): string[] => [...new Set([
  ...doc.layers.flatMap((l) => (l.type === 'structure' && typeof l.structure === 'string' && l.structure ? [l.structure] : [])),
  ...(doc.params ?? []).flatMap((p) => (p.type === 'structure' ? [p.default] : [])),
])];

export const swapStructure = (doc: AnimationDoc, old: string, id: string): AnimationDoc => ({
  ...doc,
  layers: doc.layers.map((l) => (l.type === 'structure' && l.structure === old ? { ...l, structure: id } : l)),
  ...(doc.params && { params: doc.params.map((p) => (p.type === 'structure' && p.default === old ? { ...p, default: id } : p)) }),
});

/** 客户端自己写的那些 */
const mine = async (id: string) => (await window.allay.structures.list()).user.find((s) => s.id === id && s.client !== undefined);
const NOT_MINE = 'is not a structure made with create_structure. Only those can be read or changed';

/** 每种方块状态核对一次；同一个方块的状态文件只读一次 */
async function checkStates(args: WriteArgs): Promise<FieldIssue[]> {
  const files = new Map<string, Promise<unknown>>();
  const found = await Promise.all(statesIn(args.palette ?? {}, args.steps ?? []).map(async ({ path, text }) => {
    const name = parseBlockState(text)?.name;
    if (name && !files.has(name)) files.set(name, readBlockstateJson(name).catch(() => null));
    const message = stateIssue(text, name ? await files.get(name) : null, name !== undefined && Object.hasOwn(BLOCKS, name));
    return message === null ? [] : [{ path, message }];
  }));
  return found.flat();
}

export async function writeStructure(args: WriteArgs, old = ''): Promise<{ id: string; size: Vec3; solid: number } | Issues | { error: 'failed' | 'tooLarge' }> {
  let start: SpecGrid;
  let name: string;
  if ('name' in args) {
    start = emptyGrid(args.size);
    name = args.name;
  } else {
    const entry = await mine(old);
    if (!entry) return issue('structure', NOT_MINE);
    const data = await window.allay.structures.read(old);
    if (!data) return { error: 'failed' };
    if (data.size[0] * data.size[1] * data.size[2] > MAX_SPEC_VOLUME) return { error: 'tooLarge' };
    name = entry.name;
    start = { size: data.size, palette: data.palette, blocks: Uint16Array.from(data.blocks) };
    if (args.size) start = resizeGrid(start, args.size);
  }
  const bad = await checkStates(args);
  if (bad.length > 0) return { issues: bad };
  const built = buildGrid(start, args.palette, args.steps ?? []);
  if ('issues' in built) return built;
  const { size, palette, blocks } = built.grid;
  const saved = await structureLibrary.saveAs({ name, size, palette, blocks, order: null, dataVersion: null, draft: true });
  if (!saved.ok) return { error: saved.error === 'too-large' ? 'tooLarge' : 'failed' };
  if (saved.structure.client === 'draft') structureMade(saved.structure.id);
  return { id: saved.structure.id, size, solid: saved.structure.solid };
}

export async function readStructure(id: string, { from, to }: z.infer<typeof GetStructureArgs>) {
  const entry = await mine(id);
  const data = entry && await window.allay.structures.read(id);
  if (!data) return issue('structure', NOT_MINE);
  const out = readGrid(data, from, to);
  return 'issues' in out ? { issues: out.issues! } : { name: entry.name, size: data.size, ...out.content };
}

export async function listStructures(doc: AnimationDoc | undefined) {
  const used = new Set(doc ? structureIdsIn(doc) : []);
  const { user } = await window.allay.structures.list();
  const listed = user.filter((s) => s.client !== undefined || used.has(s.id))
    .map((s) => ({ id: s.id, name: s.name.slice(0, 200), size: s.size, blocks: s.solid, editable: s.client !== undefined, used: used.has(s.id) }));
  const game = await Promise.all([...used].filter((id) => !id.startsWith('user:')).map(async (id) => {
    const info = await window.allay.structures.info(id).catch(() => null);
    return info ? [{ id, name: info.name.slice(0, 200), size: info.size, blocks: info.solid, editable: false, used: true }] : [];
  }));
  return [...game.flat(), ...listed.reverse()].sort((a, b) => Number(b.used) - Number(a.used)).slice(0, MAX_SPEC_LIST);
}

import { setImmediate } from 'node:timers/promises';
import { z } from 'zod';
import { dataId, definitionSchema, emptyId, JIGSAW_AXIS, limit, parseJigsawPiece, parsePool, parseProcessors, processorListSchema, planJigsaw, StructureError, vanillaId, vanillaStructurePath, type JigsawDefinition, type JigsawPiece, type JigsawPool, type Processors } from '@allay/assets';
import type { AssembleRequest, VanillaPools } from '../../shared/structures';
import { inflateStructureFile } from './structures';
import type { ZipArchive } from './zip';

const base = 'data/minecraft/worldgen/';
const definitions = `${base}structure/`;
const pools = `${base}template_pool/`;
const processors = `${base}processor_list/`;
const tags = 'data/minecraft/tags/block/';
export const JIGSAW_PREFIXES = [definitions, pools, processors, tags];
const MAX_JSON = 512 * 1024;
const MAX_NBT = 16 * 1024 * 1024;
const tagEntry = z.union([z.string().max(257), z.object({ id: z.string().max(257), required: z.boolean().optional() }).transform((v) => v.id)]);
const tagSchema = z.object({ values: z.array(tagEntry).max(4096) });
function pathOf(prefix: string, id: string) { return `${prefix}${vanillaId.parse(id).slice(10)}.json`; }
function readJson(bytes: Uint8Array): unknown { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown; }
async function read(jar: ZipArchive, path: string, max: number) {
  if (!jar.has(path)) return null;
  const bytes = await jar.read(path, max);
  return bytes ?? limit();
}

/** 每次调用绑定同一已授权原版层。只解析此次随机搜索真正用到的文件。 */
export class JigsawArchive {
  constructor(private readonly jar: ZipArchive, readonly version: string, readonly dataVersion: number | null) {}

  async list(): Promise<VanillaPools> {
    const structures: VanillaPools['structures'] = [];
    const entries = this.jar.list(definitions).filter((p) => p.endsWith('.json') && !p.slice(definitions.length).includes('/'));
    if (entries.length > 1024) limit();
    let total = 0;
    for (const path of entries.sort()) {
      const id = `minecraft:${path.slice(definitions.length,-5)}`;
      if (!vanillaId.safeParse(id).success) continue;
      const bytes = await read(this.jar, path, MAX_JSON);
      if (!bytes) continue;
      total += bytes.length;
      if (total > 8*1024*1024) limit();
      let raw: unknown;
      try { raw = readJson(bytes); } catch (error) {
        if (error instanceof SyntaxError || error instanceof TypeError) continue;
        throw error;
      }
      const parsed = definitionSchema.safeParse(raw);
      if (parsed.success && this.jar.has(pathOf(pools, parsed.data.start_pool))) structures.push({ id, startPool: parsed.data.start_pool, depth: parsed.data.size, distance: parsed.data.max_distance_from_center });
    }
    return { version: this.version, structures };
  }

  async assemble(request: AssembleRequest, current: () => boolean) {
    let files = 0;
    let totalBytes = 0;
    let totalCells = 0;
    const checkSource = () => {
      if (!current()) throw new Error('拼装期间原版基底已切换');
    };
    async function checked(jar: ZipArchive, path: string, max: number) {
      checkSource();
      if (++files > 4096) limit();
      const bytes = await read(jar, path, max);
      checkSource();
      totalBytes += bytes?.length ?? 0;
      if (totalBytes > 256*1024*1024) limit();
      return bytes;
    }
    const json = async (prefix: string, id: string) => {
      const bytes = await checked(this.jar, pathOf(prefix, id), MAX_JSON);
      return bytes && readJson(bytes);
    };
    let definition: JigsawDefinition | undefined;
    if ('structure' in request) {
      const raw = await json(definitions, request.structure);
      if (!raw) return null;
      definition = definitionSchema.parse(raw);
    }
    const startPool = 'startPool' in request ? request.startPool : definition!.start_pool;
    if (!this.jar.has(pathOf(pools, startPool))) return null;
    const data = { pools: new Map<string, JigsawPool>(), pieces: new Map<string, JigsawPiece>(), processors: new Map<string, Processors>(), tags: new Map<string, Set<string>>() };
    let tagMembers = 0;
    let tagVisits = 0;
    async function blockTag(id: string, ancestors: Set<string>): Promise<Set<string> | undefined> {
      const saved = data.tags.get(id);
      if (saved) return saved;
      if (ancestors.has(id)) throw new StructureError('corrupt', '方块标签循环');
      if (ancestors.size >= 32) limit();
      const raw = await json(tags, id);
      if (!raw) return undefined;
      ancestors.add(id);
      const result = new Set<string>();
      for (const entry of tagSchema.parse(raw).values) {
        if (entry.startsWith('#')) {
          const members = await blockTag(vanillaId.parse(entry.slice(1)), ancestors);
          tagVisits += members?.size ?? 0;
          if (tagVisits > 1_000_000) limit();
          for (const member of members ?? []) result.add(member);
        } else result.add(dataId.parse(entry));
        if (result.size > 8192) limit();
      }
      tagMembers += result.size;
      if (tagMembers > 250000) limit();
      ancestors.delete(id);
      data.tags.set(id, result);
      return result;
    }
    const plan = planJigsaw(data, {
      startPool,
      seed: String(request.seed),
      depth: request.depth ?? definition?.size ?? 7,
      maxSize: request.maxSize ?? JIGSAW_AXIS,
      distance: definition?.max_distance_from_center ?? 128,
      aliases: definition?.pool_aliases ?? [],
    });
    const missing = new Set<string>();
    let step = plan.next();
    while (!step.done) {
      if (step.value.kind === 'checkpoint') {
        await setImmediate();
        checkSource();
        step = plan.next();
        continue;
      }
      const { kind, id } = step.value;
      const key = `${kind}|${id}`;
      if (!missing.has(key)) {
        if (kind === 'pieces') {
          const path = vanillaStructurePath(id);
          const bytes = path && await checked(this.jar, path, MAX_NBT);
          if (bytes) {
            const inflated = inflateStructureFile(bytes, MAX_NBT);
            totalBytes += inflated.length;
            if (totalBytes > 256*1024*1024) limit();
            const piece = parseJigsawPiece(inflated);
            totalCells += piece.cells.length;
            if (totalCells > 1_500_000) limit();
            data.pieces.set(id, piece);
          }
        } else if (kind === 'tags') await blockTag(id, new Set());
        else if (kind === 'pools') {
          const raw = await json(pools, id);
          if (raw) data.pools.set(id, parsePool(raw));
        } else if (id !== emptyId) {
          const raw = await json(processors, id);
          if (raw) data.processors.set(id, parseProcessors(processorListSchema.parse(raw)));
        }
        if (!data[kind].has(id)) missing.add(key);
      }
      step = plan.next();
    }
    return { ...step.value, dataVersion: this.dataVersion ?? step.value.dataVersion };
  }
}

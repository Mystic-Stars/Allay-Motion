// 从存档导入一块区域（docs/structures.md 第 15 节）：打开存档、一块块取俯视图、检查选中的范围、存成用户结构。
// 同一时间只开一个存档；读取排队，一次一个区块，区块之间让出主进程。只读，不写用户的存档。
import { randomUUID } from 'node:crypto';
import { basename, extname } from 'node:path';
import { BIOME_PRESETS, biomePreset, biomeSize, boxSize, ChunkError, chunkSurface, readLevelInfo, readWorldChunk, StructureError, WorldBoxReader, type StructureData, type WorldChunk } from '@allay/assets';
import { overLimit, TILE_BLOCKS, TILE_CHUNKS, type BadChunk, type ImportWorldResult, type InspectWorldResult, type OpenWorldResult, type WorldBoxRequest, type WorldSummary, type WorldTile, type WorldTileRequest } from '../../shared/worlds';
import type { UserStructureStore } from './structures';
import { WorldError, WorldSource, type FoundDimension } from './world-source';

interface Session {
  id: string;
  source: WorldSource;
  closed: boolean;
  /** 上次检查的结果：确认导入时不用再读一遍 */
  last: { key: string; data: StructureData } | null;
}

class Closed extends Error {}
const breathe = (): Promise<void> => new Promise((done) => setImmediate(done));
/** 统一色板只在写出时覆盖，切换色板不用重读区块。 */
const selectionKey = ({ world, save, dimension, min, max }: WorldBoxRequest) => JSON.stringify([world, save, dimension, min, max]);

export class WorldService {
  private session: Session | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly store: Pick<UserStructureStore, 'importData'>) {}

  private enqueue<T>(run: () => Promise<T>): Promise<T> {
    const next = this.queue.then(run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  async open(path: string): Promise<OpenWorldResult> {
    await this.close();
    let source: WorldSource;
    try {
      source = await WorldSource.open(path);
    } catch (err) {
      return { ok: false, error: err instanceof WorldError ? err.reason : 'damaged' };
    }
    const saves = [];
    for (const save of source.saves) {
      const level = await source.level(save);
      let info: ReturnType<typeof readLevelInfo> = { name: null, version: null, spawn: null };
      try {
        if (level) info = readLevelInfo(level);
      } catch {
        // level.dat 坏了不影响读方块
      }
      saves.push({ ...info, name: info.name || basename(save.root) || basename(path, extname(path)), dimensions: save.dimensions.map((d) => ({ id: d.id, regions: d.regions })) });
    }
    // 读 level.dat 的时候又开了一个：后开的算数
    await this.close();
    this.session = { id: randomUUID(), source, closed: false, last: null };
    return { ok: true, world: this.session.id, name: basename(path).slice(0, 200), saves };
  }

  async close(id?: string): Promise<void> {
    const s = this.session;
    if (!s || (id !== undefined && s.id !== id)) return;
    this.session = null;
    s.closed = true;
    // 正在读的那个区块读完再关文件
    await this.enqueue(() => s.source.close());
  }

  private at(req: { world: string; save: number; dimension: number }): { session: Session; dimension: FoundDimension } {
    const session = this.session;
    const dimension = session?.id === req.world ? session.source.saves[req.save]?.dimensions[req.dimension] : undefined;
    if (!session || !dimension) throw new Closed();
    return { session, dimension };
  }

  /** 逐个区块读；坏的记下来，不影响别的 */
  private async each(session: Session, dimension: FoundDimension, from: [number, number], to: [number, number], y: [number, number], use: (chunk: WorldChunk) => void): Promise<{ bad: BadChunk[]; missing: number }> {
    const bad: BadChunk[] = [];
    let missing = 0;
    // 按区域走：一个区域的读完再换下一个，zip 里的区域不用反复解压
    for (let rz = from[1] >> 5; rz <= to[1] >> 5; rz++)
      for (let rx = from[0] >> 5; rx <= to[0] >> 5; rx++)
        for (let z = Math.max(from[1], rz * 32); z <= Math.min(to[1], rz * 32 + 31); z++)
          for (let x = Math.max(from[0], rx * 32); x <= Math.min(to[0], rx * 32 + 31); x++) {
            if (session.closed) throw new Closed();
            try {
              const bytes = await session.source.chunk(dimension, x, z);
              if (bytes) use(readWorldChunk(bytes, x, z, y[0], y[1]));
              else missing++;
            } catch (err) {
              if (!(err instanceof ChunkError)) throw err;
              bad.push({ x, z, reason: err.reason });
            }
            await breathe();
          }
    return { bad, missing };
  }

  /** 存档已经关了为 null */
  tile(req: WorldTileRequest): Promise<WorldTile | null> {
    return this.enqueue(async () => {
      const { session, dimension } = this.at(req);
      const names: string[] = [];
      const index = new Map<string, number>();
      const cells = new Uint16Array(TILE_BLOCKS * TILE_BLOCKS);
      const heights = new Int16Array(TILE_BLOCKS * TILE_BLOCKS);
      let climates: Uint8Array | undefined;
      const cx = req.x * TILE_CHUNKS;
      const cz = req.z * TILE_CHUNKS;
      const { bad } = await this.each(session, dimension, [cx, cz], [cx + TILE_CHUNKS - 1, cz + TILE_CHUNKS - 1], [req.minY, req.maxY], (chunk) =>
        chunkSurface(chunk, req.minY, req.maxY, (x, z, y, name, biome) => {
          let i = index.get(name);
          if (i === undefined) {
            names.push(name);
            index.set(name, (i = names.length));
          }
          const o = ((chunk.z - cz) * 16 + z) * TILE_BLOCKS + (chunk.x - cx) * 16 + x;
          cells[o] = i;
          heights[o] = y;
          const preset = biome && biomePreset(biome);
          if (preset && preset !== 'plains') {
            climates ??= new Uint8Array(cells.length);
            climates[o] = BIOME_PRESETS.indexOf(preset) + 1;
          }
        }),
      );
      return { names, cells, heights, bad, ...(climates && { climates }) };
    }).catch((err: unknown) => {
      if (err instanceof Closed) return null;
      throw err;
    });
  }

  private async read(req: WorldBoxRequest): Promise<WorldSummary> {
    const { session, dimension } = this.at(req);
    session.last = null;
    const reader = new WorldBoxReader({ min: req.min, max: req.max });
    const from: [number, number] = [req.min[0] >> 4, req.min[2] >> 4];
    const to: [number, number] = [req.max[0] >> 4, req.max[2] >> 4];
    const { bad, missing } = await this.each(session, dimension, from, to, [req.min[1], req.max[1]], (chunk) => reader.add(chunk));
    const { data, counts, hidden, biomes } = reader.finish('world');
    session.last = { key: selectionKey(req), data };
    return {
      ok: true,
      size: data.size,
      solid: data.stats.solid,
      biomes,
      states: data.palette.slice(1).map((state, i) => ({ state, count: counts[i + 1]! })),
      hidden: hidden.map(([name, count]) => ({ name, count })),
      unknown: data.stats.unknown ?? 0,
      blockEntities: data.blockEntities?.length ?? 0,
      missing,
      chunks: (to[0] - from[0] + 1) * (to[1] - from[1] + 1),
      bad,
    };
  }

  private failure(err: unknown): { ok: false; error: 'too-large' | 'closed' | 'failed' } {
    return { ok: false, error: err instanceof Closed ? 'closed' : err instanceof StructureError && err.reason === 'too-large' ? 'too-large' : 'failed' };
  }

  async inspect(req: WorldBoxRequest): Promise<InspectWorldResult> {
    if (overLimit(boxSize(req))) return { ok: false, error: 'too-large' };
    return this.enqueue(() => this.read(req)).catch((err: unknown) => this.failure(err));
  }

  /** 把刚检查过的那块存进结构库；中间换过范围就重新读 */
  async import(req: WorldBoxRequest, name: string): Promise<ImportWorldResult> {
    if (overLimit(boxSize(req))) return { ok: false, error: 'too-large' };
    try {
      const data = await this.enqueue(async () => {
        const { session } = this.at(req);
        if (session.last?.key !== selectionKey(req)) await this.read(req);
        return session.last!.data;
      });
      let output = data;
      if (req.tint) {
        const offset: [number, number, number] = [0, 0, 0];
        const [x, y, z] = biomeSize(data.size, offset);
        output = { ...data, biomes: { offset, palette: [`minecraft:${req.tint}`], cells: new Uint8Array(x * y * z).fill(1) } };
      }
      const r = await this.store.importData(output, name);
      if ('ok' in r && r.ok) return r;
      return { ok: false, error: 'ok' in r && r.error === 'too-large' ? 'too-large' : 'failed' };
    } catch (err) {
      return this.failure(err);
    }
  }
}

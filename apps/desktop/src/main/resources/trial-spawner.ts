import { dataId, vanillaId } from '@allay/assets';
import { z } from 'zod';
import type { ZipArchive } from './zip';

export const TRIAL_SPAWNER_PREFIX = 'data/minecraft/trial_spawner/';
const MAX_FILES = 1024;
const MAX_BYTES = 128 * 1024;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024;
const configSchema = z.object({
  spawn_potentials: z.array(z.object({
    data: z.object({ entity: z.object({ id: dataId.pipe(z.string().max(256)) }) }),
    weight: z.int32().positive().default(1),
  })).min(1).max(256),
});

/** 只保留展示用的生物 ID。权重相等时保留先出现的候选。 */
export async function readTrialSpawnerConfigs(jar: Pick<ZipArchive, 'list' | 'read'>): Promise<ReadonlyMap<string, string>> {
  const configs = new Map<string, string>();
  const paths = jar.list(TRIAL_SPAWNER_PREFIX).filter(path => path.endsWith('.json'));
  if (paths.length > MAX_FILES) return configs;
  let totalBytes = 0;
  for (const path of paths) {
    const id = vanillaId.safeParse('minecraft:' + path.slice(TRIAL_SPAWNER_PREFIX.length, -5));
    if (!id.success) continue;
    const bytes = await jar.read(path, MAX_BYTES).catch(() => null);
    if (!bytes) continue;
    totalBytes += bytes.byteLength;
    if (totalBytes > MAX_TOTAL_BYTES) return new Map();
    let raw: unknown;
    try { raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { continue; }
    const parsed = configSchema.safeParse(raw);
    if (!parsed.success) continue;
    const best = parsed.data.spawn_potentials.reduce((first, candidate) => candidate.weight > first.weight ? candidate : first);
    configs.set(id.data, best.data.entity.id);
  }
  return configs;
}

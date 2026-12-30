// 不把原版、资源包、模组及其路径写进工程包。只在用户要求打包或检查包时读本机已授权来源。
import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import type { ResourceLayer } from '@allay/assets';
import type { LayerInfo } from '../../shared/resources';
import { sanitizeFileName } from '../../shared/export';
import type { ArchiveStack } from '../../shared/project-archive';
import { inspectSource, sha256 } from '../project/archive-format';

const MAX_STACK_SOURCE = 8 * 1024 ** 3;
type Source = { file: string | null; index?: string | null } | { folder?: ResourceLayer };

export function archiveName(name: string): string {
  return sanitizeFileName(basename(name.replaceAll('\\', '/')).replace(/[\p{Cc}\p{Cf}]/gu, ''));
}

async function fingerprint(source: Source): Promise<string | null> {
  if ('file' in source) {
    if (!source.file) return null;
    const media = await inspectSource({ path: source.file }, MAX_STACK_SOURCE);
    if (source.index === undefined) return media.hash;
    const index = source.index && await inspectSource({ path: source.index }, 16 * 1024 ** 2);
    return sha256(JSON.stringify([media.hash, index || null]));
  }
  const { folder } = source;
  if (!folder) return null;
  const hash = createHash('sha256');
  let total = 0;
  for (const name of folder.list('').sort()) {
    if (name !== 'pack.mcmeta' && !name.startsWith('assets/')) continue;
    const bytes = await folder.read(name);
    if (!bytes || (total += bytes.byteLength) > MAX_STACK_SOURCE) return null;
    hash.update(JSON.stringify([name, bytes.byteLength])).update(bytes);
  }
  return hash.digest('hex');
}

export async function fingerprintStack(layers: readonly LayerInfo[], source: (id: string) => Source): Promise<ArchiveStack[]> {
  const stack: ArchiveStack[] = [];
  for (const layer of layers) {
    if (!layer.enabled || layer.kind === 'builtin' || layer.source === 'imported') continue;
    const version = layer.kind === 'vanilla' ? layer.gameVersion ?? layer.name
      : layer.formats ? [layer.formats.min, layer.formats.max].join('–') : String(layer.packFormat ?? '');
    stack.push({
      kind: layer.kind, name: archiveName(layer.name), version: version ? archiveName(version) : '',
      hash: await fingerprint(source(layer.id)).catch(() => null),
    });
  }
  return stack;
}

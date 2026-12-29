import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { ProjectData } from '../../shared/project';
import { collectProjectMedia, type ProjectMediaHint } from '../../shared/project-media';
import { MAX_SOUND_FILE_BYTES } from '../../shared/sound-file';
import { importedRoot, readImportedNames } from '../resources/imported-sounds';
import type { UserModelStore } from '../resources/models';
import { readBounded } from '../resources/png-file';

const soundId = /^allay_user:imported\.([a-z0-9_]{1,64})$/;
const safeName = (name: string) => name.replace(/[\\/]/g, '_').slice(0, 200);

/** 模型是随机编号，导入音效的编号来自文件名。换机需要同时比对真实内容。 */
export async function libraryHints(userData: string, models: UserModelStore | undefined, data: ProjectData): Promise<ProjectMediaHint[]> {
  const refs = collectProjectMedia(data);
  const hints: ProjectMediaHint[] = [];
  const old = new Map(data.mediaHints?.map((h) => [h.kind + ':' + h.id, h]));
  const list = models && refs.some((r) => r.kind === 'model' && !old.has('model:' + r.id)) ? await models.list().catch(() => []) : [];
  const byId = new Map(list.map((m) => [m.id, m]));
  const dir = importedRoot(userData);
  const names = refs.some((r) => r.kind === 'sound' && soundId.test(r.id) && !old.has('sound:' + r.id)) ? await readImportedNames(dir) : {};
  for (const { kind, id } of refs) {
    if (kind !== 'model' && kind !== 'sound') continue;
    const previous = old.get(kind + ':' + id);
    if (previous) {
      // 离线或被替换时不能把原摘要改写成别的内容，否则重新打开就看不出不同。
      hints.push(previous);
    } else if (kind === 'model') {
      const info = byId.get(id);
      if (info) hints.push({ kind, id, name: safeName(info.name), hash: info.hash });
    } else {
      const slug = soundId.exec(id)?.[1];
      if (!slug || !Object.hasOwn(names, slug)) continue;
      for (const extension of ['.ogg', '.wav']) {
        const bytes = await readBounded(join(dir, 'assets', 'allay_user', 'sounds', 'imported', slug + extension), MAX_SOUND_FILE_BYTES).catch(() => null);
        if (!bytes) continue;
        hints.push({ kind, id, name: safeName(names[slug]!), hash: createHash('sha256').update(bytes).digest('hex') });
        break;
      }
    }
  }
  return hints.slice(0, 2048);
}

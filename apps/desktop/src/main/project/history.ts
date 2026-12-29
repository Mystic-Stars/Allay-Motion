import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { MAX_PROJECT_BYTES, ProjectFileSchema, ProjectVersionSchema, projectKind, type ProjectVersion } from '../../shared/project';
import { replaceByRename } from '../atomic-write';

// 只为用户已选中的工程取历史，不接受来自页面的文件名或目录。
const VERSION = /^(\d{13})-([a-f0-9]{64})-(template|cover|animation)-([a-f0-9-]{36})\.json$/;
const MAX_VERSIONS = 10;
const TOTAL_BYTES = 256 * 1024 * 1024;
const pathKey = (file: string) => createHash('sha256').update(resolve(file)).digest('hex');

export class ProjectHistory {
  private readonly dir: string;
  constructor(userData: string) {
    this.dir = join(userData, 'project-history');
  }

  private async entries() {
    const names = await readdir(this.dir).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return [];
    });
    const items = [];
    for (const name of names.sort().reverse()) {
      const match = VERSION.exec(name);
      if (!match) continue;
      const path = join(this.dir, name);
      const info = await lstat(path).catch(() => null);
      if (!info?.isFile() || info.size > MAX_PROJECT_BYTES) continue;
      const result = ProjectVersionSchema.safeParse({
        id: match[4], kind: match[3], bytes: info.size,
        savedAt: new Date(Number(match[1])).toISOString(),
      });
      if (result.success) items.push({ path, key: match[2]!, entry: result.data });
    }
    return items;
  }

  async list(file: string): Promise<ProjectVersion[]> {
    const key = pathKey(file);
    return (await this.entries()).filter((x) => x.key === key).map((x) => x.entry);
  }

  async read(file: string, id: string): Promise<unknown> {
    const key = pathKey(file);
    const found = (await this.entries()).find((x) => x.key === key && x.entry.id === id);
    return found ? JSON.parse(await readFile(found.path, 'utf8')) : null;
  }

  /** 先把完整旧文件落盘，再允许主文件被替换。损坏、过大或读不到的原文件也不可静默覆盖。 */
  async backup(file: string, next: string): Promise<void> {
    const info = await lstat(file).catch((error: NodeJS.ErrnoException) => {
      // 上级不是目录时不存在可覆盖的原件；交由正常写入流程给出“无法写入”。
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
      return null;
    });
    if (!info || (info.isFile() && info.size === 0)) return;
    if (!info.isFile() || info.size > MAX_PROJECT_BYTES) throw new Error('invalid original project');
    const old = await readFile(file);
    if (old.equals(Buffer.from(next))) return;
    const parsed = ProjectFileSchema.parse(JSON.parse(old.toString('utf8')));
    const key = pathKey(file);
    const existing = await this.entries();
    const latest = existing.find((x) => x.key === key);
    if (latest && latest.entry.bytes === old.byteLength && old.equals(await readFile(latest.path))) return;
    const at = Math.max(Date.now(), existing[0] ? Date.parse(existing[0].entry.savedAt) + 1 : 0);
    const name = [at, key, projectKind(parsed), randomUUID()].join('-');
    await mkdir(this.dir, { recursive: true });
    const tmp = join(this.dir, name + '.tmp');
    try {
      await writeFile(tmp, old, { flag: 'wx', flush: true });
      await replaceByRename(tmp, join(this.dir, name + '.json'));
    } finally {
      await rm(tmp, { force: true }).catch(() => undefined);
    }
    let versions = 1;
    let used = old.byteLength;
    for (const item of existing) {
      if ((item.key === key && ++versions > MAX_VERSIONS) || used + item.entry.bytes > TOTAL_BYTES) {
        await rm(item.path, { force: true }).catch(() => undefined);
      } else used += item.entry.bytes;
    }
  }
}

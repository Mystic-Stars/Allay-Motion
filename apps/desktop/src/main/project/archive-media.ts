// 清单中的媒体只通过库接口或已有图片授权读取。导入不接受路径、目标 ID、信任标志或可执行模板。
import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { parseBdf } from '@allay/assets';
import type { ProjectMediaHint, ProjectMediaRef, ProjectMediaReplacement } from '../../shared/project-media';
import type { ArchiveReport } from '../../shared/project-archive';
import type { FileGrants } from '../file-grants';
import { archiveName } from '../resources/archive-stack';
import { sniffFontFormat, type UserFontStore } from '../resources/fonts';
import { importedRoot, readImportedNames } from '../resources/imported-sounds';
import { inspectModelFile, type UserModelStore } from '../resources/models';
import { inspectPng, readBounded } from '../resources/png-file';
import type { ResourceService } from '../resources/service';
import type { UserSkinStore } from '../resources/skins';
import { decodeStructureFile, type UserStructureStore } from '../resources/structures';
import type { UserVideoStore } from '../resources/videos';
import { ordinaryImage, type ProjectImageLinks } from './image-links';
import { ArchiveFailure, canBundle, FILE_LIMITS, inspectSource, sha256, VANILLA_SKIN_HASH, type ArchiveEntry, type ArchiveSource } from './archive-format';

export interface ArchiveLibraries {
  userDataDir: string;
  grants: FileGrants;
  images: ProjectImageLinks;
  models: UserModelStore;
  structures: UserStructureStore;
  fonts: UserFontStore;
  videos: UserVideoStore;
  skins: UserSkinStore;
  resources: Pick<ResourceService, 'archiveStack' | 'importSounds' | 'removeImportedSound'>;
}
type Key = Pick<ArchiveEntry, 'kind' | 'id'>;
export type MediaState = ArchiveReport['media'][number]['state'];
type Candidate = { source: ArchiveSource; name: string; format: string; inventory?: ArchiveEntry['inventory'] };
export type MediaRecord = { entry: ArchiveEntry; state: MediaState; viaStructures?: number[] };

function imageType(bytes: Buffer) {
  if (bytes.length < 12) return null;
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'png';
  if (bytes.readUIntBE(0, 3) === 0xffd8ff && bytes.readUInt16BE(bytes.length - 2) === 0xffd9) return 'jpg';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' && bytes.readUInt32LE(4) + 8 === bytes.length) return 'webp';
  return null;
}
function soundType(bytes: Buffer) {
  if (bytes.length >= 27 && bytes.toString('ascii', 0, 4) === 'OggS' && bytes[4] === 0) return 'ogg';
  if (bytes.length >= 44 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WAVE') return 'wav';
  return null;
}

/** 某些模型编辑器会保留作者电脑上的贴图和导出路径。只留依赖，不能默默改写或泄露原文件。 */
function hasLocalPaths(value: unknown, depth = 0): boolean {
  if (depth > 100) return true;
  if (typeof value === 'string') return /^(?:file:|[a-z]:[\\/]|[\\/])/i.test(value.trimStart());
  return !!value && typeof value === 'object' && Object.values(value).some((v) => hasLocalPaths(v, depth + 1));
}

async function verifyMedia(entry: ArchiveEntry, path: string): Promise<void> {
  if (entry.kind === 'video') return; // 视频库导入前用受限的 ffprobe 检查完整文件
  const bytes = await readBounded(path, entry.bytes);
  if (!bytes || bytes.length !== entry.bytes || sha256(bytes) !== entry.hash) throw new ArchiveFailure('corrupt');
  switch (entry.kind) {
    case 'model':
      if (hasLocalPaths(JSON.parse(bytes.toString('utf8')))) throw new ArchiveFailure('denied');
      if ((await inspectModelFile(bytes)).images.some((png) => sha256(png) === VANILLA_SKIN_HASH)) throw new ArchiveFailure('denied');
      return;
    case 'image':
      if (imageType(bytes) !== entry.format) break;
      if (entry.format === 'png' && typeof await inspectPng(bytes, (w, h) => w * h <= 16 * 1024 ** 2) === 'string') break;
      return;
    case 'skin':
      if (typeof await inspectPng(bytes, (w, h) => w === 64 && (h === 64 || h === 32)) === 'string') break;
      return;
    case 'font':
      if (sniffFontFormat(bytes, '.' + entry.format) !== entry.format) break;
      if (entry.format === 'bdf') parseBdf(bytes.toString('utf8'));
      return;
    case 'sound':
      if (soundType(bytes) !== entry.format) break;
      return;
    case 'structure':
      if (decodeStructureFile(bytes, entry).format !== entry.format) break;
      return;
  }
  throw new ArchiveFailure('media');
}

const fallbackHash = ({ kind, id }: Key): string | null => {
  if ((kind === 'skin' || kind === 'video' || kind === 'shader') && /^[0-9a-f]{64}$/.test(id)) return id;
  if (kind === 'texture') return /^user-texture:([0-9a-f]{64})$/.exec(id)?.[1] ?? null;
  return null;
};
const fileLimit = (kind: Key['kind']) => FILE_LIMITS[kind as keyof typeof FILE_LIMITS];
const alias = (hash: string) => 'am_' + hash.slice(0, 32);
async function exists(path: string) {
  return lstat(path).then(() => true, (err: NodeJS.ErrnoException) => err.code !== 'ENOENT');
}

export class ArchiveMedia {
  private sounds?: Promise<Record<string, string>>;
  private soundSizes?: Promise<Map<number, string[]>>;
  private soundDigests = new Map<string, string>();
  private models?: ReturnType<UserModelStore['list']>;
  private skins?: ReturnType<UserSkinStore['list']>;
  constructor(private readonly lib: ArchiveLibraries) {}

  private async soundIdsBySize() {
    const root = importedRoot(this.lib.userDataDir);
    const names = await (this.sounds ??= readImportedNames(root));
    const sizes = new Map<number, string[]>();
    for (const slug of Object.keys(names).slice(0, 500)) {
      for (const ext of ['ogg', 'wav']) {
        const file = join(root, 'assets', 'allay_user', 'sounds', 'imported', slug + '.' + ext);
        const info = await lstat(file).catch(() => null);
        if (!info?.isFile() || !info.size || info.size > FILE_LIMITS.sound) continue;
        const ids = sizes.get(info.size) ?? [];
        ids.push('allay_user:imported.' + slug);
        sizes.set(info.size, ids);
        break;
      }
    }
    return sizes;
  }

  /** 每次准备、写出、确认导入都重新检查，不从资源栈读取同名的外部文件。 */
  async source(ref: Key): Promise<Candidate | null> {
    if (!canBundle(ref)) return null;
    const { id, kind } = ref;
    switch (kind) {
      case 'image': {
        const path = this.lib.grants.resolve(id.slice(5));
        if (!path || !(await ordinaryImage(path))) return null;
        const bytes = await readBounded(path, FILE_LIMITS.image);
        const format = bytes && imageType(bytes);
        return bytes && format ? { source: { bytes }, name: basename(path), format } : null;
      }
      case 'model': {
        const bytes = await this.lib.models.read(id);
        const info = (await (this.models ??= this.lib.models.list())).find((m) => m.id === id);
        if (!bytes || !info) return null;
        return { source: { bytes }, name: info.name, format: 'bbmodel' };
      }
      case 'skin': {
        const bytes = await this.lib.skins.read(id);
        const info = (await (this.skins ??= this.lib.skins.list())).find((m) => m.id === id);
        return bytes && info ? { source: { bytes }, name: info.name, format: 'png' } : null;
      }
      case 'structure': {
        const raw = await this.lib.structures.readRaw(id);
        if (!raw) return null;
        return { source: { bytes: raw.bytes }, name: raw.info.name, format: raw.info.format, inventory: raw.info.inventory };
      }
      case 'sound': {
        const root = importedRoot(this.lib.userDataDir);
        const names = await (this.sounds ??= readImportedNames(root));
        const slug = id.slice(id.lastIndexOf('.') + 1);
        if (!Object.hasOwn(names, slug)) return null;
        for (const format of ['ogg', 'wav']) {
          const file = join(root, 'assets', 'allay_user', 'sounds', 'imported', slug + '.' + format);
          if (!(await lstat(file).catch(() => null))?.isFile()) continue;
          const bytes = await readBounded(file, FILE_LIMITS.sound);
          if (bytes && soundType(bytes) === format) return { source: { bytes }, name: names[slug]!, format };
        }
        return null;
      }
      case 'font':
      case 'video': {
        const item = await (kind === 'video' ? this.lib.videos : this.lib.fonts).archiveSource(id);
        return item && (await lstat(item.path)).isFile() ? { source: { path: item.path }, name: item.name, format: item.format } : null;
      }
      default: return null;
    }
  }

  async describe(ref: ProjectMediaRef, hint?: ProjectMediaHint): Promise<MediaRecord> {
    const { kind, id } = ref;
    const entry: ArchiveEntry = {
      kind, id, name: archiveName(hint?.name || ref.uses[0]?.label || kind), included: false,
      hash: hint?.hash ?? fallbackHash(ref), bytes: 0, format: null,
    };
    if (!canBundle(ref)) return { entry, state: 'external' };
    if (kind === 'image') {
      const image = (await this.lib.images.inspect([id]))[0];
      if (image?.name) entry.name = archiveName(image.name);
      if (image?.hash) entry.hash = image.hash;
    }
    const file = await this.source(ref).catch(() => null);
    if (!file) return { entry, state: 'missing' };
    const current = await inspectSource(file.source, fileLimit(kind));
    if ((entry.hash && entry.hash !== current.hash) ||
      ((kind === 'font' || kind === 'structure') && current.hash.slice(0, 32) !== id.slice(5))) return { entry, state: 'changed' };
    entry.name = archiveName(file.name);
    entry.hash = current.hash;
    if (entry.hash === VANILLA_SKIN_HASH) return { entry, state: 'external' };
    if (kind === 'model' && 'bytes' in file.source) {
      const raw = Buffer.from(file.source.bytes);
      if (hasLocalPaths(JSON.parse(raw.toString('utf8'))) || (await inspectModelFile(raw)).images.some((png) => sha256(png) === VANILLA_SKIN_HASH)) {
        return { entry, state: 'external' };
      }
    }
    if (kind === 'image' && file.format === 'png' && 'bytes' in file.source) {
      const valid = await inspectPng(Buffer.from(file.source.bytes), (w, h) => w * h <= 16 * 1024 ** 2);
      if (typeof valid === 'string') return { entry, state: 'changed' };
    }
    Object.assign(entry, { bytes: current.bytes, format: file.format, inventory: file.inventory });
    return { entry, state: 'select' };
  }

  private imagePath(e: ArchiveEntry): string | null {
    if (!e.hash || !e.format || !['png', 'jpg', 'webp'].includes(e.format)) return null;
    return join(this.lib.userDataDir, 'project-media', e.hash + '.' + e.format);
  }

  /** 包内的图片 UUID 从不向本机 FileGrants 查询。按摘要找之前已导入过的那张。 */
  async find(e: ArchiveEntry): Promise<{ state: MediaState; id?: string }> {
    if (!canBundle(e)) return { state: 'external' };
    if (e.kind === 'image') {
      const path = this.imagePath(e);
      if (path && await ordinaryImage(path)) {
        const file = await inspectSource({ path }, FILE_LIMITS.image);
        if (file.hash === e.hash) return { state: 'local' };
        throw new ArchiveFailure('conflict');
      }
      if (path && e.included && await exists(path)) throw new ArchiveFailure('conflict');
      return { state: e.included ? 'included' : 'missing' };
    }
    const candidates = [e.id];
    if (e.kind === 'model' && e.hash) {
      const list = await (this.models ??= this.lib.models.list());
      for (const model of list) if (model.hash === e.hash && model.id !== e.id) candidates.push(model.id);
    }
    if (e.kind === 'sound' && e.hash) {
      const ids = await (this.soundSizes ??= this.soundIdsBySize());
      for (const id of ids.get(e.bytes) ?? []) if (id !== e.id) candidates.push(id);
      for (const [id, hash] of this.soundDigests) if (hash === e.hash) return { state: 'local', id };
    }
    let changed = false;
    for (const id of candidates) {
      if (e.kind === 'sound' && this.soundDigests.has(id)) {
        if (id === e.id) changed = true;
        continue;
      }
      const local = await this.source({ kind: e.kind, id }).catch(() => null);
      if (!local) continue;
      const { hash } = await inspectSource(local.source, fileLimit(e.kind));
      if (e.kind === 'sound') this.soundDigests.set(id, hash);
      if (e.hash ? hash === e.hash : (e.kind === 'font' || e.kind === 'structure') && hash.slice(0, 32) === e.id.slice(5)) {
        return { state: 'local', id };
      }
      if (id === e.id) changed = true;
    }
    // 内容寻址条目的编号不能改。已有损坏或未登记的同名文件时不调用常规导入的修复/覆盖逻辑。
    if (e.included && e.kind !== 'sound' && e.kind !== 'model') {
      const slot = e.kind === 'skin' || e.kind === 'video'
        ? join(this.lib.userDataDir, e.kind + 's', e.id)
        : join(this.lib.userDataDir, e.kind + 's', e.id.slice(5) + '.' + e.format);
      if (changed || await exists(slot)) throw new ArchiveFailure('conflict');
    }
    return { state: e.included ? 'included' : changed ? 'changed' : 'missing' };
  }

  private async install(e: ArchiveEntry, path: string, undo: Array<() => Promise<unknown>>): Promise<string> {
    const { models, skins, videos, structures, resources, fonts, grants } = this.lib;
    switch (e.kind) {
      case 'model': {
        const bytes = await readBounded(path, e.bytes);
        if (!bytes) break;
        const before = await models.list();
        const result = await models.save(e.name, bytes);
        if (!('model' in result)) break;
        const id = result.model.id;
        if (!before.some((m) => m.id === id)) undo.push(() => models.remove(id));
        if (result.model.hash !== e.hash) break;
        this.models = undefined;
        return id;
      }
      case 'image': {
        const target = this.imagePath(e);
        if (!target) break;
        await mkdir(join(this.lib.userDataDir, 'project-media'), { recursive: true });
        if (!(await lstat(join(this.lib.userDataDir, 'project-media'))).isDirectory()) throw new ArchiveFailure('conflict');
        await copyFile(path, target, constants.COPYFILE_EXCL);
        undo.push(() => rm(target, { force: true }));
        return 'file:' + grants.grant(target);
      }
      case 'skin': {
        const bytes = await readBounded(path, e.bytes);
        if (!bytes) break;
        const result = await skins.save(e.name, bytes);
        if (!('skin' in result) || result.skin.id !== e.id) break;
        undo.push(() => skins.remove(e.id));
        this.skins = undefined;
        return e.id;
      }
      case 'video': {
        const result = await videos.importFile(path, e.name);
        if (!('video' in result) || result.video.id !== e.id) break;
        undo.push(() => videos.remove(e.id));
        return e.id;
      }
      case 'structure': {
        const result = await structures.importFile(path, { name: e.name, inventory: e.inventory });
        if (!('structure' in result) || result.structure.id !== e.id) break;
        undo.push(() => structures.remove(e.id));
        return e.id;
      }
      case 'sound': {
        const result = await resources.importSounds([path], e.name);
        const id = 'ids' in result && result.ids[0];
        if (!id) break;
        undo.push(() => resources.removeImportedSound(id));
        if (e.hash) this.soundDigests.set(id, e.hash);
        this.sounds = undefined;
        return id;
      }
      case 'font': {
        const result = await fonts.importFile(path, e.name);
        if (!result.ok || result.font.id !== e.id) break;
        undo.push(() => fonts.remove(e.id));
        return e.id;
      }
    }
    throw new ArchiveFailure('media');
  }

  /** 先查完整性和格式，再入库；需要外部工具验证的视频最先导入。失败只撤回这次新增的条目。 */
  async restore(media: readonly ArchiveEntry[], stage: (index: number, e: ArchiveEntry) => string | null,
    finalize: (changes: ProjectMediaReplacement[]) => Promise<void>): Promise<number> {
    const undo: Array<() => Promise<unknown>> = [];
    const changes: ProjectMediaReplacement[] = [];
    const items = [...media.entries()].filter(([, e]) => canBundle(e));
    try {
      for (const [index, e] of items) {
        const source = e.included && stage(index, e);
        if (source) await verifyMedia(e, source);
      }
      items.sort((a, b) => Number(b[1].kind === 'video') - Number(a[1].kind === 'video'));
      const images = new Map<string, string>();
      for (const [index, e] of items) {
        let nextId = e.kind === 'image' && e.hash ? images.get(e.hash) : undefined;
        if (!nextId) {
          const match = await this.find(e);
          if (match.state === 'local') {
            nextId = e.kind === 'image' ? 'file:' + this.lib.grants.grant(this.imagePath(e)!) : match.id;
          } else if (e.included) {
            const source = stage(index, e);
            if (!source) throw new ArchiveFailure('changed');
            nextId = await this.install(e, source, undo);
          } else if (e.kind === 'image') {
            const { ref } = await this.lib.images.restore(e.name, e.hash ? { hash: e.hash } : undefined);
            nextId = 'file:' + ref;
          }
          if (e.kind === 'image' && e.hash && nextId && (match.state === 'local' || e.included)) images.set(e.hash, nextId);
        }
        if (nextId && nextId !== e.id) changes.push({ kind: e.kind, id: e.id, nextId });
      }
      await finalize(changes);
      return undo.length;
    } catch (error) {
      let cleanupFailed = false;
      for (const rollback of undo.reverse()) {
        try {
          if (await rollback() === false) cleanupFailed = true;
        } catch { cleanupFailed = true; }
      }
      if (cleanupFailed) throw new ArchiveFailure('rollback', { cause: error });
      throw error instanceof ArchiveFailure ? error : new ArchiveFailure('media');
    }
  }
}

/** 只拼接已校验的哈希、序号和白名单扩展名。不要把清单里的显示名当作路径。 */
export function stagedFile(dir: string, index: number, e: ArchiveEntry): string {
  return join(dir, (e.kind === 'sound' ? alias(e.hash!) + '_' : 'media-') + index + '.' + e.format);
}

import { createHash, randomBytes } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { FILE_REF_RE, isResourceId, SkinIdSchema } from '@allay/template-sdk';
import { z } from 'zod';
import {
  ChannelStyleId, ChannelStyleSchema, MAX_CHANNEL_STYLES, SaveChannelStyleSchema,
  type ChannelStyleEntry, type ChannelStyleSummary, type SaveChannelStyle,
} from '../../shared/channel-styles';
import { MAX_BATCH } from '../../shared/export-queue';
import type { PickedFile } from '../../shared/ipc-contract';
import type { FileGrants } from '../file-grants';
import { ordinaryImage } from '../project/image-links';
import { readBounded } from '../resources/png-file';
import type { UserSkinStore } from '../resources/skins';
import { jsonText, writeJsonAtomic } from '../settings-store';
import { PresetImages } from './preset-images';
import { imageExtension, readImageFile } from './service';

// 磁盘文件不能指向本机路径或本次运行的 file: 引用。图片副本与普通预设共用，删风格不会删掉工程正在用的副本。
const StoredImage = z.union([
  z.string().max(256).refine((s) => !s || isResourceId(s)),
  z.strictObject({ copy: z.string().regex(/^[0-9a-f]{64}\.(png|jpg|webp)$/) }),
]);
type StoredImage = z.infer<typeof StoredImage>;
const StoredStyle = ChannelStyleSchema.extend({ id: ChannelStyleId, logo: StoredImage, avatar: StoredImage });
const Library = z.strictObject({
  formatVersion: z.literal(1),
  styles: z.array(StoredStyle).max(MAX_CHANNEL_STYLES).refine((rows) => new Set(rows.map((s) => s.id)).size === rows.length),
});
const LIMIT = 4 * 1024 * 1024;
const imageName = (image: { bytes: Uint8Array; ext: string }) => `${createHash('sha256').update(image.bytes).digest('hex')}.${image.ext}`;

export class ChannelStyleStore {
  private readonly file: string;
  private readonly imageDir: string;
  private readonly images: PresetImages;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(userData: string, private readonly grants: FileGrants, private readonly skins: Pick<UserSkinStore, 'read'>) {
    this.file = join(userData, 'channel-styles.json');
    this.imageDir = join(userData, 'preset-images');
    this.images = new PresetImages(this.imageDir, grants);
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.queue.then(fn, fn);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async load(): Promise<z.infer<typeof Library>> {
    const info = await lstat(this.file).catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') return null;
      throw err;
    });
    if (!info) return { formatVersion: 1, styles: [] };
    if (!info.isFile()) throw new Error('invalid style library');
    // 损坏或高版本的库不当成空库，避免下一次写入覆盖原件。
    const bytes = await readBounded(this.file, LIMIT);
    if (!bytes) throw new Error('style library too large');
    return Library.parse(JSON.parse(bytes.toString('utf8')));
  }

  async list(): Promise<ChannelStyleSummary[]> {
    return (await this.load()).styles.map(({ id, name }) => ({ id, name }));
  }

  async read(id: string): Promise<ChannelStyleEntry | null> {
    ChannelStyleId.parse(id);
    const found = (await this.load()).styles.find((s) => s.id === id);
    return found ? this.restore(found) : null;
  }

  private async restore({ id, logo, avatar, ...fields }: z.infer<typeof StoredStyle>): Promise<ChannelStyleEntry> {
    const missing: ChannelStyleEntry['missing'] = [];
    const restoreImage = async (key: 'logo' | 'avatar', value: StoredImage) => {
      if (typeof value === 'string') return value;
      const path = join(this.imageDir, value.copy);
      const valid = (await lstat(this.imageDir).catch(() => null))?.isDirectory() && (await lstat(path).catch(() => null))?.isFile();
      const image = valid && await readImageFile(path);
      if (image && imageName(image) === value.copy) return this.images.grant({ key, ...image });
      missing.push(key);
      return '';
    };
    const style = { ...fields, logo: await restoreImage('logo', logo), avatar: await restoreImage('avatar', avatar) };
    return { id, style, missing };
  }

  private async storeImage(key: 'logo' | 'avatar', ref: string): Promise<StoredImage> {
    if (!FILE_REF_RE.test(ref)) return ref;
    const path = this.grants.resolve(ref.slice(5));
    const image = path && await ordinaryImage(path) && await readImageFile(path);
    if (!image) throw new Error('image unavailable');
    await this.images.grant({ key, ...image });
    return { copy: imageName(image) };
  }

  save(req: SaveChannelStyle): Promise<ChannelStyleEntry> {
    return this.serial(async () => {
      const { id, style } = SaveChannelStyleSchema.parse(req);
      const library = await this.load();
      const remaining = library.styles.filter((s) => s.id !== id);
      if (id && remaining.length === library.styles.length) throw new Error('unknown style');
      if (remaining.length >= MAX_CHANNEL_STYLES) throw new Error('style library full');
      const row = StoredStyle.parse({
        ...style, id: id ?? randomBytes(16).toString('hex'),
        logo: await this.storeImage('logo', style.logo),
        avatar: await this.storeImage('avatar', style.avatar),
      });
      const next = Library.parse({ formatVersion: 1, styles: [row, ...remaining] });
      if (Buffer.byteLength(jsonText(next)) > LIMIT) throw new Error('style library full');
      const entry = await this.restore(row);
      if (entry.missing.length) throw new Error('image unavailable');
      await writeJsonAtomic(this.file, next, { durable: true });
      return entry;
    });
  }

  remove(id: string): Promise<boolean> {
    return this.serial(async () => {
      ChannelStyleId.parse(id);
      const library = await this.load();
      const styles = library.styles.filter((s) => s.id !== id);
      if (styles.length === library.styles.length) return false;
      await writeJsonAtomic(this.file, { formatVersion: 1, styles }, { durable: true });
      return true;
    });
  }

  /** 旧模板把皮肤当普通贴图。只接受皮肤库里的内容哈希，绝不从参数拼出路径。 */
  async skinTexture(id: string): Promise<string | null> {
    const bytes = await this.skins.read(SkinIdSchema.parse(id));
    if (!bytes || imageExtension(bytes) !== 'png' || createHash('sha256').update(bytes).digest('hex') !== id) return null;
    return this.images.grant({ key: 'skin', bytes, ext: 'png' });
  }

  /** 路径只来自主进程多选对话框。逐张读，全部检查通过才授予引用，不跨进程传回绝对路径。 */
  async grantImages(paths: readonly string[]): Promise<PickedFile[]> {
    if (!paths.length || paths.length > MAX_BATCH) throw new Error('invalid image count');
    for (const path of paths) {
      if (!await ordinaryImage(path) || !await readImageFile(path)) throw new Error('image unavailable');
    }
    return paths.map((path) => ({ ref: this.grants.grant(path), name: basename(path) }));
  }
}

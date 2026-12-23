// 用户画过的纹理（shared/textures.ts）。只存在这台电脑上：从原版素材改来的图不进工程、不进模板包。
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MAX_TEXTURE_BYTES, MAX_TEXTURE_PIXELS, MAX_TEXTURE_SIDE, TextureIdSchema } from '../../shared/textures';
import { inspectPng, readBounded } from './png-file';

export class UserTextureStore {
  private readonly dir: string;

  constructor(userData: string) {
    this.dir = join(userData, 'textures');
  }

  /** 存一张，返回 ID；一模一样的只存一份 */
  async save(png: Uint8Array): Promise<string | null> {
    const bytes = Buffer.from(png);
    if (bytes.length > MAX_TEXTURE_BYTES) return null;
    const size = await inspectPng(bytes, (w, h) => w >= 1 && h >= 1 && w <= MAX_TEXTURE_SIDE && h <= MAX_TEXTURE_SIDE && w * h <= MAX_TEXTURE_PIXELS);
    if (typeof size === 'string') return null;
    const id = createHash('sha256').update(bytes).digest('hex');
    if (await this.read(id)) return id;
    const tmp = join(this.dir, `.save-${randomUUID()}`);
    try {
      await mkdir(this.dir, { recursive: true });
      await writeFile(tmp, bytes);
      await rename(tmp, join(this.dir, `${id}.png`));
      return id;
    } catch {
      return null;
    } finally {
      await rm(tmp, { force: true }).catch(() => undefined);
    }
  }

  async read(id: string): Promise<Uint8Array | null> {
    if (!TextureIdSchema.safeParse(id).success) return null;
    const bytes = await readBounded(join(this.dir, `${id}.png`), MAX_TEXTURE_BYTES).catch(() => null);
    return bytes && createHash('sha256').update(bytes).digest('hex') === id ? new Uint8Array(bytes) : null;
  }
}

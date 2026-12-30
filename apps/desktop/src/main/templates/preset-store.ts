// 预设的存取（docs/04-templates.md 4.7；01-product-architecture.md 1.9）：userData/presets/<id>.allaypreset。
// 每个文件是一个带 formatVersion 的 JSON，先写临时文件再改名。只存与默认值不同的参数（渲染进程按参数定义算好，
// 这里再按 schema 校验一次）。加载时的清洗（缺的补默认值、多的丢弃）在渲染进程按当前模板的参数定义做。
import { randomBytes } from 'node:crypto';
import { lstat, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { parsePreset } from '@allay/template-sdk';
import type { PresetEntry, SavePresetRequest } from '../../shared/templates';
import type { Logger } from '../logger';
import { readBounded } from '../resources/png-file';
import { jsonText, writeJsonAtomic } from '../settings-store';
import { collectImages, MAX_PRESET_BYTES, parsePresetFile, presetFile, PresetImages, type PresetAccess, type PresetData, type PresetRead } from './preset-images';

export const PRESET_EXT = '.allaypreset';

export class PresetStore {
  private readonly dir: string;
  private readonly images?: PresetImages;
  // 模板库、属性面板、命令面板都会列预设。文件没变时不再解码图片，缓存里只存临时引用。
  private readonly listed = new Map<string, { stamp: string; entry: PresetEntry }>();

  constructor(
    userDataDir: string,
    private readonly log: Logger,
    private readonly now: () => Date = () => new Date(),
    private readonly access?: PresetAccess,
  ) {
    this.dir = join(userDataDir, 'presets');
    if (access) this.images = new PresetImages(join(userDataDir, 'preset-images'), access.grants);
  }

  private async entryOf(id: string, { preset, images, missingImages }: PresetData): Promise<PresetEntry> {
    const params = { ...preset.params };
    for (const image of images) {
      if (!this.images) throw new Error('preset image store unavailable');
      params[image.key] = await this.images.grant(image);
    }
    return { id, name: preset.name, template: preset.template, params, createdAt: preset.createdAt, ...(missingImages.length && { missingImages }) };
  }

  async list(): Promise<PresetEntry[]> {
    const names = await readdir(this.dir).catch(() => [] as string[]);
    const out: PresetEntry[] = [];
    for (const name of names.sort()) {
      const id = name.endsWith(PRESET_EXT) ? name.slice(0, -PRESET_EXT.length) : '';
      if (!/^[0-9a-f]{32}$/.test(id)) continue;
      const file = join(this.dir, name);
      const info = await lstat(file).catch(() => null);
      if (!info?.isFile()) continue;
      const stamp = `${info.size}/${info.mtimeMs}/${info.ctimeMs}`;
      const cached = this.listed.get(id);
      if (cached?.stamp === stamp) {
        out.push(cached.entry);
        continue;
      }
      const result = await this.readFile(file);
      if (!result.ok) {
        this.log.warn('presets', 'skipped unreadable preset', { name, error: result.error });
        continue;
      }
      try {
        const entry = await this.entryOf(id, result.data);
        this.listed.set(id, { stamp, entry });
        out.push(entry);
      } catch {
        this.log.warn('presets', 'could not restore preset images', { name });
      }
    }
    return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  }

  async save(req: SavePresetRequest): Promise<PresetEntry> {
    const raw = { formatVersion: 1, template: req.template, name: req.name, params: req.params, createdAt: this.now().toISOString() };
    const parsed = parsePreset(raw);
    if (!parsed.ok) throw new Error(`invalid preset: ${parsed.error}`);
    return this.write(await collectImages(parsed.preset, this.access));
  }

  async remove(id: string): Promise<boolean> {
    const file = this.file(id);
    const exists = (await stat(file).catch(() => null))?.isFile() === true;
    await rm(file, { force: true });
    this.listed.delete(id);
    return exists;
  }

  /** 从任意路径（主进程对话框选的）导入：校验后存一份新的 */
  async importFrom(path: string): Promise<{ ok: true; entry: PresetEntry } | { ok: false; error: string }> {
    const result = await this.readFile(path);
    if (!result.ok) return result;
    try {
      return { ok: true, entry: await this.write(result.data) };
    } catch {
      return { ok: false, error: 'write-failed' };
    }
  }

  /** 预设文件的内容（导出用）；不存在时为 null */
  async contents(id: string): Promise<string | null> {
    const result = await this.readFile(this.file(id));
    return result.ok ? jsonText(presetFile(result.data)) : null;
  }

  private file(id: string): string {
    if (!/^[0-9a-f]{32}$/.test(id)) throw new Error('invalid preset id');
    return join(this.dir, `${id}${PRESET_EXT}`);
  }

  private async write(data: PresetData): Promise<PresetEntry> {
    const id = randomBytes(16).toString('hex');
    const entry = await this.entryOf(id, data);
    await writeJsonAtomic(this.file(id), presetFile(data));
    return entry;
  }

  private async readFile(path: string): Promise<PresetRead> {
    try {
      const bytes = await readBounded(path, MAX_PRESET_BYTES);
      return bytes ? parsePresetFile(JSON.parse(bytes.toString('utf8')), bytes.length) : { ok: false, error: 'file too large' };
    } catch {
      return { ok: false, error: 'not valid JSON' };
    }
  }
}

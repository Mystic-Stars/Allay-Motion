// .allaypreset 里只带用户为贴图参数选过的图片字节。原始路径和 file: 临时引用都不写进文件。
// 套用时仍用普通的 file: 机制，主进程为按内容保存的本机副本签发新的引用。
import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { FILE_REF_RE, PARAM_KEY_RE, parsePreset, type Preset } from '@allay/template-sdk';
import { z } from 'zod';
import { replaceByRename } from '../atomic-write';
import type { FileGrants } from '../file-grants';
import { ordinaryImage } from '../project/image-links';
import { readBounded } from '../resources/png-file';
import { jsonText } from '../settings-store';
import { imageExtension, MAX_DERIVED_IMAGE_BYTES, readImageFile, type TemplateService } from './service';

const MAX_PARAMS_BYTES = 1024 * 1024;
const MAX_IMAGES_BYTES = 32 * 1024 * 1024;
const MAX_IMAGES = 128;
const encodedSize = (n: number) => 4 * Math.ceil(n / 3);
// 保留原来的 1 MiB 元数据上限，另算图片 Base64 和各项的键名、标点、补位。
export const MAX_PRESET_BYTES = MAX_PARAMS_BYTES + encodedSize(MAX_IMAGES_BYTES) + MAX_IMAGES * 100;
const Key = z.string().max(64).regex(PARAM_KEY_RE);
const isLocalRef = (v: unknown): v is string => typeof v === 'string' && v.startsWith('file:');
const Extras = z.object({
  images: z.record(Key, z.string().min(16).max(encodedSize(MAX_DERIVED_IMAGE_BYTES))).optional(),
  missingImages: z.array(Key).max(MAX_IMAGES).optional(),
});

type Image = { key: string; bytes: Uint8Array; ext: 'png' | 'jpg' | 'webp' };
export type PresetData = { preset: Preset; images: Image[]; missingImages: string[] };
export type PresetRead = { ok: true; data: PresetData } | { ok: false; error: string };
export type PresetAccess = { grants: FileGrants; templates: Pick<TemplateService, 'read'> };

export function presetFile({ preset, images, missingImages }: PresetData) {
  return {
    ...preset,
    ...(images.length && { images: Object.fromEntries(images.map(({ key, bytes }) => [key, Buffer.from(bytes).toString('base64')])) }),
    ...(missingImages.length && { missingImages }),
  };
}

/** 新存的预设只从主进程已授权的引用读取，并核对对应模板确实允许这个参数选图片。 */
export async function collectImages(preset: Preset, access?: PresetAccess): Promise<PresetData> {
  const params = { ...preset.params };
  const images: Image[] = [];
  const files = Object.entries(params).filter(([, value]) => isLocalRef(value));
  if (files.length > 0) {
    const bundle = await access?.templates.read(preset.template.id, preset.template.version);
    if (!access || !bundle || files.length > MAX_IMAGES) throw new Error('invalid preset images');
    const allowed = new Set(bundle.resolved.params.filter((p) => p.type === 'texture' && p.allowFile).map((p) => p.key));
    let total = 0;
    for (const [key, ref] of files) {
      if (!allowed.has(key) || typeof ref !== 'string' || !FILE_REF_RE.test(ref)) throw new Error('invalid image parameter');
      const path = access.grants.resolve(ref.slice(5));
      const image = path && await ordinaryImage(path) && await readImageFile(path);
      if (!image) throw new Error('image-unreadable');
      total += image.bytes.byteLength;
      if (total > MAX_IMAGES_BYTES) throw new Error('preset images too large');
      images.push({ key, ...image });
      delete params[key];
    }
  }
  const clean = { ...preset, params };
  if (Buffer.byteLength(jsonText(clean)) > MAX_PARAMS_BYTES) throw new Error('preset parameters too large');
  return { preset: clean, images, missingImages: [] };
}

/** 从外部导入和本机重开经过同一套检查。旧版预设里的授权已失效，不能让文件指定本次会话的引用。 */
export function parsePresetFile(raw: unknown, fileSize: number): PresetRead {
  const parsed = parsePreset(raw);
  if (!parsed.ok) return parsed;
  const extra = Extras.safeParse(raw);
  if (!extra.success) return { ok: false, error: 'invalid preset images' };
  const { formatVersion, name, template, createdAt, params } = parsed.preset;
  const missing = new Set(extra.data.missingImages);
  for (const [key, value] of Object.entries(params)) {
    if (!isLocalRef(value)) continue;
    if (!Key.safeParse(key).success || !FILE_REF_RE.test(value)) return { ok: false, error: 'invalid image reference' };
    missing.add(key);
    delete params[key];
  }
  const preset = { formatVersion, name, template, createdAt, params };
  const files = Object.entries(extra.data.images ?? {});
  const overhead = fileSize - files.reduce((sum, [, data]) => sum + data.length, 0);
  if (files.length + missing.size > MAX_IMAGES || overhead > MAX_PARAMS_BYTES + (files.length + missing.size) * 100 || Buffer.byteLength(jsonText(preset)) > MAX_PARAMS_BYTES) return { ok: false, error: 'file too large' };
  const images: Image[] = [];
  let total = 0;
  for (const [key, encoded] of files) {
    if (Object.hasOwn(params, key) || missing.has(key)) return { ok: false, error: 'duplicate image parameter' };
    const bytes = Buffer.from(encoded, 'base64');
    total += bytes.byteLength;
    const ext = imageExtension(bytes);
    if (!ext || total > MAX_IMAGES_BYTES || bytes.toString('base64') !== encoded) return { ok: false, error: 'invalid image' };
    images.push({ key, bytes, ext });
  }
  return { ok: true, data: { preset, images, missingImages: [...missing] } };
}

export class PresetImages {
  private readonly refs = new Map<string, string>();

  constructor(private readonly dir: string, private readonly grants: FileGrants) {}

  /** 多个预设共用同一份图片。保存工程时它也可能引用这份副本，删除预设不连带删除图片。 */
  async grant({ bytes, ext }: Image): Promise<string> {
    if (imageExtension(bytes) !== ext) throw new Error('invalid preset image');
    const name = `${createHash('sha256').update(bytes).digest('hex')}.${ext}`;
    await mkdir(this.dir, { recursive: true });
    if (!(await lstat(this.dir)).isDirectory()) throw new Error('invalid image directory');
    const file = join(this.dir, name);
    const old = await lstat(file).catch(() => null);
    if (old?.isFile() && (await readBounded(file, bytes.length).catch(() => null))?.equals(bytes)) {
      const cached = this.refs.get(name);
      if (cached) return cached;
    } else {
      const temp = join(this.dir, `.${randomUUID()}.tmp`);
      try {
        await writeFile(temp, bytes, { flag: 'wx' });
        await replaceByRename(temp, file);
      } finally {
        await rm(temp, { force: true }).catch(() => undefined);
      }
    }
    const ref = `file:${this.grants.grant(file)}`;
    this.refs.set(name, ref);
    return ref;
  }
}

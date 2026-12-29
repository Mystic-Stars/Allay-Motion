// 宿主一侧的 resolveResource（docs/02-engine.md 2.3、01-product-architecture.md 1.5）：
// 引擎 Worker 要资源 → 这里经 IPC 向主进程的资源栈要原始文件 → 在渲染进程里解码 → 交给 Worker。
// Worker 自己不能读任何东西。解码结果按 resourceStamp 缓存；资源栈一变就清空。
import { parseBbmodel, PngDecodeError, type DecodedImage } from '@allay/assets';
import {
  EMBEDDED_COVER_CJK_RESOURCE_ID,
  EMBEDDED_SANS_FONT_ID,
  EMBEDDED_UNIFONT_RESOURCE_ID,
  isCoverFontFamily,
  MAX_TEXTURE_SIZE,
  type BitmapFontPayload,
  type FontPayload,
  type FontProviderPayload,
  type ResourceKind,
  type ResourcePayload,
  type SoundMetaPayload,
  USER_FONT_RE,
  type VectorFontPayload,
  type VectorFontSetPayload,
  USER_TEXTURE_RE,
} from '@allay/template-sdk';
import { loadCoverCjk, loadCoverFont, loadEmbeddedSans } from '@allay/ui/lib/embedded-sans';
import { currentStamp, useResourceStore } from '../stores/resourceStore';
import { reading, ReadFailure } from './read-failure';
import { clearVideoCatalog, loadVideoPayload } from './video-client';
import { bakeStatesForEditor, loadItemModelForEngine, readStructureForEngine, resetStructureCache } from './structure-client';

/** 结构（docs/structures.md 5.1）：StructureData 和烘焙好的方块，交给引擎再校验 */
async function loadStructurePayload(id: string): Promise<ResourcePayload | null> {
  const s = await readStructureForEngine(id);
  return s ? { kind: 'structure', data: s.data, baked: s.baked, warnings: s.warnings.slice(0, 200) } : null;
}
import { assetKey, type AssetSource } from '../templates/catalog';
import { copyForTransfer } from './payload-buffers';
import { decodePngOffThread } from './png-decoder';

/**
 * PNG 解码（直通 alpha，@allay/assets 的 decodePng）。解压和去滤波在专用 Worker 里做，不占主线程（T-PERF-1）；
 * 解压用浏览器自带的 DecompressionStream（不需要 WebAssembly，CSP 不用放宽）
 */
export function decodeImage(png: Uint8Array): Promise<DecodedImage> {
  return decodePngOffThread(png).catch((error: unknown) => {
    // 图片本身坏了是另一回事；解码的线程出毛病时再试
    throw error instanceof PngDecodeError ? error : new ReadFailure('the image decoder failed');
  });
}

let cacheStamp = '';
const cache = new Map<string, Promise<ResourcePayload | null>>();
/** 用户导入的字体按内容哈希命名，不随资源栈变 */
const userFonts = new Map<string, Promise<BitmapFontPayload | VectorFontPayload | null>>();
/** 内嵌 Unifont 的字形表：随应用分发，不随资源栈变，整个窗口只向主进程要一次 */
let embeddedUnifont: Promise<BitmapFontPayload | null> | null = null;
/** 内嵌矢量字体整个窗口只读一次。标题的中文分片独立缓存，切换拉丁字体不用再读它们。 */
const embeddedFonts = new Map<string, Promise<VectorFontSetPayload | VectorFontPayload | null>>();

async function loadEmbeddedUnifont(): Promise<BitmapFontPayload | null> {
  const t = await window.allay.fonts.embeddedUnifont();
  return t ? { kind: 'bdf', ascent: t.ascent, descent: t.descent, oversample: t.oversample === 2 ? 2 : 1, codepoints: t.codepoints, metrics: t.metrics, offsets: t.offsets, bits: t.bits } : null;
}

function checkStamp(): void {
  const stamp = currentStamp();
  if (stamp !== cacheStamp) {
    cacheStamp = stamp;
    cache.clear();
  }
}

// 资源栈一变就丢掉缓存（引擎那边由 load 时带的新 stamp 清空自己的缓存）
useResourceStore.subscribe((s, prev) => {
  if (s.state?.stamp !== prev.state?.stamp) checkStamp();
});

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47];

/** PNG 自己解码（保留直通 alpha 的精度）；JPG、WebP 交给浏览器解码 */
async function decodeAnyImage(bytes: Uint8Array): Promise<DecodedImage> {
  if (PNG_SIGNATURE.every((b, i) => bytes[i] === b)) return decodeImage(bytes);
  const bitmap = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  try {
    if (bitmap.width > MAX_TEXTURE_SIZE || bitmap.height > MAX_TEXTURE_SIZE) throw new Error('image too large');
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const g = canvas.getContext('2d');
    if (!g) throw new Error('no 2d context');
    g.drawImage(bitmap, 0, 0);
    const data = g.getImageData(0, 0, bitmap.width, bitmap.height).data;
    return { width: bitmap.width, height: bitmap.height, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
  } finally {
    bitmap.close();
  }
}

/** 皮肤库里的用户皮肤（引擎 player() 用的贴图 ID：skin: 加 64 位十六进制的皮肤 ID） */
const USER_SKIN_RE = /^skin:[0-9a-f]{64}$/;
let skinEvents = false;

/** 模板包 assets/ 里的图片（asset:路径）、用户选的图片（file:引用）、皮肤库里的皮肤（skin:ID）和用户画的纹理（user-texture:ID） */
async function loadImageTexture(id: string, assets: AssetSource | null): Promise<ResourcePayload | null> {
  let bytes: Uint8Array | null = null;
  if (USER_SKIN_RE.test(id)) {
    // 皮肤被删、改名或重新导入时丢掉缓存（不在了的下次再试，引擎退回默认皮肤）
    const skins = window.allay.skins;
    if (!skins) return null;
    if (!skinEvents) {
      skinEvents = true;
      skins.onChanged(([skinId]) => cache.delete(`texture:skin:${skinId}`));
    }
    bytes = await reading(() => skins.read(id.slice('skin:'.length)));
  } else if (USER_TEXTURE_RE.test(id)) {
    bytes = (await reading(async () => window.allay.textures?.read(id.slice('user-texture:'.length)))) ?? null;
  } else if (id.startsWith('asset:')) {
    if (!assets) return null;
    bytes = await reading(() => window.allay.templates.readAsset(assets, id.slice('asset:'.length)));
  } else if (id.startsWith('file:')) {
    bytes = await reading(() => window.allay.files.read(id.slice('file:'.length)));
  }
  if (!bytes) return null;
  const img = await decodeAnyImage(bytes);
  return { kind: 'rgba', width: img.width, height: img.height, data: img.data };
}

/** 模型改过几次：并进 loadStamp，长驻的预览引擎据此重新取 */
let modelRevision = 0;
let modelEvents = false;
const modelListeners = new Set<() => void>();

function watchModels(): void {
  if (modelEvents || !window.allay.models) return;
  modelEvents = true;
  window.allay.models.onChanged(([id]) => {
    cache.delete(`model:${id}`);
    modelRevision++;
    for (const f of modelListeners) f();
  });
}

/** 模型库里有模型变了（换了内容、删了）：缓存已经丢掉，预览该重新装载 */
export function onModelsChanged(listener: () => void): () => void {
  watchModels();
  modelListeners.add(listener);
  return () => modelListeners.delete(listener);
}

/** 模型库里的模型（docs/model-editor.md）：读出、归一，解好每一张贴图 */
async function loadModel(id: string): Promise<ResourcePayload | null> {
  watchModels();
  const bytes = await reading(async () => window.allay.models?.read(id));
  if (!bytes) return null;
  const { data, images } = parseBbmodel(new TextDecoder().decode(bytes));
  const decoded = await Promise.all(images.map(decodeImage));
  return { kind: 'model', data, images: decoded.map((m) => ({ width: m.width, height: m.height, data: m.data })) };
}

async function loadTexture(id: string): Promise<ResourcePayload | null> {
  const raw = await reading(() => window.allay.resources.readTexture(id));
  if (!raw) return null;
  const img = await decodeImage(raw.png);
  return { kind: 'rgba', width: img.width, height: img.height, data: img.data, ...(raw.mcmeta !== null ? { mcmeta: raw.mcmeta } : {}) };
}

async function loadFont(id: string): Promise<FontPayload | null> {
  const def = await window.allay.resources.fontProviders(id);
  if (!def) return null;
  const providers: FontProviderPayload[] = [];
  const skipped = [...def.skipped];
  for (const p of def.providers) {
    if (p.type === 'space') {
      providers.push(p);
      continue;
    }
    if (p.type === 'unihex') {
      // Unifont：主进程解开 zip、解析 .hex，给的是定长字形表
      const t = await window.allay.resources.unihexTables(p.file, p.overrides);
      if (!t) {
        skipped.push(`missing(${p.file})`);
        continue;
      }
      providers.push({ type: 'glyphs', ascent: t.ascent, descent: t.descent, oversample: t.oversample === 2 ? 2 : 1, codepoints: t.codepoints, metrics: t.metrics, offsets: t.offsets, bits: t.bits });
      continue;
    }
    const png = await window.allay.resources.read(p.file);
    if (!png) {
      skipped.push(`missing(${p.file})`);
      continue;
    }
    try {
      const image = await decodeImage(png);
      providers.push({ type: 'bitmap', ascent: p.ascent, height: p.height, rows: p.rows, image });
    } catch {
      skipped.push(`undecodable(${p.file})`);
    }
  }
  return { kind: 'font', providers, skipped };
}

/** 音效事件的全部变体（引擎据此给 cue 选定变体，02-engine.md 2.10）；资源栈里没有这个事件时为 null */
async function loadSoundMeta(id: string): Promise<SoundMetaPayload | null> {
  const variants = await window.allay.resources.soundVariants(id);
  return variants ? { kind: 'sound', variants } : null;
}

/** 用户导入的字体（fonts.read）：BDF 是字形表，TTF/OTF/WOFF 是原样字节 */
async function loadUserFont(id: string): Promise<BitmapFontPayload | VectorFontPayload | null> {
  const f = await window.allay.fonts.read(id);
  if (!f) return null;
  if (f.kind === 'vector') return { kind: 'vector', data: f.data };
  return { kind: 'bdf', ascent: f.ascent, descent: f.descent, codepoints: f.codepoints, metrics: f.metrics, offsets: f.offsets, bits: f.bits };
}

/**
 * 引擎的 resolveResource（只有资源栈，没有模板自带的图片：缩略图用）。
 * 每次返回一份新的副本：载荷会被零拷贝转移给 Worker，转移后原对象就不能用了。
 */
export function resolveResource(kind: ResourceKind, id: string): Promise<ResourcePayload | null> {
  return resolveWith(kind, id, null);
}

/** 重链与续渲都要重新取得同编号的文件，不沿用缺失占位或上次解码的内容。 */
export function clearMediaCache(): void {
  clearVideoCatalog();
  cache.clear();
  userFonts.clear();
  resetStructureCache();
}

/** 带模板自带图片的 resolveResource：asset: 从 getAssets() 指的模板读（预览换模板时它跟着变） */
export function createResolver(getAssets: () => AssetSource | null, fresh = false): (kind: ResourceKind, id: string) => Promise<ResourcePayload | null> {
  // 断点续渲先重读本地素材。同名模型、贴图和本地文件可能已被替换，不能沿用预览缓存。
  if (fresh) clearMediaCache();
  return (kind, id) => resolveWith(kind, id, getAssets());
}

/** 模板文件夹里的图片被改过（模板开发模式的热重载，H9）：丢掉这个模板的 asset: 解码缓存 */
export function forgetTemplateAssets(assets: AssetSource | null): void {
  const key = assetKey(assets);
  if (!key) return;
  const prefix = `texture:${key}:`;
  for (const k of [...cache.keys()]) if (k.startsWith(prefix)) cache.delete(k);
}

/** 交给引擎 load 的分代键：资源栈的 stamp 加上模板（asset: 引用随模板变，引擎据此清空贴图缓存） */
export function loadStamp(assets: AssetSource | null): string {
  const key = assetKey(assets);
  const stamp = modelRevision > 0 ? `${currentStamp()}|models:${modelRevision}` : currentStamp();
  return key ? `${stamp}|${key}` : stamp;
}

async function resolveWith(kind: ResourceKind, id: string, assets: AssetSource | null): Promise<ResourcePayload | null> {
  if (kind === 'video') return loadVideoPayload(id);
  let p: Promise<ResourcePayload | null>;
  if (kind === 'font' && id === EMBEDDED_UNIFONT_RESOURCE_ID) {
    embeddedUnifont ??= loadEmbeddedUnifont().catch(() => null);
    p = embeddedUnifont;
  } else if (kind === 'font' && (id === EMBEDDED_SANS_FONT_ID || id === EMBEDDED_COVER_CJK_RESOURCE_ID || isCoverFontFamily(id))) {
    let entry = embeddedFonts.get(id);
    if (!entry) {
      const loading = id === EMBEDDED_SANS_FONT_ID ? loadEmbeddedSans() : id === EMBEDDED_COVER_CJK_RESOURCE_ID ? loadCoverCjk() : loadCoverFont(id);
      entry = loading.catch((error: unknown) => {
        console.warn(`[resources] font ${id} failed: ${error instanceof Error ? error.message : String(error)}`);
        embeddedFonts.delete(id);
        return null;
      });
      embeddedFonts.set(id, entry);
    }
    p = entry;
  } else if (kind === 'font' && USER_FONT_RE.test(id)) {
    let entry = userFonts.get(id);
    if (!entry) {
      entry = loadUserFont(id).catch(() => null);
      // 失败（文件被删）不缓存，下次再试
      void entry.then((v) => {
        if (!v) userFonts.delete(id);
      });
      userFonts.set(id, entry);
    }
    p = entry;
  } else {
    checkStamp();
    const image = kind === 'texture' && (/^(asset|file):/.test(id) || USER_SKIN_RE.test(id) || USER_TEXTURE_RE.test(id));
    // asset: 随模板变，键里带上模板
    const key = image && id.startsWith('asset:') ? `${kind}:${assetKey(assets)}:${id}` : `${kind}:${id}`;
    let entry = cache.get(key);
    if (!entry) {
      entry = image
        ? loadImageTexture(id, assets)
        : kind === 'texture'
          ? loadTexture(id)
          : kind === 'font'
            ? loadFont(id)
            : kind === 'sound-meta'
              ? loadSoundMeta(id)
              : kind === 'structure'
                ? loadStructurePayload(id)
                : kind === 'item-model'
                  ? loadItemModelForEngine(id).then((data) => (data ? { kind: 'item-model' as const, data } : null))
                  : kind === 'block-model'
                    ? bakeStatesForEditor([id]).then((r) => (r.baked[0] ? { kind: 'block-model' as const, data: r.baked[0] } : null))
                    : kind === 'model'
                      ? loadModel(id)
                      : Promise.resolve(null);
      // 解码不了当作缺失，交给引擎用占位并报警告；读的时候出错则告诉引擎，让它报错。两种都不缓存
      entry = entry.catch((error: unknown) => {
        console.warn(`[resources] ${key} failed: ${error instanceof Error ? error.message : String(error)}`);
        cache.delete(key);
        if (error instanceof ReadFailure) throw error;
        return null;
      });
      cache.set(key, entry);
      // 皮肤、模型不在了不缓存：重新导入同一张以后能再取到
      if (kind === 'model' || (image && id.startsWith('skin:'))) void entry.then((v) => {
          if (v === null && cache.get(key) === entry) cache.delete(key);
        }, () => undefined);
    }
    p = entry;
  }
  const payload = await p;
  return payload ? copyForTransfer(payload) : null;
}

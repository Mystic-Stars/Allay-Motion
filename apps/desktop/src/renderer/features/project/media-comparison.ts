import { parseBbmodel } from '@allay/assets';
import i18next from 'i18next';
import { eventFiles } from '../../audio/sound-library';
import { soundBank } from '../../audio/app-audio';
import type { AnimationDoc } from '../../../shared/animation/schema';
import { coverDocuments } from '../../../shared/animation/cover-versions';
import type { ProjectMediaItem } from '../../../shared/project-media';
import { bitmapFontPoster, modelPoster, type MediaPixels } from './media-poster';
import type { MediaReview, ReviewScope } from './media-operations';

export const FACTS = ['size', 'format', 'duration', 'fps', 'channels', 'bones', 'faces', 'textures', 'clips', 'solid', 'states', 'bytes', 'hash'] as const;
type Fact = typeof FACTS[number];
export interface MediaSnapshot {
  name: string;
  unavailable?: boolean;
  poster?: MediaPixels;
  facts: Partial<Record<Fact, string>>;
  /** 对比的是实际名字，不能靠骨骼和动作数相等就断言兼容。 */
  model?: { bones: string[]; clips: string[]; skipped: number };
}

function units(size: number): string {
  return size < 1024 ** 2 ? (size / 1024).toFixed(1) + ' KiB' : (size / 1024 ** 2).toFixed(1) + ' MiB';
}

async function fingerprint(bytes: Uint8Array): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)));
  return Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function imageOf(bytes: Uint8Array): Promise<{ pixels: MediaPixels; size: string }> {
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
  try {
    const scale = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('preview unavailable');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(bitmap, 0, 0, w, h);
    return { pixels: ctx.getImageData(0, 0, w, h), size: bitmap.width + ' × ' + bitmap.height };
  } finally {
    bitmap.close();
  }
}

/** 限制解码并发；二维对照只显示静止姿态的几何与嵌入贴图，不计算动画、阴影或光影包。 */
async function modelOf(name: string, bytes: Uint8Array, hash: string): Promise<MediaSnapshot> {
  const { data, images, issues } = parseBbmodel(new TextDecoder().decode(bytes));
  const bones = data.bones.map((b) => b.name).filter(Boolean);
  const clips = data.animations.map((a) => a.name).filter(Boolean);
  const result: MediaSnapshot = {
    name,
    facts: {
      bytes: units(bytes.length), hash, format: data.format, textures: String(images.length),
      bones: String(data.bones.length), faces: String(data.parts.reduce((n, p) => n + p.faces.length, 0)),
      size: data.bounds.max.map((a, i) => Number((a - data.bounds.min[i]!).toFixed(2))).join(' × '),
      clips: clips.length ? clips.slice(0, 8).join(', ') + (clips.length > 8 ? ' …' : '') : '0',
    },
    model: { bones, clips, skipped: issues.reduce((n, issue) => n + issue.count, 0) },
  };
  try {
    const maps: MediaPixels[] = [];
    for (const png of images) maps.push((await imageOf(png)).pixels);
    result.poster = modelPoster(data, maps);
  } catch {
    // 密集网格超出静帧预算时仍显示文件元数据和全部兼容性提示。
  }
  return result;
}

function waveform(buffer: AudioBuffer): MediaPixels {
  const width = 256, height = 80;
  const data = new Uint8ClampedArray(width * height * 4);
  const channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, i) => buffer.getChannelData(i));
  for (let x = 0; x < width; x++) {
    const first = Math.floor(x * buffer.length / width);
    const last = Math.ceil((x + 1) * buffer.length / width);
    let peak = 0;
    for (let n = first; n < last; n++) {
      for (const ch of channels) peak = Math.max(peak, Math.abs(ch[n]!));
    }
    const reach = Math.min(height / 2 - 1, Math.round(peak * height / 2));
    for (let y = height / 2 - reach; y <= height / 2 + reach; y++) data.set([105, 164, 194, 255], 4 * (y * width + x));
  }
  return { width, height, data };
}

/** 从同一批已获授权的句柄取用。只读，不为试听下载远端音效。 */
export async function mediaSnapshot(review: MediaReview, index: number, side: 'before' | 'after'): Promise<MediaSnapshot> {
  const row = review.rows[index]!;
  const { item, target } = row;
  const api = window.allay;
  const after = side === 'after';
  const id = after ? target?.nextId ?? item.id : item.id;
  const name = after && review.model ? review.model.preview.name : item.name;
  const missing: MediaSnapshot = { name, unavailable: true, facts: !after && item.hash ? { hash: item.hash } : {} };
  if (!after && (review.adopt || item.status === 'missing' || (item.kind === 'image' && item.status === 'changed'))) return missing;
  switch (item.kind) {
    case 'model': {
      if (after && review.model) return modelOf(name, review.model.preview.bytes, review.model.preview.candidateHash);
      const model = (await api.models?.list())?.find((m) => m.id === id);
      const bytes = model && await api.models?.read(id);
      return model && bytes ? modelOf(model.name, bytes, model.hash) : missing;
    }
    case 'image': case 'asset': case 'texture': case 'skin': {
      let bytes: Uint8Array | null | undefined;
      let label = name;
      if (id.startsWith('file:')) {
        const image = (await api.project.inspectImages([id]))[0];
        if (image?.name) label = image.name;
        bytes = await api.files.read(id.slice(5));
      } else if (item.kind === 'skin') {
        label = (await api.skins?.list())?.find((s) => s.id === id)?.name ?? label;
        bytes = await api.skins?.read(id);
      } else if (item.kind === 'texture') {
        label = id.slice('user-texture:'.length, 'user-texture:'.length + 12) + '…';
        bytes = await api.textures?.read(id.slice('user-texture:'.length));
      } else if (item.kind === 'asset') {
        const src = review.before.template?.assets;
        bytes = src && await api.templates.readAsset(src, id.slice('asset:'.length));
      }
      if (!bytes) return missing;
      const { pixels, size } = await imageOf(bytes);
      return { name: label, poster: pixels, facts: { size, bytes: units(bytes.length), hash: await fingerprint(bytes) } };
    }
    case 'video': {
      const video = (await api.videos?.list())?.find((v) => v.id === id);
      if (!video || !api.videos) return missing;
      const frame = await api.videos.frame(id, 0, 256);
      return { name: video.name, poster: { width: frame.width, height: frame.height, data: frame.rgba },
        facts: { size: video.width + ' × ' + video.height, duration: video.duration.toFixed(2) + ' s', fps: String(Number((video.fps.num / video.fps.den).toFixed(3))), hash: video.id } };
    }
    case 'font': {
      const font = (await api.fonts.list()).find((f) => f.id === id);
      if (!font) return missing;
      const snapshot: MediaSnapshot = { name: font.name, facts: { format: font.format.toUpperCase(), hash: id.slice(5) } };
      const file = await api.fonts.read(id);
      if (!file) return missing;
      if (file.kind === 'bdf') {
        const poster = bitmapFontPoster(file, 'Aa01' + i18next.t('mediaFlow.compare.fontSample'));
        if (poster) snapshot.poster = poster;
      } else {
        snapshot.facts.bytes = units(file.data.byteLength);
        const face = await new FontFace('Media' + font.id.slice(5), new Uint8Array(file.data)).load();
        document.fonts.add(face);
        try {
          const canvas = new OffscreenCanvas(340, 116);
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#858585';
            ctx.font = '40px ' + face.family;
            ctx.fillText('AaBb 012345', 10, 48, 320);
            ctx.fillText(i18next.t('mediaFlow.compare.fontSample'), 10, 100, 320);
            snapshot.poster = ctx.getImageData(0, 0, canvas.width, canvas.height);
          }
        } finally {
          document.fonts.delete(face);
        }
      }
      return snapshot;
    }
    case 'sound': {
      const file = (await eventFiles(id))[0];
      const buffer = file && await soundBank.buffer(file);
      if (!buffer) return missing;
      return { name: id, poster: waveform(buffer), facts: { duration: buffer.duration.toFixed(2) + ' s', channels: String(buffer.numberOfChannels) } };
    }
    case 'structure': {
      const entry = await api.structures.read(id);
      if (!entry) return missing;
      const [width, height, depth] = entry.size;
      const data = new Uint8ClampedArray(width * depth * 4);
      // 俯视高度图只取最高非空气层。不把资源包贴图拷给对照图。
      for (let p = 0; p < width * depth; p++) for (let y = height - 1; y >= 0; y--) {
        if (entry.blocks[p + y * width * depth] === 0) continue;
        const intensity = 84 + Math.round(145 * (y + 1) / height);
        data.set([intensity * 0.65, intensity, intensity * 0.8, 255], p * 4);
        break;
      }
      return { name: entry.name, poster: { width, height: depth, data }, facts: { size: entry.size.join(' × '), format: entry.format,
        solid: String(entry.stats.solid), states: String(entry.stats.distinctStates), ...(id.startsWith('user:') && { hash: id.slice(5) }) } };
    }
    default: return missing;
  }
}

/** 原模型即使已不在库中，工程里仍知道应用了哪个动画、绑了哪些骨骼，不能只比较两个模型的骨骼数。 */
export function modelDependencies(doc: AnimationDoc, id: string, scope: ReviewScope, layerId?: string) {
  const bones = new Set<string>();
  const clips = new Set<string>();
  const layers: string[] = [];
  for (const { slot, doc: version } of coverDocuments(doc)) {
    const selected = new Set<string>();
    for (const layer of version.layers) {
      if (layer.type !== 'model' || layer.model !== id || (scope === 'layer' && (slot || layer.id !== layerId))) continue;
      selected.add(layer.id);
      layers.push(slot + layer.name);
      if (layer.animation) clips.add(layer.animation);
    }
    for (const l of version.layers) {
      if (l.parent && selected.has(l.parent)) {
        if (l.type === 'bone') bones.add(l.bone);
        if (l.attach) bones.add(l.attach);
      }
      if (l.type !== 'fx') continue;
      if (l.start && selected.has(l.start) && l.startPart) bones.add(l.startPart);
      if (l.target && selected.has(l.target) && l.targetPart) bones.add(l.targetPart);
    }
  }
  return { layers, bones: [...bones], clips: [...clips] };
}

export function missingBindings(doc: AnimationDoc, item: ProjectMediaItem, scope: ReviewScope, next: MediaSnapshot, layerId?: string) {
  const needed = modelDependencies(doc, item.id, scope, layerId);
  return {
    bones: needed.bones.filter((name) => !next.model?.bones.includes(name)),
    clips: needed.clips.filter((name) => !next.model?.clips.includes(name)),
  };
}

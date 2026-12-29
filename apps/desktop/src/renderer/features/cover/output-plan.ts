// 一份输出只保留源文档、尺寸和选项。轮到它时才生成重排副本，避免每个尺寸、分层各拷贝一份完整文档。
import type { ContentBounds, OutputSettings, ParamValues, ShaderSettings } from '@allay/template-sdk';
import type { TraceProgress } from '@allay/engine';
import i18next from 'i18next';
import { coverPart, coverParts, type CoverPart } from '../../../shared/animation/cover-merge';
import { reframeCover } from '../../../shared/animation/cover-reframe';
import { activeCoverDoc } from '../../../shared/animation/cover-versions';
import type { FrameSize } from '../../../shared/animation/cover-framing';
import { DOC_PARAM, type AnimationDoc } from '../../../shared/animation/schema';
import { COVER_MAX_EDGE, COVER_PRESETS, coverDimension, safeFileName, type CoverFormat } from '../../../shared/cover';
import type { TemplateSource } from '../../templates/catalog';
import { sourceFromDoc } from '../animation/source';
import { CoverRenderProblem, encodeCover, renderCover } from './render';
import { currentLabel } from './versions';

export const RENDER_SAMPLES = { realtime: 0, high: 64, finest: 256 } as const;
export type RenderMode = keyof typeof RENDER_SAMPLES;

export interface CoverDraft {
  id: string;
  name: string;
  doc?: AnimationDoc | undefined;
  output: OutputSettings;
  time: number;
}

export interface CoverItem extends FrameSize {
  draft: CoverDraft;
  part: CoverPart;
  format: CoverFormat;
  background: string | null;
  suggestedName: string;
}

export interface CoverSource {
  template: TemplateSource;
  params: ParamValues;
  locale: string;
  quality: number;
  mode: RenderMode;
  shader?: ShaderSettings | undefined;
  reframe: boolean;
}

export function outputSize(size: FrameSize): FrameSize {
  const scale = Math.min(1, COVER_MAX_EDGE / Math.max(size.width, size.height));
  return { width: coverDimension(size.width * scale), height: coverDimension(size.height * scale) };
}

export function coverDrafts(doc: AnimationDoc | undefined, output: OutputSettings, time: number): CoverDraft[] {
  return [
    { id: 'current', name: doc?.cover ? currentLabel(doc) : '', output, doc: doc && activeCoverDoc(doc), time },
    ...(doc?.cover?.versions ?? []).map(({ id, name, doc, width, height, fps }) => ({
      id, name, doc, output: { width, height, fps }, time: doc.cover!.t,
    })),
  ];
}

export interface BatchSelection {
  versions: string[];
  sizes: string[];
  layered: boolean;
}

interface Settings extends FrameSize {
  drafts: CoverDraft[];
  part: CoverPart;
  format: CoverFormat;
  background: string | null;
  fileName: string;
  batch: BatchSelection | null;
}

/** Windows 限制字符数，部分文件系统限制 UTF-8 字节。截断时保留序号、规格和层名，不截断代理对。 */
function batchName(index: number, name: string, draft: CoverDraft, size: FrameSize, part: CoverPart): string {
  const prefix = String(index + 1).padStart(3, '0') + '_';
  const suffix = `_${size.width}x${size.height}_${part}`;
  const encoder = new TextEncoder();
  const title = safeFileName(draft.name ? `${draft.name}_${name}` : name);
  let out = prefix;
  for (const char of title) {
    const candidate = out + char + suffix;
    if (candidate.length > 120 || encoder.encode(candidate).byteLength > 224) break;
    out += char;
  }
  return out + suffix;
}

export const transparentPart = (part: CoverPart) => part === 'foreground' || part === 'players';

export function coverPlan(options: Settings): { items: CoverItem[]; unavailable: string[] } {
  const { drafts, part, format, background, fileName, batch } = options;
  const items: CoverItem[] = [];
  const unavailable: string[] = [];
  for (const draft of drafts) {
    if (batch ? !batch.versions.includes(draft.id) : draft.id !== 'current') continue;
    const parts = coverParts(draft.doc);
    if (!batch?.layered && !parts.includes(part)) {
      unavailable.push(draft.name);
      continue;
    }
    const sizes = new Map<string, FrameSize>();
    for (const id of batch?.sizes ?? ['chosen']) {
      const size = id === 'native' ? outputSize(draft.output) : id === 'chosen' ? options : COVER_PRESETS.find((s) => s.key === id);
      if (size) sizes.set(`${size.width}x${size.height}`, { width: size.width, height: size.height });
    }
    for (const size of sizes.values()) for (const layer of batch?.layered ? parts : [part]) {
      const cutout = transparentPart(layer);
      items.push({
        draft, ...size, part: layer, format: cutout ? 'png' : format, background: cutout ? null : background,
        suggestedName: batch ? batchName(items.length, fileName, draft, size, layer) : fileName,
      });
    }
  }
  return { items, unavailable };
}

/** 另一个版本的字体、参数和脚本可能不同，必须为该版重新生成 manifest，保留工程授权读取的素材来源。 */
export function sourceForItem(item: CoverItem, source: CoverSource): Pick<CoverSource, 'template' | 'params'> {
  const { template, params } = source;
  if (!item.draft.doc?.cover) return { template, params };
  const doc = source.reframe ? reframeCover(item.draft.doc, item.draft.output, item) : item.draft.doc;
  const visible = coverPart(doc, item.part);
  return {
    template: { ...sourceFromDoc(template.ref, visible), assets: template.assets },
    params: { [DOC_PARAM]: JSON.stringify(visible) },
  };
}

export async function renderItem(item: CoverItem, source: CoverSource, signal: AbortSignal, onProgress: TraceProgress, inspect?: (doc: AnimationDoc, bounds: ContentBounds, time: number) => void) {
  signal.throwIfAborted();
  const samples = RENDER_SAMPLES[source.mode];
  const { template, params } = sourceForItem(item, source);
  const cutout = transparentPart(item.part);
  // 只对前景抠像关掉光影自己的天空，不能把透明 PNG 变成整幅带天空的不透明图。
  const shader = cutout && source.shader?.sky ? { ...source.shader, sky: false } : source.shader;
  const doc = template.animation?.doc;
  const img = await renderCover({
    signal, source: template, params, shader, width: item.width, height: item.height, fps: item.draft.output.fps,
    t: item.draft.time, locale: source.locale, background: item.background,
    ...(inspect && doc && { onBounds: (bounds, time) => inspect(doc, bounds, time) }),
    traced: samples ? { samples, onProgress } : undefined,
  });
  signal.throwIfAborted();
  const bytes = await encodeCover(img, item.format, { opaque: !!item.background, jpgQuality: source.quality, signal });
  signal.throwIfAborted();
  return bytes;
}

export interface CoverProgress {
  index: number;
  item: CoverItem;
  trace: { stage: Parameters<TraceProgress>[0]; done: number; left: number | null } | null;
}

export interface SavedCover { id: string; fileName: string }

/** 先取得批次授权，逐张写入。只保留已保存的文件名和显示 ID，取消/失败都收回批次权限。 */
export async function saveCoverPlan(
  items: CoverItem[], source: CoverSource, batch: boolean, signal: AbortSignal,
  progress: (state: CoverProgress) => void, saved: (result: SavedCover) => void, fresh: () => boolean,
): Promise<void> {
  const api = window.allay.cover;
  const check = () => {
    signal.throwIfAborted();
    if (!fresh()) throw new CoverRenderProblem(i18next.t('coverFlow.changed'));
  };
  const writeFailure = () => new CoverRenderProblem(i18next.t('cover.errors.write'));
  check();
  let id: string | undefined;
  if (batch) {
    const grant = await api.beginBatch(items.map(({ format, suggestedName }) => ({ format, suggestedName }))).catch(() => { throw writeFailure(); });
    if ('canceled' in grant) return;
    if (!grant.ok) throw writeFailure();
    id = grant.id;
  }
  try {
    for (const [index, item] of items.entries()) {
      check();
      let first: { at: number; done: number } | undefined;
      progress({ item, index, trace: source.mode === 'realtime' ? null : { stage: 'prepare', done: 0, left: null } });
      const bytes = await renderItem(item, source, signal, (stage, done) => {
        if (signal.aborted) return;
        const now = performance.now();
        if (stage === 'trace') first ??= { at: now, done };
        const elapsed = first ? now - first.at : 0;
        const left = stage === 'trace' && first && elapsed > 1500 && done > first.done ? elapsed * (1 - done) / (done - first.done) / 1000 : null;
        progress({ item, index, trace: { stage, done, left } });
      });
      check();
      const request = { bytes, format: item.format, suggestedName: item.suggestedName };
      const result = await (id ? api.writeBatch(id, request) : api.save(request)).catch(() => { throw writeFailure(); });
      if ('canceled' in result) return;
      if (!result.ok) throw writeFailure();
      saved({ id: result.id, fileName: result.fileName });
    }
  } finally {
    if (id) await api.finishBatch(id).catch(() => { throw writeFailure(); });
  }
}

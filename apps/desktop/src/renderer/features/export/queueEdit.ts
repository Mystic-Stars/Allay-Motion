import type { OutputSettings, RenderPassRequest } from '@allay/template-sdk';
import { sanitizeFileName } from '../../../shared/export';
import type { ExportOptions } from '../../../shared/export-queue';
import type { ExportSettings } from '../../stores/projectStore';
import type { RangeDraft } from './ExportRanges';

export interface RangeSettings {
  resume: boolean;
  passChoice: RenderPassRequest | undefined;
  selection: RangeDraft;
}

export interface QueueEdit extends RangeSettings {
  index: number;
  output: OutputSettings;
  settings: ExportSettings;
  name: string | null;
  duration?: number;
}

/** 队列保存的是入队时的绝对帧号。再次编辑时不用后来移过的播放头或分镜切点重算它。 */
export function rangeSettings(options: ExportOptions | null): RangeSettings {
  const range = options?.range;
  return {
    resume: options?.resume ?? false,
    passChoice: options?.pass,
    selection: range ? { kind: 'custom', first: String(range.first), last: String(range.last) } : { kind: 'all', first: '0', last: '' },
  };
}

/** 只接收队列中完整的输出设置。编辑时不写工程状态或撤销历史。 */
export function editQueueItem(index: number, item: ExportOptions, duration?: number): QueueEdit | null {
  const { output, preset, quality, render, shutterAngle, key, fileName } = item;
  if (!output || !preset || !quality || shutterAngle === undefined || !key) return null;
  return {
    index, output, settings: { preset, quality, render, shutterAngle, key },
    name: fileName ?? null, duration, ...rangeSettings(item),
  };
}

/** 变体参数来自原行，不能让当前工程的值或其他行的临时图片授权覆盖它。 */
export function updateQueueItem(items: ExportOptions[], index: number, settings: ExportOptions, fileName: string): ExportOptions[] {
  const { params: _unused, ...draft } = settings;
  return items.map((item, i) => i === index
    ? { ...draft, fileName: sanitizeFileName(fileName), ...(item.params && { params: item.params }) }
    : item);
}

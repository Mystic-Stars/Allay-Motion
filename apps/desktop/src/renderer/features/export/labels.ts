// 导出界面的几个文案映射与格式化（对话框各页共用）。
import type { ExportErrorCode } from '../../../shared/export';

/** 每个错误码对应的文案键 */
export const EXPORT_ERROR_KEYS: Record<ExportErrorCode, string> = {
  'ffmpeg-missing': 'export.errors.ffmpegMissing',
  'output-not-writable': 'export.errors.outputNotWritable',
  'disk-full': 'export.errors.diskFull',
  'encoder-unavailable': 'export.errors.encoderUnavailable',
  'ffmpeg-failed': 'export.errors.ffmpegFailed',
  'frame-mismatch': 'export.errors.frameMismatch',
  'shader-failed': 'export.errors.shaderFailed',
  'template-failed': 'export.errors.templateFailed',
  'template-unresponsive': 'export.errors.templateUnresponsive',
};

/** 估算的区间：两头同一个单位时只在后面写一次（“60–180 MB”）；10 以上取整，估算不装作精确 */
export function formatByteRange(range: { min: number; max: number }): { min: string; max: string } {
  const unit = (bytes: number): [number, string] => (bytes >= 1e9 ? [1e9, 'GB'] : [1e6, 'MB']);
  const text = (bytes: number, div: number) => {
    const v = Math.max(0.1, bytes / div);
    return v >= 10 && div === 1e6 ? String(Math.round(v)) : v.toFixed(1);
  };
  const [minDiv, minUnit] = unit(range.min);
  const [maxDiv, maxUnit] = unit(range.max);
  return { min: minUnit === maxUnit ? text(range.min, minDiv) : `${text(range.min, minDiv)} ${minUnit}`, max: `${text(range.max, maxDiv)} ${maxUnit}` };
}

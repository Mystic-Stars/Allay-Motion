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
  'render-no-gpu': 'export.errors.renderNoGpu',
  'render-out-of-memory': 'export.errors.renderOutOfMemory',
  'render-device-lost': 'export.errors.renderDeviceLost',
  'asset-failed': 'export.errors.assetFailed',
  'sound-unavailable': 'export.errors.soundUnavailable',
  'template-failed': 'export.errors.templateFailed',
  'template-unresponsive': 'export.errors.templateUnresponsive',
};

/** 估算的大小：10 MB 以上取整，估算不装作精确 */
export function formatEstimate(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  const mb = Math.max(0.1, bytes / 1e6);
  return `${mb >= 10 ? Math.round(mb) : mb.toFixed(1)} MB`;
}

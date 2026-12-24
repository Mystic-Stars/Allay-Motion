import { PREVIEW_INSET, PREVIEW_INSET_INLINE } from '@allay/ui/editor';

export interface FitSize { cssWidth: number; cssHeight: number; pixelWidth: number; pixelHeight: number }

/** 按输出比例在可用区域里取最大的矩形；设备像素不超过输出分辨率（2.7） */
export function fit(availW: number, availH: number, outW: number, outH: number, dpr: number): FitSize {
  const scale = Math.min(availW / outW, availH / outH);
  const cssWidth = Math.max(1, Math.floor(outW * scale));
  const cssHeight = Math.max(1, Math.floor(outH * scale));
  const k = Math.min(1, (cssWidth * dpr) / outW);
  return { cssWidth, cssHeight, pixelWidth: Math.max(1, Math.round(outW * k)), pixelHeight: Math.max(1, Math.round(outH * k)) };
}

/**
 * 画面在预览面板里的大小和左边留的空。reserveLeft 是左下角浮着的东西（镜头路径窗）占的宽度：
 * 居中时左边本来就空得下，画面不动；空不下就把画面整个往右让、必要时缩小，不让它盖住画面。
 * inline：工具条并进了标题行，下面不用给它留空。
 * 面板太小、连最小留白都放不下时返回 null。
 */
export function fitPreview(areaW: number, areaH: number, outW: number, outH: number, dpr: number, reserveLeft = 0, inline = false): (FitSize & { left: number }) | null {
  const availH = areaH - PREVIEW_INSET.top - (inline ? PREVIEW_INSET_INLINE : PREVIEW_INSET).bottom;
  const at = (left: number) => {
    const availW = areaW - left - PREVIEW_INSET.right;
    return availW > 0 && availH > 0 ? { ...fit(availW, availH, outW, outH, dpr), left } : null;
  };
  const centered = at(PREVIEW_INSET.left);
  if (!centered || (areaW - centered.cssWidth) / 2 >= reserveLeft) return centered;
  return at(Math.max(PREVIEW_INSET.left, reserveLeft)) ?? centered;
}

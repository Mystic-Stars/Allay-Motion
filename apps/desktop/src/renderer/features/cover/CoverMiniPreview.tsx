import { Switch } from '@allay/ui/components/switch';
import { ICON } from '@allay/ui/lib/icons';
import { CaretDown, CaretRight } from '@phosphor-icons/react';
import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePreviewStore } from '../../stores/previewStore';
import { useProjectStore } from '../../stores/projectStore';
import { useUiStore } from '../../stores/uiStore';
import { useAnimArea, useAreas } from '../animation/areas';
import { previewEngine } from '../preview/previewEngine';

/** 只缩放主画布的内容，不把选框、参考线或时长角标画入图像。 */
function Thumbnail({ width, height }: { width: number; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    ctx.globalCompositeOperation = 'copy';
    ctx.imageSmoothingQuality = 'high';
    let frame = 0;
    let settled = 0;
    const stop = previewEngine.observeFrames((source) => {
      // Worker 返回时，页面的画布可能还落后几次刷新。拖动时每帧最多复制一次，停下后等合成器提交最后一帧。
      window.clearTimeout(settled);
      cancelAnimationFrame(frame);
      const copy = () => {
        if (source.isConnected && source.width && source.height) ctx.drawImage(source, 0, 0, width, height);
      };
      frame = requestAnimationFrame(copy);
      settled = window.setTimeout(copy, 150);
    });
    return () => {
      stop();
      cancelAnimationFrame(frame);
      window.clearTimeout(settled);
    };
  }, [width, height]);
  return <canvas ref={ref} width={width} height={height} className="block" data-testid="cover-mini-canvas" />;
}

export function CoverMiniPreview() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(true);
  const [duration, setDuration] = useState(true);
  const output = useProjectStore((s) => s.output);
  const background = useUiStore((s) => s.settings.editor.background === 'solid' ? s.settings.editor.solidColor : null);
  const maximized = useAreas((s) => s.max !== null);
  const side = useAnimArea('side');
  const failed = usePreviewStore((s) => s.status.kind === 'error' || s.status.kind === 'crashed' || s.status.kind === 'unresponsive');
  const scale = Math.min(160 / output.width, 90 / output.height);
  const width = Math.round(output.width * scale);
  const height = Math.round(output.height * scale);
  const Caret = open ? CaretDown : CaretRight;
  return (
    <section data-testid="cover-mini" className="flex shrink-0 items-center gap-2 rounded-xl bg-surface-1 px-3 py-2" inert={maximized || !side}>
      <div className="min-w-0 flex-1">
        <button type="button" className="flex min-h-6 items-center gap-1 rounded-sm text-left font-semibold hover:text-primary-text"
          aria-expanded={open} title={t('cover.mini.hint')} data-testid="cover-mini-toggle" onClick={() => setOpen(!open)}>
          <Caret size={ICON.sm} className="shrink-0" />
          {t('cover.mini.title')}
        </button>
        {open && <>
          <div className="num mt-0.5 text-xs text-fg-subtle">{width} × {height}</div>
          <label className="mt-2 flex min-h-6 cursor-pointer items-center gap-1.5 text-xs text-fg-muted" title={t('cover.mini.hint')}>
            <Switch checked={duration} onCheckedChange={setDuration} data-testid="cover-mini-duration" />
            {t('cover.mini.duration')}
          </label>
        </>}
      </div>
      {open && <div className="pointer-events-none grid h-[90px] w-[160px] place-items-center" role="img" aria-label={t('cover.mini.title')}>
        <div className={`relative overflow-hidden rounded-lg ${background ? '' : 'preview-checker-sm'}`} style={{ width, height, backgroundColor: background ?? undefined }}>
          {!maximized && side && !failed && <Thumbnail width={width} height={height} />}
          {duration && <span data-testid="cover-mini-badge" data-theme="dark"
            className="absolute right-1 bottom-1 origin-bottom-right rounded-sm bg-background/85 px-1 py-px text-2xs font-semibold text-foreground tabular-nums"
            style={{ scale: Math.min(1, width / 46, height / 24) }}>12:34</span>}
        </div>
      </div>}
    </section>
  );
}

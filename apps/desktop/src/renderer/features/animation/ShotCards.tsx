import { Button } from '@allay/ui/components/button';
import { ICON } from '@allay/ui/lib/icons';
import { cn } from '@allay/ui/lib/utils';
import { CaretLeft, CaretRight, FilmSlate } from '@phosphor-icons/react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ShotBoard } from '../../../shared/animation/schema';
import { cameraName, shotIndex } from '../../../shared/animation/shots';
import { scriptCodeOf, useScriptTrust } from '../../engine-host/anim-script';
import { EngineHost } from '../../engine-host/EngineHost';
import { createResolver } from '../../engine-host/resource-client';
import { loadShader } from '../../engine-host/shaders';
import { openStill } from '../../engine-host/still';
import { useProjectStore } from '../../stores/projectStore';
import { useResourceStore } from '../../stores/resourceStore';
import { useTransportStore } from '../../stores/transportStore';
import { useUiStore } from '../../stores/uiStore';
import { shotFrames } from '../export/selection';
import { seekShot } from './shotTools';
import { useTimeUnits } from './TimeField';

const PAGE = 4;

/** 每次只画当前页。暂停后等编辑停手，整页共用一个杂务 Worker，不占用正在播放或导出的引擎。 */
function useThumbnails(frames: readonly (number | null)[]) {
  const { i18n } = useTranslation();
  const locale = i18n.language;
  const source = useProjectStore((s) => s.template);
  const script = scriptCodeOf(source);
  const trusted = useScriptTrust((s) => !script || s.trusted.has(script));
  const params = useProjectStore((s) => s.params);
  const output = useProjectStore((s) => s.output);
  const shader = useProjectStore((s) => s.shader);
  const stamp = useResourceStore((s) => s.state?.stamp);
  const playing = useTransportStore((s) => s.playing);
  const busy = useUiStore((s) => s.exporting || s.dialog === 'export');
  const batch = useMemo(() => ({ source, params, output, shader, stamp, frames, locale }), [source, params, output, shader, stamp, frames, locale]);
  const [result, setResult] = useState<{ batch: typeof batch; images: (ImageData | null)[] | null }>();
  useEffect(() => {
    if (!trusted || playing || busy || !batch.source || result?.batch === batch) return;
    const template = batch.source;
    let host: EngineHost | undefined;
    let stopped = false;
    async function render() {
      try {
        const pack = await loadShader(batch.shader);
        if (stopped) return;
        host = await EngineHost.create({ mode: 'utility', resolveResource: createResolver(() => template.assets) });
        if (stopped) return;
        const session = await openStill(host, { source: template, params: batch.params, ...batch.output, maxEdge: 192, locale: batch.locale, ...(pack && { shader: pack }) });
        const images: (ImageData | null)[] = [];
        for (const index of batch.frames) {
          if (stopped) return;
          images.push(index === null ? null : await session.frame(index));
        }
        if (!stopped) setResult({ batch, images });
      } catch {
        if (!stopped) setResult({ batch, images: null });
      } finally {
        host?.dispose();
        host = undefined;
      }
    }
    const timer = setTimeout(() => void render(), 500);
    return () => {
      stopped = true;
      clearTimeout(timer);
      host?.dispose();
      host = undefined;
    };
  }, [batch, busy, playing, result, trusted]);
  return { images: result?.batch === batch ? result.images : undefined, retry: () => setResult(undefined) };
}

/** 缩略图取导出区间中央的整帧。某段短得不占一帧时提示用户，不借相邻镜头的图。 */
export function ShotCards({ board, duration }: { board: ShotBoard; duration: number }) {
  const { t } = useTranslation();
  const { format } = useTimeUnits();
  const fps = useProjectStore((s) => s.output.fps);
  const selected = useTransportStore((s) => shotIndex(board, s.time, duration));
  const [page, setPage] = useState<{ selected: number; page: number }>();
  const total = shotIndex(board, duration, duration) + 1;
  const pages = Math.ceil(total / PAGE);
  const current = Math.min(page?.selected === selected ? page.page : Math.floor(selected / PAGE), pages - 1);
  const start = current * PAGE;
  const frames = useMemo(() => board.cuts.slice(start, Math.min(start + PAGE, total)).map(({ t: from }, i) => {
    const to = Math.min(board.cuts[start + i + 1]?.t ?? duration, duration);
    const range = shotFrames([{ from, to, name: '' }], duration, fps)[0]?.range;
    return range ? Math.floor((range.first + range.last) / 2) : null;
  }), [board, duration, fps, start, total]);
  const { images, retry } = useThumbnails(frames);
  return (
    <section aria-label={t('shotsFlow.cards')} data-testid="anim-shot-cards" className="space-y-1">
      <div className="flex items-center gap-1 text-xs text-fg-muted">
        <span className="min-w-0 flex-1 truncate">{t('shotsFlow.cardCount', { n: total })}</span>
        {pages > 1 && <>
          <Button size="icon-xs" variant="ghost" aria-label={t('shotsFlow.prev')} disabled={current === 0} onClick={() => setPage({ selected, page: current - 1 })}><CaretLeft size={ICON.xs} /></Button>
          <span className="num">{current + 1} / {pages}</span>
          <Button size="icon-xs" variant="ghost" aria-label={t('shotsFlow.next')} disabled={current === pages - 1} onClick={() => setPage({ selected, page: current + 1 })}><CaretRight size={ICON.xs} /></Button>
        </>}
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {frames.map((frame, offset) => {
          const index = start + offset;
          const { t: from, camera } = board.cuts[index]!;
          const to = Math.min(duration, board.cuts[index + 1]?.t ?? duration);
          const name = cameraName(board, camera);
          const image = images?.[offset];
          const label = t('shotsFlow.jump', { n: index + 1, name, from: format(from), to: format(to) });
          return <button key={index} type="button" aria-label={label} title={label} aria-pressed={index === selected}
            data-testid="anim-shot-card" data-shot={index} onClick={() => seekShot(from)}
            className={cn('group grid min-w-0 gap-0.5 rounded-lg bg-control p-1 text-left text-xs hover:bg-control-hi', selected === index && 'ring-1 ring-primary')}>
            <span className="relative grid aspect-video w-full min-w-0 place-items-center overflow-hidden rounded-md bg-well text-fg-subtle">
              {frame === null ? t('shotsFlow.noFrame') : image ? <canvas width={image.width} height={image.height} className="absolute inset-0 size-full object-contain" aria-hidden="true"
                ref={(node) => { node?.getContext('2d')?.putImageData(image, 0, 0); }} /> : <FilmSlate size={ICON.md} />}
              <span className="num absolute top-1 left-1 rounded bg-surface-2 px-1 text-foreground">{index + 1}</span>
            </span>
            <span className="truncate px-1 font-medium">{name}</span>
            <span className="num truncate px-1 text-fg-muted">{format(from)} – {format(to)}</span>
          </button>;
        })}
      </div>
      {images === null && <p className="text-xs text-fg-subtle" role="status">{t('shotsFlow.thumbError')} <button type="button" className="text-primary-text hover:underline" onClick={retry}>{t('shotsFlow.retry')}</button></p>}
    </section>
  );
}

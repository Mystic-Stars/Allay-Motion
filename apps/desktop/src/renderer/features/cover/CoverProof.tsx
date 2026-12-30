import { Button } from '@allay/ui/components/button';
import { Spinner } from '@allay/ui/components/misc';
import { Switch } from '@allay/ui/components/switch';
import { EnumField } from '@allay/ui/editor';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useResourceStore } from '../../stores/resourceStore';
import { badgeBox, checkComposition, type CompositionCheck } from './composition';
import { renderItem, type CoverItem, type CoverSource } from './output-plan';
import { coverProblemText } from './render';

interface ProofResult { url?: string; check?: CompositionCheck | null; error?: string }
interface Request { items: CoverItem[]; source: CoverSource; stamp: string }
type Zoom = 'fit' | 'pixels' | 'mini';

function ImageProof({ item, result, zoom, guides, duration }: {
  item: CoverItem; result: ProofResult; zoom: Zoom; guides: boolean; duration: boolean;
}) {
  const { t } = useTranslation();
  const { width, height, draft } = item;
  const badge = badgeBox(item);
  const scale = zoom === 'pixels' ? 1 : Math.min(160 / width, 90 / height);
  const size = zoom === 'fit' ? `min(100cqw, ${100 * width / height}cqh)` : width * scale;
  const check = result.check;
  const name = [draft.name, width + ' × ' + height, t(`cover.parts.${item.part}`), item.format.toUpperCase()].filter(Boolean).join(' · ');
  return <figure className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
    <figcaption className="truncate font-medium text-foreground" title={name}>{name}</figcaption>
    <div className="min-h-0 flex-1 overflow-auto rounded-md bg-well [container-type:size]" tabIndex={0} aria-label={name}>
      <div className="flex min-h-full min-w-full">
        {result.url && <div className="preview-checker-sm relative m-auto shrink-0" style={{ width: size, aspectRatio: `${width}/${height}` }}>
          <img data-testid="cover-proof-image" className="block size-full max-w-none" src={result.url} alt={name} draggable={false} />
          {guides && <div className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="cover-proof-guides" aria-hidden="true">
            <div className="absolute inset-[10%] border border-dashed border-white mix-blend-difference" />
            <div className="absolute inset-x-1/3 inset-y-0 border-x border-white mix-blend-difference" />
            <div className="absolute inset-x-0 inset-y-1/3 border-y border-white mix-blend-difference" />
          </div>}
          {duration && <span className="pointer-events-none absolute grid place-items-center rounded-sm bg-black/80 text-white [container-type:size]" aria-hidden="true"
            style={{ left: `${badge.left * 100}%`, top: `${badge.top * 100}%`, width: `${badge.width * 100}%`, height: `${badge.height * 100}%` }}>
            <span className="font-medium tabular-nums" style={{ fontSize: '61cqh' }}>12:34</span>
          </span>}
        </div>}
        {result.error && <p role="alert" className="m-auto p-3 text-warning">{result.error}</p>}
      </div>
    </div>
    {(guides || duration) && result.url && <div className="max-h-20 shrink-0 overflow-y-auto wrap-anywhere text-fg-muted" data-testid="cover-proof-audit">
      {check ? <>
        {guides && check.cropped.length > 0 && <p className="text-warning">{t('coverFlow.cropped', { names: check.cropped.join(', ') })}</p>}
        {guides && check.margin.length > 0 && <p>{t('coverFlow.margin', { names: check.margin.join(', ') })}</p>}
        {duration && check.badge.length > 0 && <p className="text-warning">{t('coverFlow.occluded', { names: check.badge.join(', ') })}</p>}
        <p>{t('coverFlow.estimate')}</p>
      </> : t('coverFlow.visualCheck')}
    </div>}
  </figure>;
}

/** 和正式导出共用实际尺寸、编码、取帧和光影。对比两稿时串行渲染，面板关闭后撤掉临时地址。 */
export function CoverProof({ items, source }: Omit<Request, 'stamp'>) {
  const { t } = useTranslation();
  const stamp = useResourceStore((s) => s.state?.stamp ?? '');
  const [zoom, setZoom] = useState<Zoom>('fit');
  const [guides, setGuides] = useState(false);
  const [duration, setDuration] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [manual, setManual] = useState<Request>();
  const [response, setResponse] = useState<Request & { attempt: number; results: ProofResult[] }>();
  const [percent, setPercent] = useState<number | null>(null);
  const active = useRef<AbortController | null>(null);
  const requested = source.mode === 'realtime' || (manual?.items === items && manual.source === source && manual.stamp === stamp);
  const ready = response?.items === items && response.source === source && response.stamp === stamp && response.attempt === attempt;
  useEffect(() => {
    if (!requested || !items.length) return;
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    const results: ProofResult[] = [];
    const paint = async () => {
      for (const item of items) {
        if (signal.aborted) return;
        const result: ProofResult = {};
        try {
          const bytes = await renderItem(item, source, signal, (_stage, done) => {
            if (!signal.aborted) setPercent(Math.round(done * 100));
          }, (doc, bounds, time) => {
            result.check = checkComposition(doc, item, time, bounds);
          });
          if (signal.aborted) return;
          result.url = URL.createObjectURL(new Blob([bytes], { type: item.format === 'png' ? 'image/png' : 'image/jpeg' }));
        } catch (error) {
          if (signal.aborted) return;
          result.error = coverProblemText(error);
        }
        results.push(result);
      }
      setResponse({ items, source, stamp, attempt, results });
      setPercent(null);
    };
    const delay = window.setTimeout(() => void paint(), source.mode === 'realtime' ? 240 : 0);
    return () => {
      window.clearTimeout(delay);
      controller.abort();
      active.current = null;
      for (const result of results) if (result.url) URL.revokeObjectURL(result.url);
    };
  }, [items, source, stamp, requested, attempt]);

  if (!items.length) return <p role="status" className="m-auto text-xs text-fg-muted">{t('coverFlow.noPreview')}</p>;
  return <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 text-xs text-fg-muted" data-testid="cover-proof">
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
      <div className="min-w-36 flex-1">
        <EnumField label={t('coverFlow.scale')} testId="cover-proof-scale" value={zoom} onChange={(v) => setZoom(v as Zoom)}
          options={(['fit', 'pixels', 'mini'] as const).map((key) => ({ value: key, label: t(`coverFlow.${key}`) }))} />
      </div>
      <label className="flex min-h-6 cursor-pointer items-center gap-1.5">
        <Switch checked={guides} onCheckedChange={setGuides} data-testid="cover-proof-safe" />{t('coverFlow.guides')}
      </label>
      <label className="flex min-h-6 cursor-pointer items-center gap-1.5">
        <Switch checked={duration} onCheckedChange={setDuration} data-testid="cover-proof-badge" />{t('cover.mini.duration')}
      </label>
    </div>
    <div className="flex min-h-0 flex-1 gap-3" aria-busy={requested && !ready}>
      {!requested && <div className="m-auto flex max-w-72 flex-col items-center gap-2 text-center">
        <p>{t('coverFlow.manual')}</p>
        <Button variant="secondary" type="button" data-testid="cover-proof-render" onClick={() => {
          setPercent(null);
          setManual({ items, source, stamp });
        }}>{t('coverFlow.proof')}</Button>
      </div>}
      {requested && !ready && <div className="m-auto flex flex-col items-center gap-3" role="status">
        <Spinner /><span>{t('cover.library.loading')}{source.mode !== 'realtime' && percent !== null && ` ${percent}%`}</span>
        {source.mode !== 'realtime' && <Button variant="ghost" type="button" data-testid="cover-proof-cancel"
          onClick={() => { active.current?.abort(); setManual(undefined); }}>{t('anim.menu.cancel')}</Button>}
      </div>}
      {requested && ready && response.results.map((result, index) =>
        <ImageProof key={items[index]!.draft.id} item={items[index]!} result={result} zoom={zoom} guides={guides} duration={duration} />)}
    </div>
    <div className="flex items-center justify-between gap-2">
      <p>{t('coverFlow.previewOnly')}</p>
      {ready && <Button variant="ghost" type="button" size="sm" onClick={() => setAttempt((n) => n + 1)}>{t('coverFlow.refresh')}</Button>}
    </div>
  </section>;
}

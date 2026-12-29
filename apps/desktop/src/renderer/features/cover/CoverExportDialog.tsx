// 版本、尺寸和分层组成输出清单。左栏校对其中一张，右栏只编辑本次任务的选项。
import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { Input } from '@allay/ui/components/misc';
import { BooleanField, ColorField, EnumField, ScrubNumberField } from '@allay/ui/editor';
import i18next from 'i18next';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { snapCoverTime } from '../../../shared/animation/cover';
import { coverParts, type CoverPart } from '../../../shared/animation/cover-merge';
import { sameAspect } from '../../../shared/animation/cover-reframe';
import { docDuration } from '../../../shared/animation/resolve';
import { COVER_FORMATS, CoverBatchSchema, CoverNameSchema, safeFileName, type CoverFormat } from '../../../shared/cover';
import { trigger } from '../../app/registry';
import { useProjectStore } from '../../stores/projectStore';
import { currentStamp } from '../../stores/resourceStore';
import { useTransportStore } from '../../stores/transportStore';
import { localized } from '../../templates/catalog';
import { CoverBatchFields } from './CoverBatchFields';
import { CoverProof } from './CoverProof';
import { coverDrafts, coverPlan, outputSize, RENDER_SAMPLES, saveCoverPlan, transparentPart, type BatchSelection, type CoverProgress, type CoverSource, type RenderMode, type SavedCover } from './output-plan';
import { coverProblemText } from './render';
import { CoverSizeFields, validCoverSize } from './SizeFields';

type Phase = { kind: 'idle' } | { kind: 'working'; total: number; progress: CoverProgress | null } |
  { kind: 'done'; files: SavedCover[] } | { kind: 'failed' | 'canceled'; message: string; files: SavedCover[] };

/** 缺省文件名：工程名，没有时用文档名或模板名；去掉文件名里不能有的字符 */
export function coverFileName(projectName: string | null, fallback: string): string {
  const raw = safeFileName(projectName ?? fallback).trim().slice(0, 120);
  return raw || 'cover';
}

function Status({ phase }: { phase: Phase }) {
  const { t } = useTranslation();
  if (phase.kind === 'idle') return null;
  if (phase.kind === 'working') {
    const { total, progress } = phase;
    const trace = progress?.trace;
    const percent = Math.round(((progress?.index ?? 0) + (trace?.done ?? 0)) * 100 / total);
    const label = trace ? t(`cover.traceStages.${trace.stage}`) : t('cover.exporting');
    return <div className="grid min-w-0 gap-2" data-testid="cover-export-progress">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <span role="status" className="truncate">{label} {progress && `${progress.index + 1} / ${total} · ${progress.item.suggestedName}`}</span>
        {trace && <span className="num shrink-0">{Math.round(trace.done * 100)}%{trace.left !== null && ` · ${t('cover.timeLeft', { seconds: Math.max(1, Math.round(trace.left)) })}`}</span>}
      </div>
      <div className="h-1 w-full overflow-hidden rounded-full bg-well" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
      </div>
    </div>;
  }
  const saved = phase.files.at(-1);
  return <div className="grid min-w-0 gap-1">
    {phase.kind === 'failed' && <p className="wrap-anywhere text-danger" role="alert" data-testid="cover-export-error">{phase.message}</p>}
    {phase.kind === 'canceled' && <p role="status">{phase.message}</p>}
    {saved && <div className="flex min-w-0 items-center gap-2" role="status" data-testid={phase.kind === 'done' ? 'cover-export-done' : 'cover-export-partial'}>
      <span className="truncate" title={saved.fileName}>{phase.files.length === 1 ? t('cover.saved', { name: saved.fileName }) : t('coverFlow.saved', { count: phase.files.length })}</span>
      <Button variant="ghost" type="button" size="sm" onClick={() => void window.allay.cover.reveal(saved.id)}>{t('cover.reveal')}</Button>
    </div>}
  </div>;
}

export function CoverExportDialog({ onClose }: { onClose(): void }) {
  const { t, i18n } = useTranslation();
  const template = useProjectStore((s) => s.template);
  const params = useProjectStore((s) => s.params);
  const output = useProjectStore((s) => s.output);
  const shader = useProjectStore((s) => s.shader);
  const revision = useProjectStore((s) => s.revision);
  const projectName = useProjectStore((s) => s.name);
  const playhead = useTransportStore((s) => s.time);
  const doc = template?.animation?.doc;
  const cover = doc?.cover;
  const time = cover ? cover.t : snapCoverTime(playhead, output.fps, doc ? docDuration(doc) : Number.POSITIVE_INFINITY);
  const [format, setFormat] = useState<CoverFormat>('png');
  const parts = useMemo(() => coverParts(doc), [doc]);
  const [part, setPart] = useState<CoverPart>('all');
  const [transparent, setTransparent] = useState(!cover);
  const [background, setBackground] = useState('#000000');
  const [quality, setQuality] = useState(92);
  const [width, setWidth] = useState(() => String(outputSize(output).width));
  const [height, setHeight] = useState(() => String(outputSize(output).height));
  const fallbackName = doc?.name ?? (template ? localized(template.manifest.name, i18n.language) : 'cover');
  const [fileName, setFileName] = useState(() => coverFileName(projectName, fallbackName));
  const [mode, setMode] = useState<RenderMode>('realtime');
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [batch, setBatch] = useState(false);
  const [selection, setSelection] = useState<BatchSelection>({ versions: ['current'], sizes: ['native'], layered: false });
  const [reframe, setReframe] = useState(true);
  const [inspect, setInspect] = useState(0);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const drafts = useMemo(() => coverDrafts(doc, output, time), [doc, output, time]);
  const source = useMemo<CoverSource | null>(() => template && ({
    template, params, shader, locale: i18n.language, reframe, quality, mode,
  }), [template, params, shader, i18n.language, reframe, quality, mode]);
  const layered = batch && selection.layered;
  const cutout = !layered && transparentPart(part);
  const opaque = !cutout && (format === 'jpg' || !transparent);
  const picked = !batch || selection.sizes.includes('chosen');
  const sizeValid = !picked || validCoverSize(width, height);
  const { items, unavailable } = useMemo(() => coverPlan({
    drafts, width: Number(width), height: Number(height), part, format, background: opaque ? background : null,
    fileName: fileName.trim(), batch: batch ? selection : null,
  }), [drafts, width, height, part, format, opaque, background, fileName, batch, selection]);
  const changedAspect = items.some((item) => !sameAspect(item, item.draft.output));
  const nameOk = CoverNameSchema.safeParse(fileName).success && (!batch || CoverBatchSchema.safeParse(items.map(({ format, suggestedName }) => ({ format, suggestedName }))).success);
  const busy = phase.kind === 'working';
  const incompatible = !!shader?.enabled && mode !== 'realtime';
  const valid = source && sizeValid && nameOk && !incompatible && !unavailable.length && items.length > 0 && !busy;
  const atPlayhead = cover ? Math.abs(snapCoverTime(playhead, output.fps, docDuration(doc)) - cover.t) < 1e-6 : true;
  const index = Math.max(0, Math.min(inspect, items.length - 1));
  // 文件名不影响画面。改文件名时不丢掉已经算完的路径追踪校对图。
  const item = items[index];
  const draft = item?.draft, w = item?.width, h = item?.height, layer = item?.part, type = item?.format, fill = item?.background;
  const proof = useMemo(() => sizeValid && !incompatible && draft && w && h && layer && type && fill !== undefined
    ? [{ draft, width: w, height: h, part: layer, format: type, background: fill, suggestedName: '' }] : [],
  [sizeValid, incompatible, draft, w, h, layer, type, fill]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || !source || running.current) return;
    const abort = new AbortController();
    const files: SavedCover[] = [];
    const stamp = currentStamp();
    const total = items.length;
    let current = '';
    running.current = abort;
    setPhase({ kind: 'working', total, progress: null });
    try {
      await saveCoverPlan(items, source, batch, abort.signal, (progress) => {
        current = progress.item.suggestedName;
        setPhase({ kind: 'working', total, progress });
      }, (saved) => files.push(saved), () => revision === useProjectStore.getState().revision && stamp === currentStamp() && i18next.language === source.locale);
      setPhase(files.length ? { kind: 'done', files } : { kind: 'idle' });
    } catch (error) {
      if (abort.signal.aborted) {
        setPhase(files.length ? { kind: 'canceled', files, message: t('coverFlow.canceled') } : { kind: 'idle' });
      } else {
        const message = coverProblemText(error);
        setPhase({ kind: 'failed', files, message: batch && current ? `${current} · ${message}` : message });
      }
    } finally { running.current = null; }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="h-[646px] w-[1020px]" data-testid="cover-export" showClose={!busy} closeLabel={t('cover.close')}>
        <DialogTitle>{t('cover.commands.export')}</DialogTitle>
        <form onSubmit={(e) => void submit(e)} onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); }} className="flex min-h-0 flex-1 flex-col gap-3 text-xs text-fg-muted">
          <div className="flex min-h-0 flex-1 gap-5">
            <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
              {busy ? <div className="m-auto w-full max-w-sm"><Status phase={phase} /></div> : <>
                {batch && items.length > 0 && <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2">
                  <span>{t('coverFlow.proofItem')}</span>
                  <EnumField label={t('coverFlow.proofItem')} testId="cover-batch-inspect" value={String(index)}
                    options={items.map((item, i) => ({ value: String(i), label: `${item.suggestedName}.${item.format}` }))}
                    onChange={(key) => setInspect(Number(key))} />
                </div>}
                {source && <CoverProof items={proof} source={source} />}
              </>}
            </div>
            <div inert={busy} className="w-[374px] shrink-0 overflow-y-auto px-1"
              onClickCapture={() => { if (!busy && phase.kind !== 'idle') setPhase({ kind: 'idle' }); }}>
              <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5 pb-2">
                <span>{t('coverFlow.batch')}</span>
                <BooleanField label={t('coverFlow.batch')} testId="cover-batch-toggle" value={batch}
                  onChange={(v) => { setBatch(v); setInspect(0); }} />
                {batch && <CoverBatchFields drafts={drafts} value={selection} change={(next) => { setSelection(next); setInspect(0); }} />}
                {batch && !items.length && !unavailable.length && <p className="col-span-2 text-warning">{t('coverFlow.empty')}</p>}
                {!layered && parts.length > 1 && <>
                  <span>{t('cover.parts.label')}</span>
                  <EnumField label={t('cover.parts.label')} testId="cover-export-part" value={part}
                    options={parts.map((value) => ({ value, label: t(`cover.parts.${value}`) }))}
                    onChange={(value) => {
                      const next = parts.find((p) => p === value);
                      if (next) setPart(next);
                    }} />
                </>}
                {unavailable.length > 0 && <p className="col-span-2 text-warning">{t('coverFlow.unavailable', { names: unavailable.join(', ') })}</p>}
                {(cutout || layered) && <p className="col-span-2 text-fg-muted">{t('coverFlow.cutout')}</p>}
                <span>{t('cover.format')}</span>
                <div inert={cutout}>
                  <EnumField label={t('cover.format')} testId="cover-export-format" value={cutout ? 'png' : format}
                    options={COVER_FORMATS.map((f) => ({ value: f, label: t(`cover.formats.${f}`) }))} onChange={(v) => setFormat(v as CoverFormat)} />
                </div>
                {(cutout || format === 'png') && <>
                  <span>{t('cover.transparent')}</span>
                  <div inert={cutout}><BooleanField value={cutout || transparent} onChange={setTransparent} label={t('cover.transparent')} testId="cover-export-transparent" /></div>
                </>}
                {opaque && <>
                  <span>{t('cover.background')}</span>
                  <ColorField value={background} onChange={setBackground} label={t('cover.background')} testId="cover-export-background" />
                </>}
                {!cutout && format === 'jpg' && <>
                  <span>{t('cover.quality')}</span>
                  <ScrubNumberField value={quality} min={50} max={100} step={1} label={t('cover.quality')} testId="cover-export-quality" onChange={(v) => setQuality(Math.round(v))} />
                </>}
                {picked && <CoverSizeFields idPrefix="cover-export" width={width} height={height} onChange={(w, h) => { setWidth(w); setHeight(h); }} />}
                {sizeValid && changedAspect && (cover ? <>
                  <span>{t('coverFlow.reframe')}</span>
                  <BooleanField label={t('coverFlow.reframe')} value={reframe} onChange={setReframe} testId="cover-export-reframe" />
                  <p className="col-span-2 text-fg-subtle">{t('coverFlow.reframeHint')}</p>
                </> : <p className="col-span-2 text-fg-subtle">{t('cover.aspectHint')}</p>)}
                <span>{t('cover.render')}</span>
                <EnumField label={t('cover.render')} testId="cover-export-render" value={mode}
                  options={(Object.keys(RENDER_SAMPLES) as RenderMode[]).map((m) => ({ value: m, label: t(`cover.renders.${m}`) }))} onChange={(v) => setMode(v as RenderMode)} />
                {incompatible ? <p className="col-span-2 text-warning" role="alert" data-testid="cover-shader-conflict">{t('coverFlow.conflict')}</p> :
                  mode !== 'realtime' ? <p className="col-span-2 text-fg-subtle">{t('cover.renderHint')}</p> :
                  shader?.enabled && <p className="col-span-2 wrap-anywhere text-fg-muted" data-testid="cover-shader-status">
                    {t('coverFlow.shader', { name: shader.name })} {shader.sky && !cutout && t('coverFlow.sky')}
                  </p>}
                <span>{t('cover.frame')}</span>
                <div className="flex items-center gap-2">
                  <span className="num" data-testid="cover-export-time">{t('cover.at', { seconds: time.toFixed(2) })}</span>
                  {cover && !atPlayhead && <Button variant="ghost" type="button" size="sm" data-testid="cover-export-use-playhead" onClick={() => trigger('coverSetTime')}>{t('cover.usePlayhead')}</Button>}
                </div>
                <label htmlFor="cover-export-name">{t('cover.fileName')}</label>
                <Input id="cover-export-name" required value={fileName} maxLength={120} onChange={(e) => setFileName(e.target.value)} />
                {!nameOk && items.length > 0 && <p className="col-span-2 text-warning">{t('coverFlow.badName')}</p>}
                {doc && <p className="col-span-2 text-fg-subtle">{t('coverFlow.passes')}</p>}
              </div>
            </div>
          </div>
          <DialogFooter className="items-center">
            <div className="mr-auto min-w-0">{!busy && <Status phase={phase} />}</div>
            <Button variant="ghost" type="button" data-testid="cover-export-cancel" onClick={() => (busy ? running.current?.abort() : onClose())}>
              {t(phase.kind === 'done' ? 'cover.close' : 'anim.menu.cancel')}
            </Button>
            <Button type="submit" data-testid="cover-export-start" disabled={!valid}>
              {busy ? t('cover.exporting') : batch ? t('coverFlow.exportCount', { count: items.length }) : t('cover.exportButton')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

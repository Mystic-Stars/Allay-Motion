// 导出封面（docs/cover-maker.md 6）：把当前画面的某一刻渲染成 PNG（可透明）或 JPG，交给主进程保存。
// 模板、动画、封面都能用：封面取文档里的 cover.t，其他取播放头所在的帧。
import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { Input } from '@allay/ui/components/misc';
import { BooleanField, ColorField, EnumField, ScrubNumberField } from '@allay/ui/editor';
import i18next from 'i18next';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { snapCoverTime } from '../../../shared/animation/cover';
import { docDuration } from '../../../shared/animation/resolve';
import { COVER_FORMATS, COVER_MAX_EDGE, coverDimension, isSafeFileName, safeFileName, type CoverFormat } from '../../../shared/cover';
import { trigger } from '../../app/registry';
import { useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { localized } from '../../templates/catalog';
import { encodeCover, renderCover } from './render';
import { CoverSizeFields, validCoverSize } from './SizeFields';

type Phase = { kind: 'idle' } | { kind: 'working' } | { kind: 'done'; id: string; fileName: string } | { kind: 'failed'; message: string };

/** 缺省文件名：工程名，没有时用文档名或模板名；去掉文件名里不能有的字符 */
export function coverFileName(projectName: string | null, fallback: string): string {
  const raw = safeFileName(projectName ?? fallback).trim().slice(0, 120);
  return raw || 'cover';
}

export function CoverExportDialog({ onClose }: { onClose(): void }) {
  const { t } = useTranslation();
  const template = useProjectStore((s) => s.template);
  const params = useProjectStore((s) => s.params);
  const output = useProjectStore((s) => s.output);
  const projectName = useProjectStore((s) => s.name);
  const playhead = useTransportStore((s) => s.time);
  const doc = template?.animation?.doc;
  const cover = doc?.cover;
  const time = cover ? cover.t : snapCoverTime(playhead, output.fps, doc ? docDuration(doc) : Number.POSITIVE_INFINITY);

  const [format, setFormat] = useState<CoverFormat>('png');
  const [transparent, setTransparent] = useState(!cover);
  const [background, setBackground] = useState('#000000');
  const [quality, setQuality] = useState(92);
  const fits = Math.max(output.width, output.height) <= COVER_MAX_EDGE;
  const [width, setWidth] = useState(String(fits ? output.width : coverDimension(output.width * (COVER_MAX_EDGE / Math.max(output.width, output.height)))));
  const [height, setHeight] = useState(String(fits ? output.height : coverDimension(output.height * (COVER_MAX_EDGE / Math.max(output.width, output.height)))));
  const fallbackName = doc?.name ?? (template ? localized(template.manifest.name, i18next.language) : 'cover');
  const [fileName, setFileName] = useState(() => coverFileName(projectName, fallbackName));
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });

  const opaque = format === 'jpg' || !transparent;
  const nameOk = fileName.trim().length > 0 && isSafeFileName(fileName);
  const valid = !!template && validCoverSize(width, height) && nameOk && phase.kind !== 'working';
  const atPlayhead = cover ? Math.abs(snapCoverTime(playhead, output.fps, docDuration(doc)) - cover.t) < 1e-6 : true;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || !template) return;
    setPhase({ kind: 'working' });
    try {
      const img = await renderCover({ source: template, params, width: Number(width), height: Number(height), fps: output.fps, t: time, locale: i18next.language, background: opaque ? background : null });
      const bytes = await encodeCover(img, format, { opaque, jpgQuality: quality });
      const result = await window.allay.cover.save({ format, bytes, suggestedName: fileName.trim() });
      if ('canceled' in result) setPhase({ kind: 'idle' });
      else if (result.ok) setPhase({ kind: 'done', id: result.id, fileName: result.fileName });
      else setPhase({ kind: 'failed', message: t('cover.errors.write') });
    } catch (error) {
      console.error('[cover] export failed', error);
      setPhase({ kind: 'failed', message: t('cover.errors.render') });
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && phase.kind !== 'working' && onClose()}>
      <DialogContent className="w-[460px]" data-testid="cover-export">
        <DialogTitle>{t('cover.commands.export')}</DialogTitle>
        <form onSubmit={(e) => void submit(e)} onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); }} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 text-xs text-fg-muted">
          <span>{t('cover.format')}</span>
          <EnumField label={t('cover.format')} testId="cover-export-format" value={format} options={COVER_FORMATS.map((f) => ({ value: f, label: t(`cover.formats.${f}`) }))} onChange={(v) => setFormat(v as CoverFormat)} />
          {format === 'png' && (
            <>
              <span>{t('cover.transparent')}</span>
              <BooleanField value={transparent} onChange={setTransparent} label={t('cover.transparent')} testId="cover-export-transparent" />
            </>
          )}
          {opaque && (
            <>
              <span>{t('cover.background')}</span>
              <ColorField value={background} onChange={setBackground} label={t('cover.background')} testId="cover-export-background" />
            </>
          )}
          {format === 'jpg' && (
            <>
              <span>{t('cover.quality')}</span>
              <ScrubNumberField value={quality} min={50} max={100} step={1} label={t('cover.quality')} testId="cover-export-quality" onChange={(v) => setQuality(Math.round(v))} />
            </>
          )}
          <CoverSizeFields idPrefix="cover-export" width={width} height={height} onChange={(w, h) => { setWidth(w); setHeight(h); }} />
          {(Number(width) / Number(height)).toFixed(3) !== (output.width / output.height).toFixed(3) && <p className="col-start-2 text-fg-subtle">{t('cover.aspectHint')}</p>}
          <span>{t('cover.frame')}</span>
          <div className="flex items-center gap-2">
            <span className="num" data-testid="cover-export-time">{t('cover.at', { seconds: time.toFixed(2) })}</span>
            {cover && !atPlayhead && (
              <Button variant="ghost" type="button" size="sm" data-testid="cover-export-use-playhead" onClick={() => trigger('coverSetTime')}>{t('cover.usePlayhead')}</Button>
            )}
          </div>
          <label htmlFor="cover-export-name">{t('cover.fileName')}</label>
          <Input id="cover-export-name" required value={fileName} maxLength={120} onChange={(e) => setFileName(e.target.value)} />
          {phase.kind === 'done' && (
            <p className="col-span-2 flex items-center gap-2 text-fg" role="status" data-testid="cover-export-done">
              {t('cover.saved', { name: phase.fileName })}
              <Button variant="ghost" type="button" size="sm" onClick={() => void window.allay.cover.reveal(phase.id)}>{t('cover.reveal')}</Button>
            </p>
          )}
          {phase.kind === 'failed' && <p className="col-span-2 text-danger" role="alert" data-testid="cover-export-error">{phase.message}</p>}
          <DialogFooter className="col-span-2">
            <Button variant="ghost" type="button" disabled={phase.kind === 'working'} onClick={onClose}>{t(phase.kind === 'done' ? 'cover.close' : 'anim.menu.cancel')}</Button>
            <Button type="submit" data-testid="cover-export-start" disabled={!valid}>{t(phase.kind === 'working' ? 'cover.exporting' : 'cover.exportButton')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// 选取系统文件控件授予的单个文件，不取路径，不写入素材库。只有最后一次确认会改工程。
import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { BooleanField } from '@allay/ui/editor';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { round } from '../../../../shared/animation/edit';
import type { MotionRole } from '../../../../shared/animation/motion-clips';
import type { AnimationDoc, AnimProp } from '../../../../shared/animation/schema';
import { useProjectStore, withOrigin } from '../../../stores/projectStore';
import { useTransportStore } from '../../../stores/transportStore';
import { editDuration, editTime } from '../composition';
import { easeEval } from '../easeEval';
import { Group } from '../InspectorFields';
import { currentAnimation, replaceDoc } from '../source';
import { useAnimationUi } from '../uiState';
import { CaptureFields, CaptureFigure } from './CaptureFields';
import { captureWindow, placeCapture, supportsCapture } from './place';
import { openCapture, type CaptureSession, type CaptureState } from './session';

interface Target { doc: AnimationDoc; layer: MotionRole }

function CaptureDialog({ doc, layer, close }: Target & { close(): void }) {
  const { t } = useTranslation();
  const fileInput = useRef<HTMLInputElement>(null);
  const session = useRef<CaptureSession | null>(null);
  const [filename, setFilename] = useState('');
  const [view, setView] = useState<CaptureState>({});
  const [mode, setMode] = useState<'keys' | 'instance'>('keys');
  const [still, setStill] = useState(layer.action === 'idle');
  const [extend, setExtend] = useState(false);
  const [issue, report] = useState('');
  const [start] = useState(() => ({ doc, at: round(editTime()), duration: editDuration(doc), source: currentAnimation()?.source }));
  const template = useProjectStore((s) => s.template);
  const inside = useAnimationUi((s) => s.inside);
  const stale = template !== start.source || doc !== start.doc || !!template?.animation?.issues.length;
  useEffect(() => () => session.current?.close(), []);
  const { summary, settings, clip, error } = view;
  const busy = !!filename && !clip && !error;
  const at = start.at;
  const { until, end, before, exceeds, withinLayer } = captureWindow(layer, at, clip?.length ?? 0, start.duration);
  const canExtend = !inside && typeof doc.duration === 'number' && withinLayer;
  const outside = before || !withinLayer || (exceeds && !(canExtend && extend));
  const fits = settings && summary ? Math.floor((until - at + 0.00005) / summary.interval) : 0;
  const linked = clip && Object.keys(clip.tracks).some((p) => layer.links?.[p as AnimProp]);
  const submit = () => {
    if (stale || outside || layer.locked || !clip || currentAnimation()?.source !== start.source) return;
    const name = filename.replace(/\.bvh$/i, '').trim().slice(0, 60) || t('poseFlow.title');
    const next = placeCapture(start.doc, clip, { layer: layer.id, duration: start.duration, at, mode, name, still, extend: canExtend && extend }, easeEval);
    if ('error' in next) {
      report(next.error === 'tooMany' ? 'keyLimit' : ['linked', 'full', 'unchanged'].includes(next.error) ? next.error : 'apply');
      return;
    }
    if (withOrigin({ labelKey: 'poseFlow.title', source: 'ui' }, () => replaceDoc(next.doc))) close();
    else report('apply');
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent className={summary ? 'w-[850px] gap-3' : 'w-[470px]'} closeLabel={t('anim.menu.cancel')} data-testid="pose-dialog">
        <DialogTitle>{t('poseFlow.title')}</DialogTitle>
        <DialogDescription>{t('poseFlow.intro', { name: layer.name, time: at.toFixed(3) })}</DialogDescription>
        <div className="flex items-center gap-2">
          <input hidden type="file" accept=".bvh" data-testid="pose-file" aria-label={t('poseFlow.choose')} ref={fileInput}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (!file) return;
              session.current?.close();
              setFilename(file.name);
              setView({});
              setExtend(false);
              report('');
              session.current = openCapture(file, setView);
            }} />
          <Button variant="secondary" data-testid="pose-choose" onClick={() => fileInput.current?.click()}>{t('poseFlow.choose')}</Button>
          <span className="min-w-0 truncate" title={filename}>{filename}</span>
          {summary && <span className="num shrink-0 text-xs text-fg-muted">{t('poseFlow.stats', {
            frames: summary.frames, fps: Number((1 / summary.interval).toFixed(2)), joints: summary.names.length,
          })}</span>}
        </div>
        <div className="min-h-0 overflow-y-auto p-1" aria-busy={busy}>
          {summary && settings ? (
            <div className="grid grid-cols-[218px_minmax(0,1fr)] gap-5">
              <div className="flex flex-col gap-3">
                {clip ? <CaptureFigure clip={clip} /> : (
                  <div className="flex min-h-36 items-center justify-center rounded-md bg-well p-3 text-fg-muted">
                    {busy ? t('poseFlow.loading') : t('poseFlow.unavailable')}
                  </div>
                )}
                <p className="text-xs leading-snug text-fg-muted">{t(mode === 'keys' ? 'poseFlow.keysHint' : 'poseFlow.instanceHint')}</p>
                {layer.action !== 'still' && (
                  <div className="flex min-h-6 items-center gap-2">
                    <BooleanField value={still} label={t('poseFlow.still')} testId="pose-still" onChange={setStill} />
                    <span className="leading-tight">{t('poseFlow.still')}</span>
                  </div>
                )}
                {clip && exceeds && canExtend && (
                  <div className="flex min-h-6 items-center gap-2">
                    <BooleanField value={extend} label={t('poseFlow.extend', { time: end })} testId="pose-extend" onChange={setExtend} />
                    <span className="leading-tight">{t('poseFlow.extend', { time: end })}</span>
                  </div>
                )}
                {fits >= 1 && settings.first + fits < settings.last && (
                  <Button size="sm" variant="secondary" data-testid="pose-fit"
                    onClick={() => { report(''); session.current?.update({ ...settings, last: settings.first + fits }); }}>
                    {t('poseFlow.fit')}
                  </Button>
                )}
                {linked && <p className="text-xs leading-snug text-warning">{t('poseFlow.linked')}</p>}
                {(layer.ik || layer.gaze || layer.motionClips || layer.overlays || layer.face) && <p className="text-xs leading-snug text-warning">{t('poseFlow.constraints')}</p>}
              </div>
              <CaptureFields summary={summary} settings={settings} mode={mode} changeMode={(next) => { setMode(next); report(''); }}
                update={(next) => { report(''); session.current?.update(next); }} />
            </div>
          ) : <p className="leading-snug text-fg-muted">{t('poseFlow.limits')}</p>}
        </div>
        {busy && <span role="status" className={summary ? 'sr-only' : 'text-fg-muted'}>{t('poseFlow.loading')}</span>}
        {(stale || error || issue || (clip && outside)) && (
          <p role="alert" className="leading-snug text-danger" data-testid="pose-error">
            {t(`poseFlow.errors.${stale ? 'stale' : error || issue || 'outside'}`)}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={close}>{t('anim.menu.cancel')}</Button>
          <Button variant="secondary" data-testid="pose-apply" disabled={!clip || stale || outside || layer.locked} onClick={submit}>
            {t(mode === 'keys' ? 'poseFlow.applyKeys' : 'poseFlow.applyInstance')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PoseImport({ doc, layer }: Target) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  if (!supportsCapture(layer)) return null;
  return (
    <Group id="pose-import" title={t('poseFlow.title')}>
      <Button variant="secondary" className="w-full" data-testid="pose-import" disabled={layer.locked}
        onClick={() => { useTransportStore.getState().setPlaying(false); setOpen(true); }}>{t('poseFlow.open')}</Button>
      {open && <CaptureDialog doc={doc} layer={layer} close={() => setOpen(false)} />}
    </Group>
  );
}

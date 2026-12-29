import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@allay/ui/components/dialog';
import { ICON } from '@allay/ui/lib/icons';
import { ArrowClockwise, Copy, Crosshair, Eye, Warning } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { qualityChecklist } from '../../../shared/animation/quality-notes';
import { observed, type QualityIssue } from '../../../shared/animation/quality-timeline';
import { docDuration } from '../../../shared/animation/resolve';
import { sceneOf } from '../../../shared/animation/scene3d';
import { copyText } from '../../app/diagnostics';
import { useProjectStore } from '../../stores/projectStore';
import { useResourceStore } from '../../stores/resourceStore';
import { useTransportStore } from '../../stores/transportStore';
import { openProjectMedia } from '../project/media';
import { currentReview, locateIssue, repairIssue, runReview, type Review, type ReviewSource } from './qualityReview';

type Scope = 'full' | 'work' | 'near';
type Filter = 'all' | 'verified' | 'estimate';
type Notice = 'busy' | 'done' | 'copied' | 'failedCopy' | 'failedRepair';
const PAGE = 40;

export function QualityDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const project = useProjectStore((s) => s.template);
  const output = useProjectStore((s) => s.output);
  const revision = useProjectStore((s) => s.revision);
  const stamp = useResourceStore((s) => s.state?.stamp ?? '');
  const [start] = useState(() => ({ id: project?.ref.id, time: useTransportStore.getState().time }));
  const [scope, setScope] = useState<Scope>('full');
  const [pass, setPass] = useState(0);
  const [notice, setNotice] = useState<Notice>();
  const [busy, setBusy] = useState(false);
  const animation = project?.animation;
  const doc = animation?.doc;
  const active = !!doc && !doc.cover && project?.ref.id === start.id;
  useEffect(() => { if (!active) onClose(); }, [active, onClose]);
  if (!active || !doc) return null;
  const selected = scope === 'work' && !doc.workArea ? 'full' : scope;
  const apply = async (review: Review, issue: QualityIssue) => {
    if (busy) return;
    setBusy(true);
    try {
      setNotice(await repairIssue(review, issue) ? 'done' : 'failedRepair');
    } catch {
      setNotice('failedRepair');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent closeLabel={t('common.close')} className="w-[720px] gap-3" data-testid="quality-dialog">
        <DialogTitle>{t('qaFlow.title')}</DialogTitle>
        <DialogDescription>{t('qaFlow.intro')}</DialogDescription>
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t('qaFlow.range')}>
          {(['full', 'work', 'near'] as const).map((value) => (
            <Button key={value} variant="ghost" size="sm" aria-pressed={selected === value}
              disabled={busy || (value === 'work' && !doc.workArea)} data-testid={`qa-range-${value}`}
              onClick={() => { setNotice(undefined); setScope(value); }}>
              {t(`qaFlow.scope.${value}`)}
            </Button>
          ))}
          <Button variant="secondary" size="sm" disabled={busy} className="ml-auto" data-testid="qa-recheck"
            onClick={() => { setNotice(undefined); setPass(pass + 1); }}>
            <ArrowClockwise size={ICON.sm} />
            {t('qaFlow.recheck')}
          </Button>
        </div>
        {!!animation?.issues.length && <p role="alert" className="text-warning">{t('qaFlow.draft')}</p>}
        {notice && <p role="status" className="text-fg-muted">{t(`qaFlow.${notice}`)}</p>}
        <ReviewList key={JSON.stringify([revision, stamp, selected, pass])} doc={doc} revision={revision} stamp={stamp} output={output}
          scope={selected} time={start.time} onClose={onClose} onApply={apply} onNotice={setNotice} busy={busy} canEdit={!animation?.issues.length} />
      </DialogContent>
    </Dialog>
  );
}

interface ReviewProps extends ReviewSource {
  scope: Scope;
  time: number;
  onClose: () => void;
  onApply: (review: Review, issue: QualityIssue) => Promise<void>;
  onNotice: (notice: Notice) => void;
  busy: boolean;
  canEdit: boolean;
}

function ReviewList({ doc, output, revision, stamp, scope, time, onClose, onApply, onNotice, busy, canEdit }: ReviewProps) {
  const { t } = useTranslation();
  const [result, setResult] = useState<Review | null>();
  const [progress, setProgress] = useState(0);
  const [filter, setFilter] = useState<Filter>('all');
  const [limit, setLimit] = useState(PAGE);
  const [confirm, setConfirm] = useState<QualityIssue>();
  useEffect(() => {
    let active = true;
    const duration = docDuration(doc);
    const center = Math.min(duration, time);
    const range = scope === 'work' && doc.workArea ? { from: doc.workArea.from, to: Math.min(duration, doc.workArea.to) }
      : scope === 'near' ? { from: Math.max(0, center - 2), to: Math.min(duration, center + 2) }
        : { from: 0, to: duration };
    const timer = setTimeout(() => {
      void runReview({ doc, output, revision, stamp }, range, () => active, setProgress)
        .then((review) => { if (active) setResult(review); }, () => { if (active) setResult(null); });
    }, 0);
    return () => { active = false; clearTimeout(timer); };
  }, [doc, output, revision, stamp, scope, time]);

  if (result === undefined) return <p className="num py-8 text-center text-fg-muted" role="status">{t('qaFlow.scanning', { progress: Math.floor(progress * 100) })}</p>;
  if (!result) return <p role="alert" className="py-4 text-danger">{t('qaFlow.failed')}</p>;
  const { report, media } = result;
  const verified = report.issues.filter((i) => observed(i.code)).length;
  const counts = { all: report.issues.length, verified, estimate: report.issues.length - verified };
  const shown = report.issues.filter((i) => filter === 'all' || observed(i.code) === (filter === 'verified'));
  const names = new Map(doc.layers.map((l) => [l.id, l.name]));
  const jump = (issue: QualityIssue, side: boolean) => {
    if (locateIssue(result, issue, side)) onClose();
    else onNotice('busy');
  };
  const copy = () => {
    try {
      onNotice(currentReview(result) && copyText(qualityChecklist(doc, shown)) ? 'copied' : 'failedCopy');
    } catch {
      onNotice('failedCopy');
    }
  };
  const warnings = [
    report.skippedScript && 'script',
    report.sparse && 'sparse',
    report.limited && 'limited',
    result.partialMedia && 'partialMedia',
    result.partialGround && 'partialGround',
  ].filter(Boolean);
  return (
    <>
      <div className="flex items-center gap-1" role="group" aria-label={t('qaFlow.filter')}>
        {(['all', 'verified', 'estimate'] as const).map((what) => (
          <Button key={what} variant="ghost" size="sm" aria-pressed={what === filter}
            onClick={() => { setFilter(what); setLimit(PAGE); setConfirm(undefined); }}>
            {t(`qaFlow.${what}`)} <span className="num">{counts[what]}</span>
          </Button>
        ))}
        <span className="num ml-auto text-xs text-fg-subtle">{t('qaFlow.sampled', { total: report.samples })}</span>
      </div>
      {warnings.length > 0 && <p role="status" className="text-xs text-fg-muted">{warnings.map((w) => t(`qaFlow.${w}`)).join(' ')}</p>}
      {shown.length === 0 ? (
        <p className="rounded-lg bg-well px-3 py-8 text-center text-fg-muted" role="status" data-testid="qa-empty">
          {t(filter === 'all' ? 'qaFlow.empty' : 'qaFlow.emptyFilter')}
        </p>
      ) : (
        <ol className="min-h-0 divide-y divide-divider overflow-auto rounded-lg bg-well px-3" data-testid="qa-issues">
          {shown.slice(0, limit).map((issue, i) => {
            const { code, layer, other, repair } = issue;
            const item = issue.media === undefined ? undefined : media[issue.media];
            const title = t(`qaFlow.issue.${code}`);
            const ids = [layer, other].flatMap((id) => id ? [names.get(id) ?? id] : []);
            const inspectSide = (code === 'body' || code === 'weapon' || code === 'float' || code === 'slide') && layer && sceneOf(doc, layer);
            const amount = code === 'offset' ? String(issue.amount) : issue.amount?.toFixed(2) ?? '';
            const action = repair && canEdit && !(repair.type === 'ground' && result.partialGround) ? repair.type : null;
            return (
              <li key={i} className="flex flex-wrap items-center gap-2 py-2.5" data-testid={`qa-${code}`}>
                <div className="w-24 shrink-0 self-start">
                  <span className="num block">{issue.at.toFixed(3)} s</span>
                  <span className="num text-xs text-fg-subtle">{t('qaFlow.frame', { n: Math.round(issue.at * output.fps) })}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 font-medium">
                    {observed(code) ? <Warning className="text-warning" size={ICON.sm} /> : <Eye className="text-fg-subtle" size={ICON.sm} />}
                    {title}
                    <span className="text-xs font-normal text-fg-subtle">{t(observed(code) ? 'qaFlow.verified' : 'qaFlow.estimate')}</span>
                  </div>
                  <p className="truncate text-fg-muted" title={ids.join(' · ')}>{[...ids, item?.name, issue.sound].filter(Boolean).join(' · ') || t('qaFlow.main')}</p>
                  <p className="text-xs text-fg-subtle">{t(`qaFlow.detail.${code}`, { amount })}</p>
                </div>
                <div className="flex max-w-56 flex-wrap justify-end gap-1">
                  {item && <Button variant="secondary" size="sm" disabled={busy} onClick={() => {
                    if (!currentReview(result)) return onNotice('busy');
                    onClose();
                    openProjectMedia(item);
                  }}>{t('qaFlow.relink')}</Button>}
                  {action && confirm !== issue && <Button variant="secondary" size="sm" disabled={busy} onClick={() => setConfirm(issue)}>{t(`qaFlow.action.${action}`)}</Button>}
                  {inspectSide && <Button variant="ghost" size="sm" disabled={busy} onClick={() => jump(issue, true)}>{t('qaFlow.side')}</Button>}
                  <Button variant="secondary" size="sm" data-testid="qa-locate" disabled={busy} onClick={() => jump(issue, false)}>
                    <Crosshair size={ICON.sm} />{t('qaFlow.locate')}
                  </Button>
                </div>
                {action && confirm === issue && (
                  <div className="flex w-full items-center gap-2 rounded-md bg-control p-2">
                    <p className="flex-1">{t(`qaFlow.confirm.${action}`, { at: issue.at.toFixed(3) })}</p>
                    <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirm(undefined)}>{t('common.cancel')}</Button>
                    <Button variant="secondary" size="sm" disabled={busy} data-testid="qa-apply"
                      onClick={() => { setConfirm(undefined); void onApply(result, issue); }}>{t('qaFlow.apply')}</Button>
                  </div>
                )}
              </li>
            );
          })}
          {limit < shown.length && <li className="py-2"><Button variant="ghost" size="sm" onClick={() => setLimit(limit + PAGE)}>{t('qaFlow.more')}</Button></li>}
        </ol>
      )}
      <div className="flex items-center gap-3">
        <p className="flex-1 text-xs text-fg-subtle">{t('qaFlow.copyHint')}</p>
        <Button variant="secondary" size="sm" disabled={busy || !shown.length} onClick={copy}>
          <Copy size={ICON.sm} />{t('qaFlow.copy')}
        </Button>
      </div>
    </>
  );
}

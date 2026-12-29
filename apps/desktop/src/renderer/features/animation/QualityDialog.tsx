import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@allay/ui/components/dialog';
import { Input } from '@allay/ui/components/misc';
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
import { changeDecision, declined, reviewOutcome, type AppliedCorrection } from './qualityDecisions';
import { compareCut, currentReview, locateIssue, proposalFor, repairIssue, runReview, type Review, type ReviewSource } from './qualityReview';

type Scope = 'full' | 'work' | 'near';
type Filter = 'all' | 'verified' | 'estimate' | 'declined';
type Notice = 'busy' | 'copied' | 'failedCopy' | 'failedRepair' | 'dismissed' | 'restored';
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
  const [applied, setApplied] = useState<AppliedCorrection>();
  const [busy, setBusy] = useState(false);
  const animation = project?.animation;
  const doc = animation?.doc;
  const active = !!doc && !doc.cover && project?.ref.id === start.id;
  useEffect(() => { if (!active) onClose(); }, [active, onClose]);
  if (!active || !doc) return null;
  const work = doc.workArea && doc.workArea.from < docDuration(doc);
  const selected = scope === 'work' && !work ? 'full' : scope;
  const apply = async (review: Review, issue: QualityIssue) => {
    if (busy) return;
    setNotice(undefined);
    setApplied(undefined);
    setBusy(true);
    try {
      if (await repairIssue(review, issue)) setApplied({ before: review, issue });
      else setNotice('failedRepair');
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
              disabled={busy || (value === 'work' && !work)} data-testid={`qa-range-${value}`}
              onClick={() => { setNotice(undefined); setApplied(undefined); setScope(value); }}>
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
          scope={selected} time={start.time} onClose={onClose} onApply={apply} onNotice={setNotice} busy={busy} applied={applied} />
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
  applied?: AppliedCorrection;
}

function ReviewList({ doc, output, revision, stamp, scope, time, onClose, onApply, onNotice, busy, applied }: ReviewProps) {
  const { t } = useTranslation();
  const [result, setResult] = useState<Review | null>();
  const [progress, setProgress] = useState(0);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [confirm, setConfirm] = useState<QualityIssue>();
  const [manualCopy, setManualCopy] = useState('');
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
  const indices = new Map(report.issues.map((item, index) => [item, index]));
  const names = new Map(doc.layers.map((l) => [l.id, l.name]));
  const needle = query.trim().toLowerCase();
  const pending: QualityIssue[] = [], rejected: QualityIssue[] = [];
  for (const i of report.issues) {
    if (needle) {
      const match = /^#\d+$/.test(needle) ? indices.get(i) === Number(needle.slice(1)) :
        [i.layer, i.other, names.get(i.layer ?? ''), names.get(i.other ?? ''), i.sound, i.at.toFixed(3)].some((s) => s?.toLowerCase().includes(needle));
      if (!match) continue;
    }
    (declined(result, i) ? rejected : pending).push(i);
  }
  const verified = pending.filter((i) => observed(i.code)).length;
  const counts = { all: pending.length, verified, estimate: pending.length - verified, declined: rejected.length };
  const shown = filter === 'declined' ? rejected : pending.filter((i) => filter === 'all' || observed(i.code) === (filter === 'verified'));
  const jump = (issue: QualityIssue, side: boolean, point?: 'end' | 'sound') => {
    if (locateIssue(result, issue, side, point)) onClose();
    else onNotice('busy');
  };
  const decide = (issue: QualityIssue, reject: boolean) => {
    if (busy || !currentReview(result)) return onNotice('busy');
    changeDecision(result, issue, reject);
    setConfirm(undefined);
    setManualCopy('');
    setResult({ ...result });
    onNotice(reject ? 'dismissed' : 'restored');
    if (!reject && rejected.length === 1) setFilter('all');
  };
  const copy = () => {
    if (!currentReview(result)) return onNotice('busy');
    const text = qualityChecklist(doc, shown);
    try {
      if (copyText(text)) { setManualCopy(''); return onNotice('copied'); }
    } catch { /* 当前系统不允许复制时保留选区，供手动复制。 */ }
    setManualCopy(text);
    onNotice('failedCopy');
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
      {applied && revision === applied.before.revision + 1 && (
        <p className="text-fg-muted" role="status" data-testid="qa-outcome">{t(`qaFlow.outcome.${reviewOutcome(applied, result)}`)}</p>
      )}
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t('qaFlow.filter')}>
        {(['all', 'verified', 'estimate', 'declined'] as const).map((what) => (
          <Button key={what} variant="ghost" size="sm" aria-pressed={what === filter} data-testid={`qa-filter-${what}`}
            onClick={() => { setFilter(what); setLimit(PAGE); setConfirm(undefined); setManualCopy(''); }}>
            {t(`qaFlow.${what}`)} <span className="num">{counts[what]}</span>
          </Button>
        ))}
        <Input type="search" className="ml-auto h-6 w-44 text-xs" value={query} data-testid="qa-search"
          placeholder={t('qaFlow.search')} aria-label={t('qaFlow.search')} onChange={(event) => {
            setQuery(event.currentTarget.value);
            setLimit(PAGE);
            setConfirm(undefined);
            setManualCopy('');
          }} />
        <span className="num ml-1 text-xs text-fg-subtle">{t('qaFlow.sampled', { total: report.samples })}</span>
      </div>
      <details className="text-xs text-fg-muted">
        <summary className="cursor-pointer">{t('qaFlow.limits')}</summary>
        <p className="mt-1 max-h-20 overflow-auto leading-relaxed">{t('qaFlow.geometry')}</p>
      </details>
      {warnings.length > 0 && <p role="status" className="text-xs text-fg-muted">{warnings.map((w) => t(`qaFlow.${w}`)).join(' ')}</p>}
      {report.uncheckedFeet > 0 && <p className="text-xs text-fg-muted">{t('qaFlow.uncheckedFeet', { n: report.uncheckedFeet })}</p>}
      {shown.length === 0 ? (
        <p className="rounded-lg bg-well px-3 py-8 text-center text-fg-muted" role="status" data-testid="qa-empty">
          {t(filter !== 'all' ? 'qaFlow.emptyFilter' : rejected.length ? 'qaFlow.allDismissed' : needle ? 'qaFlow.emptyFilter' : 'qaFlow.empty')}
        </p>
      ) : (
        <ol className="min-h-0 divide-y divide-divider overflow-auto rounded-lg bg-well px-3" data-testid="qa-issues">
          {shown.slice(0, limit).map((issue) => {
            const { code, layer, other, until } = issue;
            const item = issue.media === undefined ? undefined : media[issue.media];
            const title = t(`qaFlow.issue.${code}`);
            const ids = [layer, other].flatMap((id) => id ? [`${names.get(id) ?? id} (#${id})`] : []);
            const inspectSide = (code === 'body' || code === 'weapon' || code === 'float' || code === 'slide') && layer && sceneOf(doc, layer);
            const amount = code === 'offset' ? String(issue.amount) : issue.amount?.toFixed(2) ?? '';
            const repair = filter === 'declined' ? undefined : proposalFor(result, issue);
            const action = repair?.type;
            const source = layer && doc.layers.find((l) => l.id === layer);
            const current = issue.sound ? doc.sounds.find((s) => s.id === issue.sound)?.at : undefined;
            const before = repair?.type === 'ground' ? (source && typeof source.props.y === 'number' ? source.props.y : 0) : current;
            const after = repair?.type === 'ground' ? repair.y : repair?.type === 'sound' ? repair.at : undefined;
            const label = [...ids, item?.name, issue.sound].filter(Boolean).join(' · ') || t('qaFlow.main');
            const global = item && !issue.sound && !layer;
            return (
              <li key={indices.get(issue)} className="flex flex-wrap items-center gap-2 py-2.5" data-testid={`qa-${code}`} data-index={indices.get(issue)} aria-label={title + ' · ' + label}>
                <div className="w-24 shrink-0 self-start">
                  <span className="num block text-xs text-fg-subtle" title={t('qaFlow.index')}>#{indices.get(issue)}</span>
                  {global ? <span className="text-xs text-fg-muted">{t('qaFlow.project')}</span> : <>
                    <span className="num block">{issue.at.toFixed(3)} s</span>
                    <span className="num text-xs text-fg-subtle">{t('qaFlow.frame', { n: Math.round(issue.at * output.fps) })}</span>
                    {until !== undefined && <Button variant="link" className="num block h-auto p-0 text-xs" disabled={busy}
                      title={t('qaFlow.end')} data-testid="qa-end" onClick={() => jump(issue, false, 'end')}>{t('qaFlow.until', { at: until.toFixed(3) })}</Button>}
                  </>}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 font-medium">
                    {observed(code) ? <Warning className="text-warning" size={ICON.sm} /> : <Eye className="text-fg-subtle" size={ICON.sm} />}
                    {title}
                    <span className="text-xs font-normal text-fg-subtle">{t(observed(code) ? 'qaFlow.verified' : 'qaFlow.estimate')}</span>
                  </div>
                  <p className="truncate text-fg-muted" title={label}>{label}</p>
                  <p className="text-xs text-fg-subtle">{t(`qaFlow.detail.${code}`, { amount })}</p>
                  {code === 'offset' && current !== undefined && (
                    <Button variant="link" className="num h-auto p-0 text-xs" disabled={busy} data-testid="qa-sound"
                      onClick={() => jump(issue, false, 'sound')}>{t('qaFlow.soundStart', { at: current.toFixed(3) })}</Button>
                  )}
                </div>
                <div className="flex max-w-56 flex-wrap justify-end gap-1">
                  {item && <Button variant="secondary" size="sm" disabled={busy} onClick={() => {
                    if (!currentReview(result)) return onNotice('busy');
                    onClose();
                    openProjectMedia(item);
                  }}>{t('qaFlow.relink')}</Button>}
                  {action && confirm !== issue && <Button variant="secondary" size="sm" disabled={busy} data-testid="qa-propose" onClick={() => setConfirm(issue)}>{t(`qaFlow.action.${action}`)}</Button>}
                  {confirm !== issue && <Button variant="ghost" size="sm" disabled={busy} data-testid={filter === 'declined' ? 'qa-restore' : 'qa-decline'}
                    onClick={() => decide(issue, filter !== 'declined')}>{t(filter === 'declined' ? 'qaFlow.restore' : action ? 'qaFlow.reject' : 'qaFlow.skip')}</Button>}
                  {inspectSide && <Button variant="ghost" size="sm" disabled={busy} onClick={() => jump(issue, true)}>{t('qaFlow.side')}</Button>}
                  {code === 'flash' && <Button variant="secondary" size="sm" disabled={busy} data-testid="qa-compare"
                    onClick={() => compareCut(result, issue) ? onClose() : onNotice('busy')}>{t('qaFlow.compare')}</Button>}
                  {!global && <Button variant="secondary" size="sm" data-testid="qa-locate" disabled={busy} onClick={() => jump(issue, false)}>
                    <Crosshair size={ICON.sm} />{t('qaFlow.locate')}
                  </Button>}
                </div>
                {action && confirm === issue && (
                  <div className="flex w-full flex-wrap items-center gap-2 rounded-md bg-control p-2">
                    <p className="min-w-56 flex-1">{t(`qaFlow.confirm.${action}`, {
                      before: before?.toFixed(3), after: after?.toFixed(3),
                      from: repair?.type === 'plant' ? repair.affected.from.toFixed(3) : undefined,
                      to: repair?.type === 'plant' ? repair.affected.to.toFixed(3) : undefined,
                    })}</p>
                    <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirm(undefined)}>{t('common.cancel')}</Button>
                    <Button variant="ghost" size="sm" disabled={busy} data-testid="qa-decline" onClick={() => decide(issue, true)}>{t('qaFlow.reject')}</Button>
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
      {manualCopy && <textarea aria-label={t('qaFlow.copy')} className="num max-h-20 rounded-md bg-well p-2 text-xs" readOnly value={manualCopy} onFocus={(e) => e.currentTarget.select()} />}
      <div className="flex items-center gap-3">
        <p className="flex-1 text-xs text-fg-subtle">{t('qaFlow.copyHint')}</p>
        <Button variant="secondary" size="sm" disabled={busy || !shown.length} onClick={copy}>
          <Copy size={ICON.sm} />{t('qaFlow.copy')}
        </Button>
      </div>
    </>
  );
}

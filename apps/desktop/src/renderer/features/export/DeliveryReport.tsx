import { Button } from '@allay/ui/components/button';
import { ICON } from '@allay/ui/lib/icons';
import { Warning, CloudArrowDown } from '@phosphor-icons/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ExportSpace, SpaceRisk } from '../../../shared/export-space';
import { soundFileStates } from '../../audio/sound-library';
import { structureIssueText } from '../../engine-host/structure-check';
import type { ProjectMediaRef } from '../project/media';
import { formatEstimate } from './labels';
import type { CheckSummary } from './preflight';

export function DeliveryReport({ report, space, risk, onRefresh, onFetching, onReviewMedia }: {
  report: CheckSummary; space: ExportSpace | null; risk: SpaceRisk; onRefresh(): void; onFetching(active: boolean): void;
  onReviewMedia(item: Pick<ProjectMediaRef, 'kind' | 'id'>): void;
}) {
  const { t } = useTranslation();
  const [fetching, setFetching] = useState(false);
  const [failed, setFailed] = useState(false);
  const { media, structures, sounds, undecodable, remote, incomplete } = report;
  const fetchAll = async () => {
    onFetching(true);
    setFetching(true);
    try {
      // 只有用户点击后才下载，声音 IPC 每次最多 256 项。
      let missing = false;
      for (let i = 0; i < remote.length; i += 256) {
        const group = remote.slice(i, i + 256);
        const states = await soundFileStates(group, true);
        if (group.some((f) => states[f] !== 'local')) missing = true;
      }
      setFailed(missing);
      onRefresh();
    } catch {
      setFailed(true);
    } finally {
      onFetching(false);
      setFetching(false);
    }
  };
  return (
    <section className="flex shrink-0 flex-col gap-1.5 text-xs text-fg-muted" data-testid="delivery-preflight">
      {space && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="num" data-testid="export-space">{space.output === null ? t(space.folder ? 'delivery.space.unknown' : 'delivery.space.choose') : t('delivery.space.free', { size: formatEstimate(space.output) })}</span>
          <Button variant="ghost" onClick={onRefresh} data-testid="delivery-recheck">{t('delivery.check.again')}</Button>
        </div>
      )}
      {risk && <p className={risk.endsWith('full') ? 'text-danger' : 'text-warning'} data-testid="export-space-risk" data-risk={risk}>{t(`delivery.space.${risk}`)}</p>}
      {incomplete && <p className="text-warning">{t('delivery.check.incomplete')}</p>}
      {report.fallbacks.map((kind) => <p key={kind} className="text-warning" data-testid={'export-fallback-' + kind}>{t(`delivery.fallback.${kind}`)}</p>)}
      {media.length > 0 && (
        <div className="flex flex-col gap-1.5 rounded-md bg-well p-2.5" data-testid="export-media-issues">
          <p className="text-warning"><Warning size={ICON.sm} className="mr-1 inline" />{t('delivery.check.media', { count: media.length })}</p>
          <ul className="max-h-32 space-y-1 overflow-y-auto">
            {media.map((m) => (
              <li key={m.kind + m.id}>
                <button className="w-full rounded-md px-1 text-left break-words hover:bg-control-hi" onClick={() => onReviewMedia(m)} data-testid="export-media-item">
                  <span className="text-foreground">{t(`mediaFlow.kind.${m.kind}`)} · {m.name}</span>
                  <span className="ml-2 text-warning">{t(`mediaFlow.status.${m.status}`)}</span>
                  <span className="block text-fg-subtle">{m.uses.map((u) => u.label).join(' · ')}</span>
                </button>
              </li>
            ))}
          </ul>
          <Button variant="secondary" className="self-start" onClick={() => onReviewMedia(media[0]!)} data-testid="export-relink">{t('delivery.check.manage')}</Button>
        </div>
      )}
      {structures.length > 0 && (
        <ul className="space-y-1 break-words text-warning" data-testid="export-structure-issues">
          {structures.map((issue) => <li key={issue.layerId + issue.structure}>{structureIssueText(issue)}</li>)}
        </ul>
      )}
      {sounds.length > 0 && (
        <p className="break-words text-warning" data-testid="export-sounds-missing">
          {t('delivery.check.silent', { count: sounds.length })} {sounds.slice(0, 5).join(' · ')}{sounds.length > 5 ? '…' : ''}
        </p>
      )}
      {undecodable.length > 0 && <p className="break-words text-warning">{t('delivery.check.undecodable', { n: undecodable.length })} {undecodable.slice(0, 5).join(' · ')}</p>}
      {remote.length > 0 && (
        <div className="flex flex-col gap-1.5 rounded-md bg-control px-3 py-2" data-testid="export-sounds-remote" data-count={remote.length}>
          <span className="flex items-start gap-1.5">
            <CloudArrowDown size={ICON.xs} className="mt-px shrink-0" />
            {t('export.soundsRemote', { count: remote.length })}
          </span>
          {failed && <span role="alert" className="text-warning" data-testid="export-sounds-failed">{t('audio.fetchFailed')}</span>}
          <Button variant="secondary" className="self-start" disabled={fetching} onClick={() => void fetchAll()} data-testid="export-sounds-fetch">
            {t(fetching ? 'export.soundsFetching' : 'export.soundsFetch')}
          </Button>
        </div>
      )}
    </section>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { QueueCursor } from '../../../shared/export-queue';
import { sanitizeFileName } from '../../../shared/export';
import { spaceRisk, type ExportSpace } from '../../../shared/export-space';
import { dispatch } from '../../app/registry';
import { currentStamp } from '../../stores/resourceStore';
import { useProjectStore } from '../../stores/projectStore';
import { askChoice } from '../project/confirm';
import { ExportOptionsSchema, type ExportOptions } from './exportTasks';
import { summarizeChecks, useDeliveryChecks, warningSummary } from './preflight';
import { withReviewedSounds } from './soundApproval';

async function readSpace(): Promise<ExportSpace | null> {
  try {
    return await window.allay.export.freeSpace();
  } catch {
    return { folder: await window.allay.export.outputFolder().catch(() => null), output: null, temp: null, sameVolume: false };
  }
}

export function useDelivery(draft: ExportOptions, queue: ExportOptions[], enabled: boolean) {
  const { t } = useTranslation();
  const [space, setSpace] = useState<ExportSpace | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fetching, setFetching] = useState(false);
  const sequence = useRef(0);
  const alive = useRef(false);
  const items = useMemo(() => queue.length ? queue : [draft], [draft, queue]);
  const state = useDeliveryChecks(items, enabled, refresh);
  const checks = state?.rows;
  const report = useMemo(() => summarizeChecks(checks ?? []), [checks]);
  const requests = useMemo(() => checks?.map((r) => r.space) ?? [], [checks]);
  const risk = spaceRisk(space, requests);
  const locked = busy || fetching;
  const canStart = !!checks && !report.blocked && !locked && risk !== 'output-full' && risk !== 'temp-full';
  const needsReview = report.confirm || risk === 'low';
  const refreshChecks = () => { setError(null); setRefresh((x) => x + 1); };

  useEffect(() => {
    alive.current = true;
    const update = () => {
      const ticket = ++sequence.current;
      void readSpace().then((value) => { if (alive.current && ticket === sequence.current) setSpace(value); });
    };
    update();
    window.addEventListener('focus', update);
    return () => {
      window.removeEventListener('focus', update);
      alive.current = false;
    };
  }, [refresh]);

  const choose = async () => {
    const result = await window.allay.export.chooseFolder();
    if (!result.canceled && alive.current) setSpace(await readSpace());
    return !result.canceled;
  };

  const start = async (fileName: string, onStarted: (taskId: string) => void, cursor?: QueueCursor) => {
    if (!canStart) return;
    setError(null);
    setBusy(true);
    const revision = useProjectStore.getState().revision;
    const stamp = currentStamp();
    try {
      let latest = await readSpace();
      if (!alive.current) return;
      if (latest && !latest.folder) {
        if (!await choose() || !alive.current) return;
        latest = await readSpace();
        if (!latest?.folder) return;
      }
      setSpace(latest);
      const freshRisk = spaceRisk(latest, requests);
      if (freshRisk === 'output-full' || freshRisk === 'temp-full') return;
      if (report.confirm || freshRisk === 'low') {
        const hasMissingSounds = report.sounds.length > 0;
        const answer = await askChoice({
          title: t(hasMissingSounds ? 'delivery.check.soundTitle' : 'delivery.check.title'),
          body: warningSummary(report, freshRisk),
          choices: [{ id: 'proceed', label: t(hasMissingSounds ? 'delivery.check.ignoreSounds' : 'delivery.check.proceed'), variant: 'secondary', testId: 'delivery-confirm' }],
        });
        if (answer !== 'proceed' || !alive.current) return;
      }
      if (useProjectStore.getState().revision !== revision || currentStamp() !== stamp) {
        refreshChecks();
        setError(t('delivery.check.changed'));
        return;
      }
      const options = queue.length ? queue : [{ ...draft, fileName: sanitizeFileName(fileName) }];
      if (!options.every((item) => ExportOptionsSchema.safeParse(item).success)) {
        setError(t('delivery.queue.invalid'));
        return;
      }
      const out = await withReviewedSounds(report.sounds, () => cursor ? dispatch('exportTask.batch', { items: options, cursor })
        : queue.length ? dispatch('exportTask.batch', options) : dispatch('exportTask.start', options[0])) as { taskId: string };
      if (alive.current) onStarted(out.taskId);
    } catch {
      if (alive.current) setError(t('delivery.check.failed'));
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  return { state, checks, report, requests, space, risk, locked, busy, canStart, needsReview, error,
    choose, start, refreshChecks, setFetching };
}

// 外部连接的主进程授权保持不变。只有实际检查发现风险时，再在本机给出处理选项。
import i18next from 'i18next';
import { spaceRisk } from '../../../shared/export-space';
import { useProjectStore } from '../../stores/projectStore';
import { useUiStore } from '../../stores/uiStore';
import { askChoice, confirmReady } from '../project/confirm';
import { inspectDelivery, summarizeChecks, warningSummary } from './preflight';

export async function reviewExternalExport(signal: AbortSignal, current: () => boolean, onApproved?: (events: readonly string[]) => void): Promise<boolean> {
  if (signal.aborted || !current()) return false;
  const project = useProjectStore.getState();
  const [rows, space] = await Promise.all([
    inspectDelivery(project, [{}], signal, () => undefined),
    window.allay.export.freeSpace(),
  ]);
  if (signal.aborted || !current()) return false;
  const report = summarizeChecks(rows);
  const risk = spaceRisk(space, rows.map((r) => r.space));
  const blocked = report.blocked || risk === 'output-full' || risk === 'temp-full';
  if (!blocked && !report.confirm && !report.sounds.length && !report.fallbacks.length && risk !== 'low') return true;
  if (!confirmReady()) return false;
  const t = i18next.t.bind(i18next);
  const answer = await askChoice({
    title: t('delivery.check.external'),
    body: warningSummary(report, risk),
    signal,
    choices: [
      { id: 'review', label: t('delivery.check.openSettings'), testId: 'delivery-review-external' },
      ...(!blocked ? [{ id: 'proceed', label: t(report.sounds.length ? 'delivery.check.ignoreSounds' : 'delivery.check.proceed'), testId: 'delivery-confirm', variant: 'secondary' as const }] : []),
    ],
  });
  if (signal.aborted || !current()) return false;
  if (answer === 'review') useUiStore.getState().openExport();
  if (!blocked && answer === 'proceed') onApproved?.(report.sounds);
  return !blocked && answer === 'proceed';
}

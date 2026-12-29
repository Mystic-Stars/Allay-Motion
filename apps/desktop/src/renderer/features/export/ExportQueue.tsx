import { Button } from '@allay/ui/components/button';
import { ICON } from '@allay/ui/lib/icons';
import { ArrowDown, ArrowUp, FolderOpen, PencilSimple, Trash } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { PRESET_EXTENSION } from '../../../shared/export';
import { PRESET_KEY } from './exportInfo';
import { useExportTasks, type ExportOptions } from './exportTasks';
import type { DeliveryCheck } from './preflight';

export function QueueEditor({ items, onChange, checks, onEdit }: {
  items: ExportOptions[]; onChange(items: ExportOptions[]): void; checks?: DeliveryCheck[];
  onEdit(index: number): void;
}) {
  const { t } = useTranslation();
  if (!items.length) return null;
  const move = (from: number, to: number) => {
    const updated = [...items];
    updated.splice(to, 0, ...updated.splice(from, 1));
    onChange(updated);
  };
  return (
    <section className="flex shrink-0 flex-col gap-2 rounded-lg bg-well p-2.5" data-testid="export-queue">
      <div className="flex items-center justify-between">
        <span className="font-semibold">{t('delivery.queue.count', { n: items.length })}</span>
        <Button variant="ghost" data-testid="export-queue-clear" onClick={() => onChange([])}>{t('delivery.queue.clear')}</Button>
      </div>
      <p className="text-xs text-fg-muted">{t('delivery.queue.hint')}</p>
      <ol className="flex max-h-40 flex-col gap-2 overflow-y-auto">
        {items.map((item, index) => {
          const preset = item.preset!;
          const output = item.output!;
          const row = checks?.[index];
          const invalid = row?.invalid || row?.cover?.kind === 'shader-failed';
          const warn = row && (row.incomplete || row.media.length || row.structures.length || row.sounds.length || row.fallbacks.length || (row.cover?.kind === 'checked' && row.cover.minAlpha < 255));
          const file = item.fileName + (preset === 'png-sequence' ? '/' : '.' + PRESET_EXTENSION[preset]);
          return (
            <li key={index} className="flex items-center gap-1.5" data-testid="export-queue-item">
              <span className="num text-fg-subtle">{index + 1}</span>
              <div className="min-w-0 flex-1">
                <div className="truncate" title={file}>{file}</div>
                <div className="num text-2xs text-fg-subtle">
                  {output.width}×{output.height} · {output.fps} fps · {t(`export.qualityShort.${item.quality}`)}
                  {item.range && ' · #' + item.range.first + '–' + item.range.last}
                </div>
                <span className="text-2xs text-fg-muted">{t(`export.presets.${PRESET_KEY[preset]}`)}
                  {item.pass && ' · ' + t(`passesFlow.kinds.${item.pass.kind}`)}
                  {item.resume && ' · ' + t('resumeFlow.title')}
                </span>
                {invalid ? <span className="ml-1 text-2xs text-danger">{t('delivery.queue.invalid')}</span>
                  : warn ? <span className="ml-1 text-2xs text-warning">{t('delivery.queue.warning')}</span> : null}
              </div>
              <Button variant="secondary" size="xs" data-testid="export-queue-edit" onClick={() => onEdit(index)} aria-label={t('delivery.queue.editItem', { n: index + 1 })}>
                <PencilSimple size={ICON.xs} />{t('delivery.queue.edit')}
              </Button>
              <Button variant="ghost" disabled={index === 0} onClick={() => move(index, index - 1)} aria-label={t('delivery.queue.up', { n: index + 1 })} data-testid="export-queue-up">
                <ArrowUp size={ICON.sm} />
              </Button>
              <Button variant="ghost" disabled={index + 1 === items.length} onClick={() => move(index, index + 1)} aria-label={t('delivery.queue.down', { n: index + 1 })} data-testid="export-queue-down">
                <ArrowDown size={ICON.sm} />
              </Button>
              <Button variant="ghost" onClick={() => onChange(items.filter((_, i) => i !== index))} aria-label={t('delivery.queue.remove', { n: index + 1 })}>
                <Trash size={ICON.sm} />
              </Button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** 完成过的各份都能单独定位，失败时也保留早先写好的成品。 */
export function BatchProgress() {
  const { t } = useTranslation();
  const batch = useExportTasks((s) => s.batch);
  const tasks = useExportTasks((s) => s.tasks);
  if (!batch) return null;
  return (
    <section className="mx-8 mt-3 flex shrink-0 flex-col gap-1.5" data-testid="export-batch">
      <h3 className="text-sm font-semibold">{t('delivery.queue.position', { n: batch.index + 1, total: batch.entries.length })}</h3>
      <ol className="flex max-h-28 flex-col gap-0.5 overflow-y-auto rounded-lg bg-well p-2">
        {batch.entries.map(({ id, options }, index) => {
          const task = tasks[id];
          const result = task?.result;
          const warn = result && (result.missing || result.overBudget || result.missingSounds || result.fallbacks.length || (result.cutMinAlpha !== null && result.cutMinAlpha < 255));
          return (
            <li key={id} className="flex min-h-6 items-center gap-2 text-xs" data-testid="export-batch-item">
              <span className="num text-fg-subtle">{index + 1}</span>
              <span className="min-w-0 flex-1 truncate" title={result?.path ?? options.fileName}>{options.fileName}</span>
              {warn ? <span className="text-warning">{t('delivery.queue.warning')}</span> : null}
              {result?.cutFrame != null && <span className="num text-fg-subtle">{t('delivery.queue.cut', { frame: result.cutFrame })}</span>}
              <span className="text-fg-muted">{t(`delivery.queue.${task?.paused ? 'paused' : task?.status ?? 'waiting'}`)}</span>
              {result && <Button variant="ghost" onClick={() => void window.allay.export.reveal(result.jobId)} aria-label={t('delivery.queue.reveal', { n: index + 1 })}>
                <FolderOpen size={ICON.sm} />
              </Button>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

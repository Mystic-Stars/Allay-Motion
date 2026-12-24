import { Warning } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import { ICON } from '../lib/icons';
import { useEditor, type BlockReport } from './context';

// 哪些方块画不全、各有多少、为什么（docs/structures.md 5.7.1）。列表本身可以单独放进别的界面（从存档导入）

/** 方块再多也只列这么多行 */
const MAX_ROWS = 200;
const MAX_UNTINTED = 6;

export function BlockReportList({ report }: { report: BlockReport }) {
  const { t } = useEditor();
  const { problems, untinted } = report;
  if (problems.length === 0 && untinted.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 text-xs" data-testid="block-report">
      {problems.length > 0 && (
        <ul className="flex max-h-[280px] flex-col gap-1.5 overflow-y-auto" aria-label={t('structure.report.title')}>
          {problems.slice(0, MAX_ROWS).map((p) => (
            <li key={p.id} data-testid={`block-report-${p.id}`}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 truncate text-fg" title={p.id}>{p.id}</span>
                <span className="shrink-0 text-fg-muted">{t('structure.report.count', { count: p.count })}</span>
              </div>
              <div className="break-words text-fg-muted">
                {t(`structure.report.problem.${p.problem}`)} · {t(`structure.report.drawn.${p.drawn}`)}
                {p.missing.length > 0 && <span className="block break-all text-fg-subtle">{t('structure.report.missing', { list: p.missing.join(', ') })}</span>}
              </div>
            </li>
          ))}
          {problems.length > MAX_ROWS && <li className="text-fg-muted">{t('structure.report.more', { count: problems.length - MAX_ROWS })}</li>}
        </ul>
      )}
      {untinted.length > 0 && (
        <p className="break-words text-fg-muted">
          {t('structure.report.untinted', { count: untinted.length, list: untinted.slice(0, MAX_UNTINTED).map((u) => u.id).join(', ') + (untinted.length > MAX_UNTINTED ? '…' : '') })}
        </p>
      )}
    </div>
  );
}

/** 结构控件下面的一行：有画不全的方块时才出现，点开是列表 */
export function StructureReport({ id }: { id: string }) {
  const editor = useEditor();
  const query = editor.structures?.report;
  const [found, setFound] = useState<{ id: string; report: BlockReport | null } | null>(null);
  useEffect(() => {
    if (!query) return;
    let alive = true;
    void query(id).then(
      (report) => alive && setFound({ id, report }),
      () => alive && setFound(null),
    );
    return () => {
      alive = false;
    };
  }, [id, query, editor.resourceStamp]);
  const report = found?.id === id ? found.report : null;
  if (!report || report.problems.length === 0) return null;
  const cells = report.problems.reduce((n, p) => n + p.count, 0);
  return (
    <Popover>
      <PopoverTrigger className="flex min-w-0 items-center gap-1.5 rounded-sm px-1 text-left text-xs text-warning hover:underline" data-testid="structure-report">
        <Warning size={ICON.sm} className="shrink-0" aria-hidden="true" />
        <span className="min-w-0">{editor.t('structure.report.summary', { count: report.problems.length, cells })}</span>
      </PopoverTrigger>
      <PopoverContent side="left" align="start" className="w-[340px]" aria-label={editor.t('structure.report.title')}>
        <p className="mb-2 text-sm">{editor.t('structure.report.title')}</p>
        <BlockReportList report={report} />
      </PopoverContent>
    </Popover>
  );
}

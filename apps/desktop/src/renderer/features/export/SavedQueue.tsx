import { Button } from '@allay/ui/components/button';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { QueueItemsSchema, type ExportOptions, type QueueDraft, type QueueOperation, type QueueScope } from '../../../shared/export-queue';
import { useProjectStore } from '../../stores/projectStore';
import { askChoice } from '../project/confirm';
import { queueCursor } from './queueEdit';

type State = { scope: QueueScope; draft: QueueDraft | null; error?: string };

/** 队列与当前模板、工程名绑定。只允许用户手动恢复；打开窗口不会自动执行。 */
export function useSavedQueue(items: ExportOptions[], selectedKey: string | null, select: (key: string | null) => void) {
  const template = useProjectStore((s) => s.template);
  const project = useProjectStore((s) => s.name);
  const scope = useMemo(() => template ? { ...template.ref, project } : null, [template, project]);
  const [state, setState] = useState<State | null>(null);
  const [writing, setWriting] = useState(false);
  const [reload, setReload] = useState(0);
  const saved = state?.scope === scope ? state : null;

  useEffect(() => {
    if (!scope) return;
    let alive = true;
    void window.allay.export.queue({ kind: 'read', scope }).then((r) => {
      if (!r || !alive) return;
      setState(r.ok ? { scope, draft: r.draft } : { scope, draft: null, error: r.code });
    }).catch(() => { if (alive) setState({ scope, draft: null, error: 'io' }); });
    return () => { alive = false; };
  }, [scope, reload]);

  const parsed = useMemo(() => QueueItemsSchema.safeParse(items), [items]);
  const draft = saved?.draft;
  const cursor = saved && draft && parsed.success ? queueCursor(saved.scope, draft, parsed.data, selectedKey) : undefined;
  const update = async (request: Extract<QueueOperation, { kind: 'save' | 'remove' }>) => {
    if (!saved || writing) return false;
    setWriting(true);
    try {
      const r = await window.allay.export.queue(request);
      if (!r?.ok) {
        setState({ ...saved, error: r?.code ?? 'io' });
        return false;
      }
      setState({ scope: saved.scope, draft: r.draft });
      select(r.draft?.key ?? null);
      return true;
    } catch {
      setState({ ...saved, error: 'io' });
      return false;
    } finally {
      setWriting(false);
    }
  };
  return { saved, cursor, writing, parsed, update, select, reload: () => setReload((n) => n + 1) };
}

export function SavedQueue({ store, items, onChange }: {
  store: ReturnType<typeof useSavedQueue>;
  items: ExportOptions[];
  onChange(items: ExportOptions[]): void;
}) {
  const { t } = useTranslation();
  const { saved, cursor, writing, parsed, update, reload } = store;
  if (!saved || (!items.length && !saved.draft && !saved.error)) return null;
  const { scope, draft, error } = saved;
  const confirm = async (action: 'remove' | 'replace' | 'load') => {
    const answer = await askChoice({
      title: t(`delivery.saved.${action}`), body: t(`delivery.saved.${action}Hint`),
      choices: [{ id: 'ok', label: t(`delivery.saved.${action}`), variant: 'secondary', testId: 'queue-confirm' }],
    });
    return answer === 'ok';
  };
  const save = async () => {
    if (!parsed.success || (draft && !await confirm('replace'))) return;
    await update({ kind: 'save', scope, replaces: draft?.key ?? null, items: parsed.data });
  };
  const load = async () => {
    if (!draft || (items.length > 0 && !await confirm('load'))) return;
    if (draft.next < draft.items.length) {
      store.select(draft.key);
      onChange(draft.items.slice(draft.next));
    } else if (await update({ kind: 'save', scope, replaces: draft.key, items: draft.items })) onChange(draft.items);
  };
  const remove = async () => {
    if (draft && await confirm('remove')) await update({ kind: 'remove', scope, key: draft.key });
  };
  const remaining = draft ? draft.items.length - draft.next : 0;
  return (
    <section className="flex shrink-0 flex-col gap-1.5 rounded-lg bg-control px-3 py-2 text-xs" data-testid="export-saved-queue">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto font-semibold">{t(cursor ? 'delivery.saved.recording' : 'delivery.saved.label')}</span>
        {!cursor && items.length > 0 && (
          <Button size="xs" variant="outline" disabled={writing || !parsed.success} data-testid="export-queue-save" onClick={() => void save()}>
            {t(draft ? 'delivery.saved.replace' : 'delivery.saved.save')}
          </Button>
        )}
        {draft && !cursor && (
          <Button size="xs" variant="outline" data-testid="export-queue-restore" disabled={writing} onClick={() => void load()}>
            {remaining ? t('delivery.saved.remaining', { n: remaining }) : t('delivery.saved.repeat')}
          </Button>
        )}
        {draft && <Button size="xs" variant="ghost" data-testid="export-queue-remove" disabled={writing} onClick={() => void remove()}>{t('delivery.saved.remove')}</Button>}
      </div>
      <p className="text-fg-muted">{t(cursor ? 'delivery.saved.checkpointHint' : 'delivery.saved.hint')}</p>
      {!!items.length && !parsed.success && <p className="text-warning">{t('delivery.saved.notPortable')}</p>}
      {error && <button className="text-left text-warning" data-testid="export-queue-storage-error" onClick={reload}>{t(`delivery.saved.${error}`)}</button>}
    </section>
  );
}

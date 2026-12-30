import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { Input } from '@allay/ui/components/misc';
import { EnumField } from '@allay/ui/editor';
import { PencilSimple, Trash } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MAX_COVER_VERSIONS, type AnimationDoc } from '../../../shared/animation/schema';
import { COVER_PRESETS } from '../../../shared/cover';
import { dispatch } from '../../app/registry';
import { useProjectStore } from '../../stores/projectStore';
import { CoverProof } from './CoverProof';
import { coverDrafts, outputSize, type CoverItem, type CoverSource } from './output-plan';
import { CoverEditResult, currentLabel, suggestedLabel } from './versions';

function CompareVersions({ id, close, activate }: { id: string; close(): void; activate(): void }) {
  const { t, i18n } = useTranslation();
  const output = useProjectStore((s) => s.output);
  const template = useProjectStore((s) => s.template);
  const params = useProjectStore((s) => s.params);
  const shader = useProjectStore((s) => s.shader);
  const doc = template?.animation?.doc;
  const items = useMemo(() => {
    if (!doc?.cover) return [];
    const drafts = coverDrafts(doc, output, doc.cover.t);
    return drafts.filter((d) => d.id === 'current' || d.id === id).map((draft): CoverItem => ({
      draft, ...outputSize(draft.output), format: 'png', background: '#000000', part: 'all', suggestedName: draft.name,
    }));
  }, [doc, output, id]);
  const source = useMemo<CoverSource | null>(() => template && ({
    template, params, shader, locale: i18n.language, reframe: false, quality: 92, mode: 'realtime',
  }), [template, params, shader, i18n.language]);
  if (!source || items.length !== 2) return null;
  return <Dialog open onOpenChange={(open) => !open && close()}>
    <DialogContent className="h-[620px] w-[1040px]" closeLabel={t('cover.close')} data-testid="cover-compare"
      onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); }}>
      <DialogTitle>{t('coverFlow.compareTitle')}</DialogTitle>
      <CoverProof items={items} source={source} />
      <DialogFooter>
        <Button variant="ghost" type="button" onClick={close}>{t('cover.close')}</Button>
        <Button variant="secondary" type="button" data-testid="cover-compare-activate"
          onClick={() => { close(); activate(); }}>{t('coverFlow.edit', { name: items[1]!.draft.name })}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

export function CoverVersions({ doc }: { doc: AnimationDoc }) {
  const { t } = useTranslation();
  const revision = useProjectStore((s) => s.revision);
  const output = useProjectStore((s) => s.output);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const [size, setSize] = useState('original');
  const [compare, setCompare] = useState<{ id: string; revision: number }>();
  const [error, setError] = useState('');
  const versions = doc.cover?.versions ?? [];
  const current = currentLabel(doc);
  const value = name ?? (editing ? current : suggestedLabel(doc));
  const full = versions.length >= MAX_COVER_VERSIONS;
  const apply = async (args: Record<string, unknown>) => {
    const result = await dispatch('coverEditVersion', { ...args, revision }).catch(() => 'busy');
    const parsed = CoverEditResult.safeParse(result);
    if (parsed.success && parsed.data === 'ok') {
      setError('');
      setEditing(false);
      setName(null);
      setSize('original');
    } else setError(t(`coverFlow.failure.${parsed.success ? parsed.data : 'invalid'}`));
  };
  return <details data-testid="cover-versions" className="py-2.5 text-xs">
    <summary className="min-h-6 cursor-pointer font-semibold leading-6 text-foreground hover:text-primary-text" data-testid="cover-versions-toggle">
      {t('coverFlow.versions')} · {versions.length + 1}
    </summary>
    <div className="mt-1 flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-medium text-primary-text" title={current} data-testid="cover-current-version">
          {t('coverFlow.active', { name: current })}
        </span>
        <span className="num">{output.width}×{output.height}</span>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={t('coverFlow.rename')} title={t('coverFlow.rename')} aria-pressed={editing}
          data-testid="cover-version-rename" onClick={() => { setEditing(!editing); setName(null); setError(''); }}><PencilSimple /></Button>
      </div>
      {versions.map((v) => <div key={v.id} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-1 rounded-md bg-well px-1.5 py-1">
        <button className="grid min-w-0 gap-0.5 rounded-sm px-1 text-left hover:text-primary-text" type="button" title={t('coverFlow.edit', { name: v.name })}
          data-testid={`cover-switch-${v.id}`} onClick={() => void apply({ op: 'switch', id: v.id })}>
          <span className="truncate font-medium text-foreground">{v.name}</span>
          <span className="num">{v.width}×{v.height}</span>
        </button>
        <Button variant="secondary" size="sm" type="button" data-testid={`cover-compare-${v.id}`} onClick={() => setCompare({ id: v.id, revision })}>
          {t('coverFlow.compare')}
        </Button>
        <Button variant="ghost" size="icon-sm" type="button" title={t('coverFlow.remove', { name: v.name })} aria-label={t('coverFlow.remove', { name: v.name })}
          data-testid={`cover-remove-${v.id}`} onClick={() => void apply({ op: 'remove', id: v.id })}><Trash /></Button>
      </div>)}
      {(editing || !full) ? <form className="grid gap-1.5" onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) void apply(editing ? { op: 'rename', name: value.trim() } : { op: 'create', size, name: value.trim() });
      }}>
        <label htmlFor="cover-version-name">{t(editing ? 'coverFlow.rename' : 'coverFlow.newName')}</label>
        <Input id="cover-version-name" maxLength={40} value={value} onChange={(e) => setName(e.target.value)} />
        {!editing && <EnumField value={size} onChange={setSize} testId="cover-version-size" label={t('cover.size')}
          options={[{ value: 'original', label: t('coverFlow.original') }, ...COVER_PRESETS.map(({ key, width, height }) => ({ value: key, label: t(`cover.presets.${key}`, { width, height }) }))]} />}
        <Button type="submit" variant="secondary" size="sm" disabled={!value.trim()} data-testid="cover-version-save">
          {t(editing ? 'coverFlow.rename' : 'coverFlow.create')}
        </Button>
      </form> : <p>{t('coverFlow.failure.limit')}</p>}
      {error && <p role="alert" className="text-danger">{error}</p>}
      <p className="text-fg-subtle">{t('coverFlow.versionHint')}</p>
    </div>
    {compare && compare.revision === revision && <CompareVersions id={compare.id} close={() => setCompare(undefined)} activate={() => void apply({ op: 'switch', id: compare.id })} />}
  </details>;
}

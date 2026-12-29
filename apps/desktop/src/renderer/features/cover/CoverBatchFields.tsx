import { Switch } from '@allay/ui/components/switch';
import { useTranslation } from 'react-i18next';
import { COVER_PRESETS } from '../../../shared/cover';
import { coverParts } from '../../../shared/animation/cover-merge';
import { outputSize, type BatchSelection, type CoverDraft } from './output-plan';

function toggled(used: string[], key: string) {
  return used.includes(key) ? used.filter((id) => id !== key) : [...used, key];
}

export function CoverBatchFields({ drafts, value, change }: {
  drafts: CoverDraft[]; value: BatchSelection; change(next: BatchSelection): void;
}) {
  const { t } = useTranslation();
  return <div className="col-span-2 grid gap-2 rounded-lg bg-surface-1 p-3" data-testid="cover-batch-fields">
    {drafts.length > 1 && <fieldset className="grid min-w-0 gap-0.5">
      <legend className="mb-1 font-medium text-foreground">{t('coverFlow.versions')}</legend>
      {drafts.map((d) => {
        const { width, height } = outputSize(d.output);
        return <label key={d.id} className="flex min-h-6 min-w-0 cursor-pointer items-center gap-2">
          <input type="checkbox" className="accent-primary" checked={value.versions.includes(d.id)} data-testid={`cover-batch-${d.id}`}
            onChange={() => change({ ...value, versions: toggled(value.versions, d.id) })} />
          <span className="min-w-0 flex-1 truncate" title={d.name}>{d.id === 'current' ? t('coverFlow.active', { name: d.name }) : d.name}</span>
          <span className="num">{width}×{height} · {t('cover.at', { seconds: d.time.toFixed(2) })}</span>
        </label>;
      })}
    </fieldset>}
    <fieldset className="grid grid-cols-2 gap-x-1">
      <legend className="mb-1 font-medium text-foreground">{t('coverFlow.outputSizes')}</legend>
      {[{ key: 'native', label: t('coverFlow.original') }, { key: 'chosen', label: t('cover.presets.custom') },
        ...COVER_PRESETS.map((s) => ({ key: s.key, label: `${s.width}×${s.height}` }))].map(({ key, label }) =>
        <label key={key} className="flex min-h-6 cursor-pointer items-center gap-2">
          <input className="accent-primary" type="checkbox" checked={value.sizes.includes(key)} data-testid={`cover-batch-size-${key}`}
            onChange={() => change({ ...value, sizes: toggled(value.sizes, key) })} />
          {label}
        </label>)}
    </fieldset>
    {drafts.some((d) => coverParts(d.doc).length > 1) && <label className="flex min-h-6 cursor-pointer items-center gap-2">
      <Switch checked={value.layered} onCheckedChange={(layered) => change({ ...value, layered })} data-testid="cover-batch-layers" />
      {t('coverFlow.layers')}
    </label>}
    <p className="text-fg-subtle">{t('coverFlow.batchHint')}</p>
  </div>;
}

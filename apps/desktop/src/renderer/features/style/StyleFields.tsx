import { localize, type ParamValues } from '@allay/template-sdk';
import { Button } from '@allay/ui/components/button';
import { Input } from '@allay/ui/components/misc';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@allay/ui/components/select';
import { ColorField, FontField, SkinField, TextureField } from '@allay/ui/editor';
import { X } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import type { ChannelStyle } from '../../../shared/channel-styles';
import { useTemplateStore } from '../../stores/templateStore';
import type { TemplateSource } from '../../templates/catalog';
import { bindStyle, captureStyle, styleBindings, type planStyle } from './channel-style';
import { StylePreview } from './StylePreview';

export function StyleSelect({ label, value, options, onChange, testId }: {
  label: string; value: string; options: { value: string; label: string }[]; onChange(value: string): void; testId: string;
}) {
  return (
    <Select value={value} onValueChange={(v) => typeof v === 'string' && v !== value && onChange(v)}>
      <SelectTrigger aria-label={label} data-testid={testId} className="w-full min-w-0">
        <SelectValue><span className="truncate">{options.find((o) => o.value === value)?.label}</span></SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => <SelectItem key={o.value} value={o.value}><span className="truncate" title={o.label}>{o.label}</span></SelectItem>)}
      </SelectContent>
    </Select>
  );
}

interface StyleProps {
  source: TemplateSource;
  original: ParamValues;
  style: ChannelStyle;
  change(next: ChannelStyle): void;
}

const outroId = (ref: ChannelStyle['outro']) => ref ? `${ref.id}@${ref.version}` : '-';

export function StyleFields({ source, original, style, change, fileNames }: StyleProps & { fileNames: Record<string, string> }) {
  const { t, i18n } = useTranslation();
  const entries = useTemplateStore((s) => s.entries);
  const set = (values: Partial<ChannelStyle>) => change({ ...style, ...values });
  // 快捷选项为两种片尾以及当前模板，用户模板也能设为片尾。缺失的版本保留原引用，不擅自改用新版。
  const choices = entries.filter((e) => !e.baseMissing &&
    (e.id === 'allay.builtin.end-screen' || e.id === 'allay.builtin.end-credits' ||
      outroId(e) === outroId(source.ref) || outroId(e) === outroId(style.outro)));
  const outro = outroId(style.outro);
  const missing = !!style.outro && !choices.some((e) => outroId(e) === outro);
  return (
    <div className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-2 pb-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-medium">{t('styleFlow.identity')}</h3>
        <Button variant="ghost" size="sm" onClick={() => change(captureStyle(source, original, style))} data-testid="style-capture">{t('styleFlow.capture')}</Button>
      </div>
      {(['channel', 'tagline'] as const).map((key) => (
        <label key={key} className="grid grid-cols-[96px_1fr] items-center gap-2">
          <span className="text-fg-muted">{t(`styleFlow.slots.${key}`)}</span>
          <Input data-testid={`style-${key}`} value={style[key]} maxLength={key === 'channel' ? 200 : 500} onChange={(e) => set({ [key]: e.currentTarget.value })} />
        </label>
      ))}
      {(['logo', 'avatar'] as const).map((key) => {
        const label = t(`styleFlow.slots.${key}`);
        return (
          <div key={key} className="grid grid-cols-[96px_minmax(0,1fr)_auto] items-center gap-2">
            <span className="text-fg-muted">{label}</span>
            <TextureField value={style[key]} label={label} onChange={(v) => set({ [key]: v })} allowFile fileNames={fileNames} testId={`style-${key}`} />
            <Button variant="ghost" size="icon-sm" disabled={!style[key]} aria-label={t('styleFlow.clear', { label })} onClick={() => set({ [key]: '' })}><X /></Button>
          </div>
        );
      })}
      <div className="grid grid-cols-[96px_minmax(0,1fr)] items-start gap-2">
        <span className="mt-1 text-fg-muted">{t('styleFlow.slots.skin')}</span>
        {style.skin ? (
          <div className="flex items-start gap-1">
            <div className="min-w-0 flex-1">
              <SkinField value={style.skin} onChange={(skin) => set({ skin })} label={t('styleFlow.slots.skin')} testId="style-skin" />
            </div>
            <Button size="icon-sm" variant="ghost" onClick={() => set({ skin: null })} aria-label={t('styleFlow.clear', { label: t('styleFlow.slots.skin') })}><X /></Button>
          </div>
        ) : <Button variant="secondary" data-testid="style-add-skin" onClick={() => set({ skin: { source: 'default', model: 'wide' } })}>{t('styleFlow.addSkin')}</Button>}
      </div>
      <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-2">
        <span className="text-fg-muted">{t('styleFlow.outro')}</span>
        <StyleSelect label={t('styleFlow.outro')} testId="style-outro" value={outro} options={[
          { value: '-', label: t('styleFlow.none') },
          ...choices.map((e) => ({ value: outroId(e), label: `${localize(e.manifest.name, i18n.language)} · ${e.version}` })),
          ...(missing ? [{ value: outro, label: t('styleFlow.missingOutro') }] : []),
        ]} onChange={(id) => {
          const selected = choices.find((e) => outroId(e) === id);
          set({ outro: selected ? { id: selected.id, version: selected.version } : null });
        }} />
      </div>
      <p className="text-xs text-fg-subtle">{t('styleFlow.outroHint')}</p>
      <h3 className="font-medium">{t('styleFlow.palette')}</h3>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2">
        {(['primary', 'secondary', 'foreground', 'background'] as const).map((key) => (
          <div key={key} className="space-y-1">
            <p className="text-xs text-fg-muted">{t(`styleFlow.slots.${key}`)}</p>
            <ColorField value={style[key]} label={t(`styleFlow.slots.${key}`)} alpha onChange={(value) => set({ [key]: value })} testId={`style-${key}`} />
          </div>
        ))}
      </div>
      {(['heading', 'body'] as const).map((key) => (
        <div key={key} className="space-y-1.5">
          <h3 className="font-medium">{t(`styleFlow.slots.${key}`)}</h3>
          <FontField value={style[key]} label={t(`styleFlow.slots.${key}`)} onChange={(value) => set({ [key]: value })} testId={`style-${key}`} />
        </div>
      ))}
    </div>
  );
}

export function StyleMapping({ source, style, change, params, plan }: StyleProps & { params: ParamValues; plan: ReturnType<typeof planStyle> }) {
  const { t, i18n } = useTranslation();
  const rows = styleBindings(source, style);
  return (
    <div className="flex min-h-0 flex-col gap-2">
      <StylePreview source={source} params={params} />
      <div className="flex items-center justify-between">
        <h3 className="font-medium">{t('styleFlow.mapping')}</h3>
        <Button size="sm" variant="ghost" disabled={!style.mappings[source.ref.id]} onClick={() => {
          const mappings = { ...style.mappings };
          delete mappings[source.ref.id];
          change({ ...style, mappings });
        }}>{t('styleFlow.resetMapping')}</Button>
      </div>
      <p className="text-xs text-fg-muted">{t(rows.length ? 'styleFlow.mapHint' : 'styleFlow.noMapping')}</p>
      <div className="min-h-0 overflow-y-auto rounded-lg bg-surface-1 p-2">
        {rows.map(({ def, slot, choices }) => {
          const label = localize(def.label, i18n.language);
          const changed = Object.hasOwn(plan.patch, def.key);
          return (
            <div className="grid min-h-row grid-cols-[minmax(0,1fr)_minmax(140px,44%)] items-center gap-2 py-1" key={def.key}>
              <div className="min-w-0">
                <p className={changed ? 'truncate text-mark' : 'truncate text-fg-muted'} title={label}>{label}</p>
                {def.type === 'text' && plan.truncated.includes(def.key) && <p className="text-xs text-danger">{t('styleFlow.truncate', { max: def.maxLength })}</p>}
              </div>
              <StyleSelect label={label} testId={`style-bind-${def.key}`} value={slot}
                options={['keep', ...choices].map((key) => ({ value: key, label: t(`styleFlow.slots.${key}`) }))}
                onChange={(v) => change(bindStyle(style, source.ref.id, def, choices.find((key) => key === v) ?? 'keep'))} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

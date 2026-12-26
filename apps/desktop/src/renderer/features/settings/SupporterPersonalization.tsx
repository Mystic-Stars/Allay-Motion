import { AllayHead } from '@allay/mascot';
import { SupporterMark } from '@allay/ui/brand';
import { Button } from '@allay/ui/components/button';
import { Input } from '@allay/ui/components/misc';
import { Switch } from '@allay/ui/components/switch';
import { Check } from '@phosphor-icons/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SupporterPaletteSchema, SupporterSplashSchema, UiSettingsPatchSchema } from '../../../shared/settings';
import { SUPPORTER_SWATCHES } from '../../app/supporterPalette';
import { useUiStore } from '../../stores/uiStore';
import { useSupporterGreeting } from '../../stores/useSupporterGreeting';
import { TileGroup } from './choices';
import { CONTROL_W, SettingsRow } from './layout';
import '../../../splash/scenery.css';

function AccentInput() {
  const { t } = useTranslation();
  const accent = useUiStore((s) => s.settings.supporterAccent);
  const update = useUiStore((s) => s.update);
  const [draft, setDraft] = useState<string>();
  function setColor(value: string) {
    setDraft(value);
    if (/^#[\da-f]{6}$/i.test(value)) update({ supporterAccent: value.toUpperCase() });
  }
  return (
    <SettingsRow label={t('support.customColor')} hint={t('support.autoContrast')} htmlFor="support-accent">
      <input
        className="size-8 cursor-pointer rounded-md bg-control p-0.5"
        type="color" aria-label={t('support.pickColor')} value={accent}
        onChange={(event) => { setDraft(undefined); update({ supporterAccent: event.currentTarget.value.toUpperCase() }); }}
      />
      <Input
        id="support-accent" spellCheck={false} value={draft ?? accent} maxLength={7} className="num w-28"
        onChange={(e) => setColor(e.currentTarget.value)} onBlur={() => setDraft(undefined)}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        aria-invalid={draft !== undefined && !/^#[\da-f]{6}$/i.test(draft)}
      />
    </SettingsRow>
  );
}

export function PaletteSettings() {
  const { t } = useTranslation();
  const palette = useUiStore((s) => s.settings.supporterPalette);
  const accent = useUiStore((s) => s.settings.supporterAccent);
  const update = useUiStore((s) => s.update);
  return (
    <>
      <SettingsRow stacked label={t('support.paletteTitle')} hint={t('support.paletteHint')}>
        <div className="w-full pt-1">
          <TileGroup
            testId="support-palette" columns={3} label={t('support.paletteTitle')}
            options={SupporterPaletteSchema.options} value={palette}
            onChange={(value) => update({ supporterPalette: value, ...(value === 'oled' && { theme: 'dark' }) })}
            render={(id, checked) => {
              const color = id === 'custom' ? accent : SUPPORTER_SWATCHES[id];
              return (
                <span className="flex min-w-0 items-center gap-2 text-sm">
                  <span className="grid size-7 shrink-0 place-content-center rounded-full border border-divider" style={{ backgroundColor: color }}>
                    {checked && <span className="rounded-full bg-background p-0.5 text-foreground"><Check weight="bold" size={14} /></span>}
                  </span>
                  {t(`support.palettes.${id}`)}
                </span>
              );
            }}
          />
        </div>
      </SettingsRow>
      {palette === 'custom' && <AccentInput />}
    </>
  );
}

export function GreetingSettings() {
  const { t } = useTranslation();
  const greeting = useSupporterGreeting();
  const { supporterGreetingEnabled: enabled, supporterGreeting: text, supporterName: name, supporterIcon: icon, supporterSplash: scene } =
    useUiStore((s) => s.settings);
  const update = useUiStore((s) => s.update);
  function edit(field: 'supporterName' | 'supporterGreeting', value: string) {
    const patch = UiSettingsPatchSchema.safeParse({ [field]: value });
    if (patch.success) update({ [field]: value });
  }
  return (
    <>
      <div className="relative isolate mt-1 flex min-h-28 items-center justify-center gap-3 overflow-hidden rounded-lg bg-background px-7 pt-9 pb-3">
        <div aria-hidden="true" className="splash-scenery" data-splash={scene}><i /><b /></div>
        <div className="shrink-0">{icon === 'default' ? <AllayHead size={40} /> : <SupporterMark icon={icon} size={40} />}</div>
        <span className="line-clamp-2 max-w-[75%] text-base font-semibold wrap-anywhere" dir="auto" title={greeting || undefined} data-testid="support-greeting-preview">
          {greeting || t('brand.wordmark')}
        </span>
      </div>
      <SettingsRow label={t('support.showGreeting')} hint={t('support.greetingHint')} htmlFor="support-greeting-toggle">
        <Switch id="support-greeting-toggle" checked={enabled} onCheckedChange={(value) => update({ supporterGreetingEnabled: value })} />
      </SettingsRow>
      {enabled && (
        <>
          <SettingsRow label={t('support.nickname')} hint={t('support.nicknameHint')} htmlFor="support-name">
            <Input id="support-name" className={CONTROL_W} maxLength={20} value={name} autoComplete="off"
              onChange={(e) => edit('supporterName', e.currentTarget.value)} />
          </SettingsRow>
          <SettingsRow stacked label={t('support.greeting')} htmlFor="support-greeting" hint={t('support.variables')}>
            <Input id="support-greeting" className="min-w-0 flex-1" maxLength={60} autoComplete="off" value={text}
              placeholder={t('support.autoGreeting')} onChange={(e) => edit('supporterGreeting', e.currentTarget.value)} />
            <Button variant="secondary" disabled={!text} onClick={() => edit('supporterGreeting', '')}>{t('support.restoreGreeting')}</Button>
          </SettingsRow>
        </>
      )}
      <SettingsRow stacked label={t('support.splashTitle')}>
        <div className="w-full pt-1">
          <TileGroup
            label={t('support.splashTitle')} testId="support-scene" columns={3}
            value={scene} options={SupporterSplashSchema.options} onChange={(supporterSplash) => update({ supporterSplash })}
            render={(id, selected) => (
              <span className="flex items-center justify-between gap-2 text-sm">
                {t(`support.scenes.${id}`)}
                {selected && <Check weight="bold" size={16} className="text-primary-text" />}
              </span>
            )}
          />
        </div>
      </SettingsRow>
    </>
  );
}

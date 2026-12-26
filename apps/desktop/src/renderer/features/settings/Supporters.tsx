import { AllayHead } from '@allay/mascot';
import { SupporterMark } from '@allay/ui/brand';
import { Button } from '@allay/ui/components/button';
import { Badge, Input } from '@allay/ui/components/misc';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@allay/ui/components/select';
import { Switch } from '@allay/ui/components/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@allay/ui/components/tabs';
import { ICON } from '@allay/ui/lib/icons';
import { Check, Copy, FilmSlate, Gift, Heart, PaintBrush, Palette, SunHorizon, SquaresFour } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SupporterCopyTarget } from '../../../shared/ipc-contract';
import type { SupporterBadgeStyle } from '../../../shared/settings';
import { ACTIVATION_URL } from '../../../shared/supporter-links';
import { ActivationReplySchema, DeviceReplySchema, MAX_ACTIVATION_LENGTH, SupporterIconSchema, type SupporterState } from '../../../shared/supporters';
import { displaySupporters, refreshSupporters, useSupporterStore } from '../../stores/supporterStore';
import { useUiStore } from '../../stores/uiStore';
import { TileGroup } from './choices';
import { CONTROL_W, SettingsRow, SettingsSection } from './layout';
import { badgeLabel, frameDigits, supporterBadges } from './supporterBadges';
import { GreetingSettings, PaletteSettings } from './SupporterPersonalization';

const ROLE_ICONS = { supporter: Heart, creator: FilmSlate, gift: Gift };

function GrantIdentity({ grant }: { grant: SupporterState['grants'][number] }) {
  const { t } = useTranslation();
  return (
    <span className="flex flex-wrap items-center gap-2">
      {grant.roles.map((role) => {
        const Icon = ROLE_ICONS[role];
        return (
          <span key={role} className="inline-flex items-center gap-1 font-medium">
            <Icon weight="fill" size={ICON.sm} className="text-primary-text" aria-hidden="true" />
            {t(`support.roles.${role}`)}
          </span>
        );
      })}
      {grant.frame !== undefined && (
        <Badge data-testid="support-frame">
          <span className="num">{t('support.frame', { n: frameDigits(grant.frame) })}</span>
          {grant.frame <= 60 && <span>· {t('support.firstSecond')}</span>}
        </Badge>
      )}
    </span>
  );
}

export function SupporterSection() {
  const { t } = useTranslation();
  const { available, grants, problem } = useSupporterStore();
  const [device, setDevice] = useState('');
  const [copied, setCopied] = useState<SupporterCopyTarget>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const api = window.allay.supporters;
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(undefined), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  if (!available) return null;
  const act = async (task: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setMessage('');
    setCopied(undefined);
    try {
      await task();
    } catch {
      setMessage('unavailable');
    } finally {
      setBusy(false);
      setConfirm('');
    }
  };
  const copy = async (what: SupporterCopyTarget) => {
    if (what === 'device') {
      const result = DeviceReplySchema.parse(await api.deviceCode());
      if (!result.ok) {
        setMessage(result.reason);
        return;
      }
      setDevice(result.code);
    }
    if (await api.copy(what)) setCopied(what);
    else setMessage('copyFailed');
  };
  const copyButton = (what: SupporterCopyTarget, label: string) => (
    <Button variant="secondary" disabled={busy} aria-label={label} data-testid={'support-' + what} onClick={() => void act(() => copy(what))}>
      {copied === what ? <Check aria-hidden="true" className="text-primary-text" /> : <Copy aria-hidden="true" />}
      <span aria-live="polite">{copied === what ? t('support.copied') : label}</span>
    </Button>
  );
  const change = async (id?: string) => {
    const value = input.current?.value.trim() ?? '';
    if (input.current) input.current.value = '';
    if (!id && (!value || value.startsWith('AM-K1.'))) {
      setMessage(value ? 'grantHint' : 'invalid-code');
      return;
    }
    const result = ActivationReplySchema.parse(await (id ? api.removeLocal(id) : api.activate(value)));
    displaySupporters(result.state);
    setMessage(result.ok ? (id ? 'removed' : 'activated') : (result.state.problem ?? 'invalid-code'));
  };
  const issue = message || problem;
  const recoverable = issue === 'damaged' || issue === 'missing-identity';
  return (
    <SettingsSection title={t('support.title')} description={t('support.intro')} testId="support-section">
      {grants.length > 0 && (
        <SettingsRow
          testId="support-active"
          label={
            <span className="inline-flex items-center gap-2 font-semibold">
              {t('support.active')}
              <Badge className="bg-primary-soft text-primary-text">{t('support.badges.pro')}</Badge>
            </span>
          }
          hint={t('support.refresh')}
        >
          <Button variant="secondary" data-testid="support-customize" onClick={() => useUiStore.getState().openDialog('settings', 'appearance')}>
            <PaintBrush aria-hidden="true" />
            {t('support.customize')}
          </Button>
        </SettingsRow>
      )}
      {grants.map((grant) => (
        <SettingsRow
          key={grant.grantId}
          testId="support-grant"
          label={<GrantIdentity grant={grant} />}
          hint={confirm === grant.grantId ? t('support.removeHint') : <span className="num">{t('support.grantId', { id: grant.grantId.slice(0, 8) })}</span>}
        >
          {confirm === grant.grantId && (
            <Button variant="ghost" disabled={busy} onClick={() => setConfirm('')}>
              {t('support.cancel')}
            </Button>
          )}
          <Button
            variant={confirm === grant.grantId ? 'destructive' : 'ghost'}
            disabled={busy}
            data-testid="support-remove"
            onClick={() => (confirm === grant.grantId ? void act(() => change(grant.grantId)) : setConfirm(grant.grantId))}
          >
            {t(confirm === grant.grantId ? 'support.confirmRemove' : 'support.remove')}
          </Button>
        </SettingsRow>
      ))}
      {grants.length > 0 && <hr className="my-2 border-divider" />}
      <SettingsRow label={t('support.device')} hint={t('support.deviceHint')}>
        {copyButton('device', t('support.copyDevice'))}
      </SettingsRow>
      {device && (
        <Input
          aria-label={t('support.device')}
          className="num bg-well text-xs text-fg-muted"
          readOnly
          value={device}
          onFocus={(e) => e.target.select()}
          data-testid="support-code"
        />
      )}
      <SettingsRow label={t('support.visit')} hint={<span className="select-text">{ACTIVATION_URL}</span>}>
        {copyButton('url', t('support.copyUrl'))}
      </SettingsRow>
      <SettingsRow stacked label={t('support.enter')} hint={t('support.inputHint')} htmlFor="activation-code">
        <Input
          ref={input}
          type="password"
          autoComplete="off"
          spellCheck={false}
          id="activation-code"
          maxLength={MAX_ACTIVATION_LENGTH}
          placeholder="AM-A1.…"
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void act(() => change());
            }
          }}
        />
        <Button variant="secondary" disabled={busy} data-testid="support-activate" onClick={() => void act(() => change())}>
          {t(grants.length ? 'support.update' : 'support.activate')}
        </Button>
      </SettingsRow>
      <div className="flex flex-wrap items-center gap-2 text-xs" role="status">
        {issue && (
          <span className={['activated', 'removed', 'archived'].includes(issue) ? 'text-primary-text' : 'text-danger'}>
            {t(`support.${issue}`)}
          </span>
        )}
        {issue === 'unavailable' && (
          <Button variant="secondary" disabled={busy} onClick={() => void act(refreshSupporters)}>
            {t('support.retry')}
          </Button>
        )}
        {recoverable && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() =>
              confirm !== 'archive'
                ? setConfirm('archive')
                : void act(async () => {
                    const state = await api.recover('archive-damaged');
                    displaySupporters(state);
                    setDevice('');
                    if (!state.problem) setMessage('archived');
                  })
            }
          >
            {t(confirm === 'archive' ? 'support.confirmArchive' : 'support.archive')}
          </Button>
        )}
        {confirm === 'archive' && (
          <Button variant="ghost" onClick={() => setConfirm('')}>
            {t('support.cancel')}
          </Button>
        )}
      </div>
      <SettingsRow label={t('support.profile')} hint={t('support.profileHint')}>
        {copyButton('profile', t('support.copyProfile'))}
      </SettingsRow>
      <SettingsRow label={t('support.creator')} hint={t('support.creatorHint')}>
        {copyButton('creator', t('support.copyCreator'))}
      </SettingsRow>
    </SettingsSection>
  );
}

export function SupporterAppearance() {
  const { t } = useTranslation();
  const active = useSupporterStore((s) => s.grants.length > 0);
  if (!active) return null;
  return (
    <SettingsSection title={t('support.appearance')}>
      <Tabs defaultValue="icons">
        <TabsList className="mb-2 flex-wrap gap-1" aria-label={t('support.appearance')}>
          <TabsTrigger value="icons" data-testid="support-tab-icons"><SquaresFour size={ICON.sm} />{t('support.iconsTab')}</TabsTrigger>
          <TabsTrigger value="colors" data-testid="support-tab-colors"><Palette size={ICON.sm} />{t('support.colorsTab')}</TabsTrigger>
          <TabsTrigger value="welcome" data-testid="support-tab-welcome"><SunHorizon size={ICON.sm} />{t('support.welcomeTab')}</TabsTrigger>
        </TabsList>
        <TabsContent value="icons"><IconSettings /></TabsContent>
        <TabsContent value="colors"><PaletteSettings /></TabsContent>
        <TabsContent value="welcome"><GreetingSettings /></TabsContent>
      </Tabs>
    </SettingsSection>
  );
}

function IconSettings() {
  const { t } = useTranslation();
  const grants = useSupporterStore((s) => s.grants);
  const badge = useUiStore((s) => s.settings.supporterBadge);
  const style = useUiStore((s) => s.settings.supporterBadgeStyle);
  const icon = useUiStore((s) => s.settings.supporterIcon);
  const update = useUiStore((s) => s.update);
  const { choices, selected } = supporterBadges(grants, style);
  if (selected === undefined) return null;
  return (
    <>
      <SettingsRow label={t('support.badge')} hint={t('support.badgeHint')} htmlFor="support-badge">
        <Select<SupporterBadgeStyle>
          value={selected}
          disabled={!badge}
          onValueChange={(value) => {
            if (value !== null && choices.includes(value)) update({ supporterBadgeStyle: value });
          }}
        >
          <SelectTrigger className={CONTROL_W} aria-label={t('support.badgeStyle')} data-testid="support-badge-style">
            <SelectValue>{badgeLabel(t, selected)}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {choices.map((choice) => (
              <SelectItem key={choice} value={choice} data-testid={'support-style-' + choice}>
                {typeof choice === 'number' ? t('support.frame', { n: frameDigits(choice) }) : badgeLabel(t, choice)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Switch id="support-badge" checked={badge} onCheckedChange={(supporterBadge) => update({ supporterBadge })} />
      </SettingsRow>
      <SettingsRow stacked label={t('support.icon')} hint={t('support.iconHint')}>
        <div className="w-full pt-1">
          <TileGroup
            label={t('support.icon')}
            value={icon}
            options={SupporterIconSchema.options}
            columns={3}
            testId="support-icon"
            onChange={(supporterIcon) => update({ supporterIcon })}
            render={(id, checked) => (
              <span className="flex items-center gap-2.5">
                {id === 'default' ? <AllayHead size={40} /> : <SupporterMark icon={id} size={40} />}
                <span className="min-w-0 text-sm font-medium">{t(`support.${id}`)}</span>
                {checked && <Check size={ICON.sm} weight="bold" className="ml-auto text-primary-text" aria-hidden="true" />}
              </span>
            )}
          />
        </div>
      </SettingsRow>
    </>
  );
}

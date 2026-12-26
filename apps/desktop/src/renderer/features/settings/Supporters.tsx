import { AllayHead } from '@allay/mascot';
import { SupporterMark } from '@allay/ui/brand';
import { Button } from '@allay/ui/components/button';
import { Input } from '@allay/ui/components/misc';
import { Switch } from '@allay/ui/components/switch';
import { Check, Copy } from '@phosphor-icons/react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ACTIVATION_URL } from '../../../shared/supporter-links';
import { ActivationReplySchema, DeviceReplySchema, MAX_ACTIVATION_LENGTH, SupporterIconSchema } from '../../../shared/supporters';
import { displaySupporters, refreshSupporters, useSupporterStore } from '../../stores/supporterStore';
import { useUiStore } from '../../stores/uiStore';
import { SettingsRow, SettingsSection } from './layout';

export function SupporterSection() {
  const { t } = useTranslation();
  const { available, grants, problem } = useSupporterStore();
  const [device, setDevice] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const api = window.allay.supporters;
  if (!available) return null;
  const act = async (task: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      await task();
    } catch {
      setMessage('unavailable');
    } finally {
      setBusy(false);
      setConfirm('');
    }
  };
  const copy = async (what: 'device' | 'url') => {
    if (what === 'device') {
      const result = DeviceReplySchema.parse(await api.deviceCode());
      if (!result.ok) {
        setMessage(result.reason);
        return;
      }
      setDevice(result.code);
    }
    setMessage((await api.copy(what)) ? 'copied' : 'unavailable');
  };
  const change = async (id?: string) => {
    const value = input.current?.value.trim() ?? '';
    if (input.current) input.current.value = '';
    if (!id && !value) {
      setMessage('invalid-code');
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
      {grants.map(({ grantId, roles, frame }) => (
        <SettingsRow
          key={grantId}
          label={
            <span className="text-primary-text">
              {t(roles.includes('creator') ? 'support.creator' : 'support.pro')}
              {frame && ' · ' + t('support.frame', { n: String(frame).padStart(4, '0') })}
            </span>
          }
          hint={t(confirm === grantId ? 'support.removeHint' : 'support.activeHint')}
        >
          {confirm === grantId && (
            <Button variant="ghost" disabled={busy} onClick={() => setConfirm('')}>
              {t('support.cancel')}
            </Button>
          )}
          <Button
            variant="secondary"
            disabled={busy}
            data-testid="support-remove"
            onClick={() => (confirm === grantId ? void act(() => change(grantId)) : setConfirm(grantId))}
          >
            {t(confirm === grantId ? 'support.confirmRemove' : 'support.remove')}
          </Button>
        </SettingsRow>
      ))}
      <SettingsRow label={t('support.device')} hint={t('support.deviceHint')}>
        <Button variant="secondary" disabled={busy} data-testid="support-device" onClick={() => void act(() => copy('device'))}>
          <Copy />
          {t('support.copyDevice')}
        </Button>
      </SettingsRow>
      {device && (
        <input
          aria-label={t('support.device')}
          className="w-full min-w-0 bg-transparent font-mono text-xs text-fg-muted"
          readOnly
          value={device}
          onFocus={(e) => e.target.select()}
          data-testid="support-code"
        />
      )}
      <SettingsRow label={t('support.visit')} hint={<span className="select-text">{ACTIVATION_URL}</span>}>
        <Button variant="secondary" disabled={busy} onClick={() => void act(() => copy('url'))}>
          <Copy />
          {t('support.copyUrl')}
        </Button>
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
        <Button disabled={busy} data-testid="support-activate" onClick={() => void act(() => change())}>
          {t('support.activate')}
        </Button>
      </SettingsRow>
      <div className="flex flex-wrap items-center gap-2 text-xs" role="status">
        {issue && (
          <span className={['copied', 'activated', 'removed', 'archived'].includes(issue) ? 'text-primary-text' : 'text-danger'}>
            {t('support.' + issue)}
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
    </SettingsSection>
  );
}

export function SupporterAppearance() {
  const { t } = useTranslation();
  const active = useSupporterStore((s) => s.grants.length > 0);
  const badge = useUiStore((s) => s.settings.supporterBadge);
  const icon = useUiStore((s) => s.settings.supporterIcon);
  const update = useUiStore((s) => s.update);
  if (!active) return null;
  return (
    <SettingsSection title={t('support.appearance')}>
      <SettingsRow label={t('support.badge')} htmlFor="support-badge">
        <Switch id="support-badge" checked={badge} onCheckedChange={(supporterBadge) => update({ supporterBadge })} />
      </SettingsRow>
      <SettingsRow stacked label={t('support.icon')} hint={t('support.iconHint')}>
        {SupporterIconSchema.options.map((id) => (
          <button
            type="button"
            key={id}
            aria-pressed={icon === id}
            data-testid={'support-icon-' + id}
            className="flex min-h-14 flex-1 items-center justify-center gap-2 rounded-lg bg-control text-xs hover:bg-control-hi aria-pressed:ring-2 aria-pressed:ring-primary"
            onClick={() => update({ supporterIcon: id })}
          >
            {id === 'default' ? <AllayHead size={24} /> : <SupporterMark icon={id} size={24} />}
            {t('support.' + id)}
            {icon === id && <Check size={14} weight="bold" />}
          </button>
        ))}
      </SettingsRow>
    </SettingsSection>
  );
}

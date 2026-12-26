import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, CheckCircle, LockKey, Eraser, Key, Desktop, Eye, EyeSlash, CaretDown, Lifebuoy } from '@phosphor-icons/react';
import { Button } from '@allay/ui/components/button';
import { Input } from '@allay/ui/components/misc';
import { z } from 'zod';
import { ACTIVATION_API } from '../../../../desktop/src/shared/supporter-links';
import { parseDeviceCode } from '../../../../desktop/src/shared/supporters';
import { usePrefs } from '../prefs';
import { messages } from './messages';
import { CopyCode } from './CopyCode';
import { portalCopy } from './portalCopy';
import { DownloadBackup, Grant, ImportBackup } from './Backup';

const ResultSchema = z.union([
  z.strictObject({
    status: z.enum(['issued', 'reissued']),
    code: z.string().startsWith('AM-A1.').max(4096),
    used: z.int().min(1).max(5),
    claimCode: z.string().startsWith('AM-C1.').max(80).optional(),
  }),
  z.strictObject({
    status: z.literal('limit_reached'),
    devices: z.array(z.strictObject({ slot: z.int().min(1).max(5), suffix: z.string().length(4) })).max(5),
  }),
  z.strictObject({ status: z.enum(['invalid_key', 'invalid_device', 'invalid_request', 'rate_limited', 'unavailable']) }),
]);
type Result = z.infer<typeof ResultSchema>;

export function Activation({ openProfile, clear, setReady }: { openProfile: (value: string) => void; clear: () => void; setReady: (ready: boolean) => void }) {
  const { language } = usePrefs();
  const t = messages[language];
  const [grant, setGrant] = useState('');
  const [deviceCode, setDeviceCode] = useState('');
  const [imported, setImported] = useState(false);
  const [backupRequested, setBackupRequested] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [visible, setVisible] = useState(false);
  const controller = useRef(new AbortController());
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [claim, setClaim] = useState(false);
  const key = useRef<HTMLInputElement>(null);
  const device = useRef<HTMLInputElement>(null);
  const done = result && ('code' in result || 'devices' in result);
  const error = result && !('code' in result) && !('devices' in result) ? result.status : null;
  const ready = !!result && 'code' in result;
  useEffect(() => {
    setReady(ready);
    if ((!ready && !busy) || backupRequested) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [ready, busy, backupRequested, setReady]);
  useEffect(() => {
    const request = controller.current;
    return () => request.abort();
  }, []);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const value = grant.trim();
    const id = deviceCode.trim();
    if (!Grant.safeParse(value).success) {
      setResult({ status: 'invalid_key' });
      key.current?.focus();
      return;
    }
    setBusy(true);
    setVisible(false);
    setResult(null);
    try {
      if (!(await parseDeviceCode(id))) {
        setResult({ status: 'invalid_device' });
        device.current?.focus();
        return;
      }
      const response = await fetch((import.meta.env.DEV ? '' : ACTIVATION_API) + '/api/activate', {
        method: 'POST',
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: value, deviceCode: id, claim }),
        signal: AbortSignal.any([controller.current.signal, AbortSignal.timeout(15000)]),
      });
      const data = ResultSchema.parse(await response.json());
      setResult(data);
    } catch {
      setResult({ status: 'unavailable' });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-live="polite" className="ac-panel" data-testid="activation-panel">
      {!done && (
        <form autoComplete="off" onSubmit={(e) => void submit(e)}>
          <h2>{t.heading}</h2>
          <div className="ac-key-row">
            <label htmlFor="grant">{t.key}</label>
            <ImportBackup id="backup-import" disabled={busy} fill={(value) => {
              setVisible(false);
              setGrant(value);
              setImported(true);
              setResult(null);
              device.current?.focus();
            }} />
          </div>
          <div className="ac-input">
            <Key size={20} aria-hidden="true" />
            <Input
              id="grant"
              type={visible ? 'text' : 'password'}
              spellCheck={false}
              autoCapitalize="off"
              placeholder="AM-K1.…"
              ref={key}
              value={grant}
              onChange={(event) => { setGrant(event.target.value); setImported(false); setResult(null); }}
              readOnly={busy}
              autoComplete="off"
              maxLength={80}
              aria-invalid={error === 'invalid_key'}
              aria-describedby="grant-hint"
            />
            <Button type="button" variant="ghost" size="icon" aria-label={visible ? t.hideKey : t.showKey}
              onClick={() => setVisible(!visible)} disabled={busy}>
              {visible ? <EyeSlash size={18} /> : <Eye size={18} />}
            </Button>
          </div>
          <p id="grant-hint">{imported ? t.imported : t.keyHint}</p>
          {error === 'invalid_key' && <p className="ac-error" role="alert">{t.invalid_key}</p>}
          <details className="ac-help">
            <summary><Lifebuoy size={16} />{t.help}<CaretDown size={13} /></summary>
            <p><strong>{t.haveKey}</strong> {t.reissueHelp}</p>
            <p><strong>{t.lostKey}</strong> {t.answer}</p>
          </details>
          <label htmlFor="device">{t.device}</label>
          <div className="ac-input">
            <Desktop size={20} aria-hidden="true" />
            <Input
              id="device"
              placeholder="AM-D1.…"
              ref={device}
              value={deviceCode}
              onChange={(event) => { setDeviceCode(event.target.value); setResult(null); }}
              readOnly={busy}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              maxLength={80}
              aria-invalid={error === 'invalid_device'}
              aria-describedby="device-hint"
            />
          </div>
          <p id="device-hint">{t.deviceHint}</p>
          {error === 'invalid_device' && <p className="ac-error" role="alert">{t.invalid_device}</p>}
          <details data-testid="manual-claim">
            <summary>{claim ? t.claim : t.manual}<CaretDown size={13} /></summary>
            <p>{t.claimHint}</p>
            <label className="ac-opt">
              <input type="checkbox" disabled={busy} checked={claim} onChange={(e) => setClaim(e.currentTarget.checked)} />
              {t.claim}
            </label>
          </details>
          {error && error !== 'invalid_key' && error !== 'invalid_device' && (
            <p className="ac-error" role="alert">
              {t[error]}
            </p>
          )}
          <Button type="submit" className="ac-button" disabled={busy}>
            {busy ? t.sending : t.submit}
            <ArrowRight size={18} />
          </Button>
          <p className="ac-privacy">
            <LockKey size={15} />
            {t.privacy}
          </p>
        </form>
      )}
      {result && 'code' in result && (
        <>
          <h2 className="ac-success-title">
            <CheckCircle size={25} />
            {result.status === 'issued' ? t.done : t.reissued}
          </h2>
          <p>{t.instructions}</p>
          <CopyCode code={result.code} label={t.copy} />
          <DownloadBackup
            grant={grant.trim()} device={deviceCode.trim()} activation={result.code}
            claim={result.claimCode} onRequest={() => setBackupRequested(true)}
          />
          <details className="ac-private" onToggle={(event) => setReveal(event.currentTarget.open)}>
            <summary>{t.manualSave}</summary>
            {reveal && (
              <>
                <h3>{t.key}</h3>
                <CopyCode code={grant.trim()} label={t.copyGrant} />
                <h3>{t.device}</h3>
                <CopyCode code={deviceCode.trim()} label={t.copyDevice} />
              </>
            )}
          </details>
          <div className="ac-meter">
            <span>{t.used}</span>
            <b>{result.used} / 5</b>
          </div>
          {result.claimCode ? (
            <>
              <h3>{t.claimCode}</h3>
              <p>{t.claimInfo}</p>
              <CopyCode code={result.claimCode} label={t.copyClaim} />
            </>
          ) : (
            claim && <p>{t.claimUnavailable}</p>
          )}
          <Button type="button" variant="secondary" className="ac-secondary" data-testid="open-profile" onClick={() => openProfile(grant.trim())}>
            {portalCopy[language].open}
            <ArrowRight size={17} />
          </Button>
          <Button variant="link" className="ac-text" type="button" data-testid="clear-activation" onClick={clear}>
            <Eraser size={16} />{t.another}
          </Button>
        </>
      )}
      {result && 'devices' in result && (
        <>
          <h2>{t.limit_reached}</h2>
          <p>{t.transfer}</p>
          {result.devices.map((row) => (
            <div key={row.slot} className="ac-meter">
              <span>
                {t.slot} {row.slot}
              </span>
              <b>
                {t.suffix} · {row.suffix}
              </b>
            </div>
          ))}
          <Button variant="link" className="ac-text" type="button" onClick={() => setResult(null)}>
            {t.retry}
          </Button>
        </>
      )}
    </section>
  );
}

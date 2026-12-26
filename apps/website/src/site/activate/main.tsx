import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowLeft, ArrowRight, CheckCircle, Copy, IconContext, LockKey } from '@phosphor-icons/react';
import { ICON_DEFAULTS } from '@allay/ui/lib/icons';
import { useTranslation, I18nextProvider } from 'react-i18next';
import { Nav } from '../components/Nav';
import { Footer } from '../components/Footer';
import { initSiteI18n } from '../i18n';
import { ActivationArt, brandMessages } from '@allay/ui/brand';
import { z } from 'zod';
import { ACTIVATION_API } from '../../../../desktop/src/shared/supporter-links';
import { DigestSchema, parseDeviceCode } from '../../../../desktop/src/shared/supporters';
import { initPrefs, usePrefs } from '../prefs';
import { messages } from './messages';
import '../site.css';
import './page.css';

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
type Texts = (typeof messages)['zh-CN'];

function CopyCode({ code, label, t }: { code: string; label: string; t: Texts }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'fallback'>('idle');
  const ref = useRef<HTMLTextAreaElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setStatus('copied');
    } catch {
      ref.current?.focus();
      ref.current?.select();
      setStatus('fallback');
    }
  }
  return (
    <div className="ac-copy">
      <textarea
        aria-label={label}
        ref={ref}
        rows={code.length > 80 ? 4 : 2}
        readOnly
        spellCheck={false}
        onFocus={(e) => e.target.select()}
        value={code}
      />
      <button type="button" className="ac-button" onClick={() => void copy()}>
        <Copy size={18} />
        {status === 'copied' ? t.copied : label}
      </button>
      {status === 'fallback' && <p role="status">{t.fallback}</p>}
    </div>
  );
}

function Activate() {
  const { language } = usePrefs();
  const { i18n } = useTranslation();
  useEffect(() => {
    if (i18n.language !== language) void i18n.changeLanguage(language);
  }, [language, i18n]);
  const t = messages[language];
  const brand = brandMessages[language];
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [claim, setClaim] = useState(false);
  const key = useRef<HTMLInputElement>(null);
  const device = useRef<HTMLInputElement>(null);
  const done = result && ('code' in result || 'devices' in result);
  const error = result && !('code' in result) && !('devices' in result) ? result.status : null;
  useEffect(() => {
    document.title = t.title + ' · ' + brand.wordmark;
  }, [brand, t]);
  useEffect(() => {
    const reset = () => {
      setResult(null);
      if (key.current) key.current.value = '';
      if (device.current) device.current.value = '';
    };
    window.addEventListener('pagehide', reset);
    return () => window.removeEventListener('pagehide', reset);
  }, []);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const value = key.current?.value.trim() ?? '';
    const id = device.current?.value.trim() ?? '';
    if (!value.startsWith('AM-K1.') || !DigestSchema.safeParse(value.slice(6)).success) {
      setResult({ status: 'invalid_key' });
      key.current?.focus();
      return;
    }
    setBusy(true);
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
        signal: AbortSignal.timeout(15000),
      });
      const data = ResultSchema.parse(await response.json());
      setResult(data);
    } catch {
      setResult({ status: 'unavailable' });
    } finally {
      setBusy(false);
    }
  }
  const reset = () => {
    setResult(null);
    setClaim(false);
  };
  return (
    <div className="ac-page">
      <Nav subpage />
      <main className="ac-body">
        <div className="ac-intro">
          <a className="ac-back" href="../">
            <ArrowLeft size={15} />
            {t.back}
          </a>
          <div className="ac-art">
            <ActivationArt />
          </div>
          <h1>{t.title}</h1>
          <p>{t.lead}</p>
          {__SPONSOR_URL__ && (
            <a className="ac-back mt-4" href={__SPONSOR_URL__} target="_blank" rel="noopener noreferrer">
              {t.sponsor}
              <ArrowRight size={15} />
            </a>
          )}
          <details>
            <summary>{t.help}</summary>
            <p>{t.answer}</p>
          </details>
        </div>
        <section aria-live="polite" className="ac-panel" data-testid="activation-panel">
          {!done && (
            <form autoComplete="off" onSubmit={(e) => void submit(e)}>
              <h2>{t.heading}</h2>
              <label htmlFor="grant">{t.key}</label>
              <input
                id="grant"
                type="password"
                placeholder="AM-K1.…"
                ref={key}
                readOnly={busy}
                autoComplete="off"
                maxLength={80}
                aria-invalid={error === 'invalid_key'}
                aria-describedby="grant-hint"
              />
              <p id="grant-hint">{t.keyHint}</p>
              <label htmlFor="device">{t.device}</label>
              <input
                id="device"
                placeholder="AM-D1.…"
                ref={device}
                readOnly={busy}
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                maxLength={80}
                aria-invalid={error === 'invalid_device'}
                aria-describedby="device-hint"
              />
              <p id="device-hint">{t.deviceHint}</p>
              <label className="ac-opt">
                <input type="checkbox" disabled={busy} checked={claim} onChange={(e) => setClaim(e.currentTarget.checked)} />
                {t.claim}
              </label>
              {claim && <p>{t.claimHint}</p>}
              {error && (
                <p className="ac-error" role="alert">
                  {t[error]}
                </p>
              )}
              <button className="ac-button" disabled={busy}>
                {busy ? t.sending : t.submit}
                <ArrowRight size={18} />
              </button>
              <p className="ac-privacy">
                <LockKey size={15} />
                {t.privacy}
              </p>
            </form>
          )}
          {result && 'code' in result && (
            <>
              <h2>
                <CheckCircle size={25} />
                {result.status === 'issued' ? t.done : t.reissued}
              </h2>
              <p>{t.instructions}</p>
              <CopyCode code={result.code} label={t.copy} t={t} />
              <div className="ac-meter">
                <span>{t.used}</span>
                <b>{result.used} / 5</b>
              </div>
              {result.claimCode ? (
                <>
                  <h3>{t.claimCode}</h3>
                  <p>{t.claimInfo}</p>
                  <CopyCode code={result.claimCode} label={t.copyClaim} t={t} />
                </>
              ) : (
                claim && <p>{t.claimUnavailable}</p>
              )}
              <button className="ac-text" type="button" onClick={reset}>
                {t.another}
              </button>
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
              <button className="ac-text" type="button" onClick={reset}>
                {t.retry}
              </button>
            </>
          )}
        </section>
      </main>
      <Footer />
    </div>
  );
}

const prefs = initPrefs();
void initSiteI18n(prefs.language).then((i18n) => {
  createRoot(document.getElementById('root')!).render(
    <I18nextProvider i18n={i18n}>
      <IconContext.Provider value={ICON_DEFAULTS}>
        <Activate />
      </IconContext.Provider>
    </I18nextProvider>,
  );
});

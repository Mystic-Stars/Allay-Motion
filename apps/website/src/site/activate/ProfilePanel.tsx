import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, CheckCircle, LockKey } from '@phosphor-icons/react';
import { Button } from '@allay/ui/components/button';
import { Input } from '@allay/ui/components/misc';
import type { Profile } from '../../../../activation/src/community-schema';
import { usePrefs } from '../prefs';
import type { Session } from './community';
import { frameLabel, portalCopy } from './portalCopy';
import { Wall } from './Wall';
import { ImportBackup } from './Backup';

export function RequestError({ session }: { session: Session }) {
  const t = portalCopy[usePrefs().language];
  return session.error && <p className="ac-error" role="alert">{t[session.error]}</p>;
}

export function Login({ session, start }: { session: Session; start?: () => void }) {
  const t = portalCopy[usePrefs().language];
  const key = useRef<HTMLInputElement>(null);

  return (
    <form
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        void session.load(key.current?.value);
      }}
    >
      <h2>{start ? t.enterCreator : t.enter}</h2>
      <div className="ac-key-row">
        <label htmlFor="profile-key">{t.key}</label>
        <ImportBackup id={start ? 'creator-import' : 'profile-import'} disabled={!!session.busy} fill={(value) => {
          if (key.current) {
            key.current.value = value;
            key.current.focus();
            session.dismiss();
          }
        }} />
      </div>
      <Input
        ref={key} id="profile-key" type="password" maxLength={80} placeholder="AM-K1.…"
        autoComplete="off" readOnly={!!session.busy} aria-describedby="profile-hint"
        aria-invalid={session.error === 'invalid_key'} onChange={session.dismiss}
      />
      <p className="ac-privacy" id="profile-hint"><LockKey size={15} />{t.keyHint}</p>
      <RequestError session={session} />
      <Button data-testid="profile-login" className="ac-button" type="submit" disabled={!!session.busy}>
        {session.busy ? t.loading : start ? t.continueCreator : t.enter}
        <ArrowRight size={18} />
      </Button>
      {start && (
        <Button data-testid="creator-new" variant="secondary" className="ac-secondary" type="button" disabled={!!session.busy} onClick={start}>
          {t.new}
        </Button>
      )}
    </form>
  );
}

function EditCredit({ session, profile }: { session: Session; profile: Profile }) {
  const t = portalCopy[usePrefs().language];
  const [publish, setPublish] = useState(!!profile.name);
  const [name, setName] = useState(profile.name ?? '');
  const [frame, setFrame] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [saved, setSaved] = useState(false);
  const [showWall, setShowWall] = useState(false);
  const supporter = profile.roles.includes('supporter');
  const chosen = !profile.frame && frame ? Number(frame) : undefined;
  const changed = !!chosen || (publish ? name.trim() : null) !== profile.name;
  useEffect(() => {
    setName(profile.name ?? '');
    setPublish(!!profile.name);
    setFrame('');
    setConfirmed(false);
  }, [profile]);

  function choose(value: string) {
    setFrame(value);
    setConfirmed(false);
    setSaved(false);
    session.dismiss();
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!changed || session.busy || (chosen && !confirmed)) return;
    if (await session.save(publish ? name.trim() : null, chosen)) {
      setSaved(true);
    }
  }

  return (
    <form autoComplete="off" onSubmit={(e) => void save(e)} onChange={() => { setSaved(false); session.dismiss(); }}>
      <h2>{t.edit}</h2>
      <fieldset disabled={!!session.busy}>
        <label className="ac-opt">
          <input id="publish-name" type="checkbox" checked={publish} onChange={(e) => setPublish(e.currentTarget.checked)} />
          {t.publish}
        </label>
        {publish && (
          <>
            <label htmlFor="credit-name">{t.name}</label>
            <Input
              id="credit-name" value={name} required maxLength={40} autoComplete="off"
              onChange={(e) => setName(e.currentTarget.value)} aria-describedby="credit-hint"
            />
          </>
        )}
        <p id="credit-hint">{publish ? t.publicHint : t.privateHint}</p>
        {!supporter ? <p>{t.noFrameHint}</p> : profile.frame ? (
          <div className="ac-meter"><b>{frameLabel(t, profile.frame)}</b><CheckCircle size={18} /></div>
        ) : (
          <>
            <label htmlFor="frame-number">{t.choose}</label>
            <Input
              id="frame-number" inputMode="numeric" value={frame} maxLength={6} pattern="0*[1-9][0-9]*"
              aria-describedby="frame-hint" aria-invalid={session.error === 'frame_taken'}
              onChange={(e) => choose(e.currentTarget.value.replace(/\D/g, ''))}
            />
            <p id="frame-hint">{t.chooseHint}</p>
            <details onToggle={(e) => setShowWall(e.currentTarget.open)}>
              <summary>{t.chooseFirst}</summary>
              {showWall && <Wall pick={(n) => choose(String(n))} selected={chosen} />}
            </details>
            {!!chosen && (
              <label className="ac-opt">
                <input id="confirm-frame" type="checkbox" required checked={confirmed} onChange={(e) => setConfirmed(e.currentTarget.checked)} />
                {frameLabel(t, chosen)} · {t.confirm}
              </label>
            )}
          </>
        )}
      </fieldset>
      <RequestError session={session} />
      <Button className="ac-button" type="submit" data-testid="profile-save" disabled={!!session.busy || !changed || (!!chosen && !confirmed)}>
        {session.busy === 'save' ? t.saving : t.save}
      </Button>
      {saved && <p className="ac-saved" role="status"><CheckCircle size={17} />{t.saved}</p>}
      <p>{t.sync}</p>
    </form>
  );
}

export function ProfilePanel({ session, showCreator }: { session: Session; showCreator: () => void }) {
  const t = portalCopy[usePrefs().language];
  const { profile } = session;
  if (!profile) return <Login session={session} />;
  if (!profile.roles.length) return (
    <>
      <h2>{t.progress}</h2>
      <p>{t.pendingHint}</p>
      <RequestError session={session} />
      <Button className="ac-button" onClick={showCreator}>{t.creator}</Button>
    </>
  );
  return <EditCredit session={session} profile={profile} />;
}

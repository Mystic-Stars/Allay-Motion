import { useState, type FormEvent } from 'react';
import { ArrowRight, PaperPlaneTilt } from '@phosphor-icons/react';
import { Button } from '@allay/ui/components/button';
import { Input, ToggleGroup, ToggleGroupItem } from '@allay/ui/components/misc';
import { CommunityRequest } from '../../../../activation/src/community-schema';
import { base64Url } from '../../../../desktop/src/shared/supporters';
import { usePrefs } from '../prefs';
import { CopyCode } from './CopyCode';
import { DownloadBackup } from './Backup';
import { Login, RequestError } from './ProfilePanel';
import type { Application, Session } from './community';
import { portalCopy } from './portalCopy';

function ApplicationForm({ session, receipt }: { session: Session; receipt?: string }) {
  const t = portalCopy[usePrefs().language];
  const [saved, setSaved] = useState(false);
  const [platform, setPlatform] = useState<Application['platform']>('bilibili');
  const [invalid, setInvalid] = useState(false);
  const bilibili = platform === 'bilibili';

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (session.busy || (receipt && !saved)) return;
    const data = new FormData(e.currentTarget);
    const strip = (field: string) => String(data.get(field) ?? '').trim().replace(/[?#].*$/, '');
    const details = { platform, profileUrl: strip('profile'), videoUrl: strip('video') };
    if (!CommunityRequest.safeParse({ action: 'apply', key: '', ...details }).success) {
      setInvalid(true);
      return;
    }
    void session.apply(details, receipt);
  }

  return (
    <form autoComplete="off" onSubmit={submit} onChange={() => { setInvalid(false); session.dismiss(); }}>
      <h2>{receipt ? t.receipt : t.creator}</h2>
      {receipt ? (
        <>
          <p>{t.receiptHint}</p>
          <CopyCode id="receipt" code={receipt} label={t.receiptCopy} />
          <DownloadBackup grant={receipt} />
          <label className="ac-opt">
            <input id="receipt-saved" type="checkbox" checked={saved} onChange={(e) => setSaved(e.currentTarget.checked)} required />
            {t.receiptSaved}
          </label>
        </>
      ) : session.profile?.roles.length ? <p>{t.applyExisting}</p> : null}
      <fieldset disabled={!!session.busy}>
        <h3>{t.platform}</h3>
        <ToggleGroup
          aria-label={t.platform}
          value={[platform]} className="ac-platform"
          onValueChange={([value]) => {
            if (value === 'bilibili' || value === 'douyin') setPlatform(value);
            setInvalid(false);
            session.dismiss();
          }}
        >
          <ToggleGroupItem value="bilibili">{t.bilibili}</ToggleGroupItem>
          <ToggleGroupItem value="douyin">{t.douyin}</ToggleGroupItem>
        </ToggleGroup>
        <label htmlFor="profile-url">{t.profileUrl}</label>
        <Input
          type="url" id="profile-url" name="profile" required maxLength={2048}
          autoComplete="off" autoCapitalize="off" spellCheck={false}
          placeholder={bilibili ? 'https://space.bilibili.com/123456' : 'https://www.douyin.com/user/…'}
        />
        <label htmlFor="video-url">{t.videoUrl}</label>
        <Input
          type="url" id="video-url" name="video" required maxLength={2048}
          autoComplete="off" autoCapitalize="off" spellCheck={false}
          placeholder={bilibili ? 'https://www.bilibili.com/video/BV…' : 'https://www.douyin.com/video/123456'}
        />
        <p>{t.urlHint}</p>
      </fieldset>
      {invalid && <p className="ac-error" role="alert">{t.invalidUrl}</p>}
      <RequestError session={session} />
      <Button
        className="ac-button" data-testid="creator-apply" type="submit" disabled={!!session.busy || (!!receipt && !saved)}
      >
        {session.busy === 'apply' ? t.submitting : t.apply}<PaperPlaneTilt size={18} />
      </Button>
    </form>
  );
}

export function CreatorPanel({ session, activate }: { session: Session; activate: () => void }) {
  const t = portalCopy[usePrefs().language];
  const [receipt, setReceipt] = useState<string>();
  const [retry, setRetry] = useState(false);
  const { profile } = session;

  if (!profile) {
    if (receipt) return <ApplicationForm session={session} receipt={receipt} />;
    return (
      <Login
        session={session}
        start={() => {
          session.dismiss();
          setReceipt('AM-K1.' + base64Url(crypto.getRandomValues(new Uint8Array(32))));
        }}
      />
    );
  }

  const application = profile.application;
  const state = profile.roles.includes('creator') ? 'approved' : application?.state;
  if (!state || (retry && state === 'rejected')) return <ApplicationForm session={session} />;

  return (
    <div data-testid="creator-status" className="ac-progress">
      <h2>{t.progress}</h2>
      <strong role="status">{t[state]}</strong>
      {application?.note && <p><bdi>{application.note}</bdi></p>}
      {state === 'pending' && application && (
        <>
          <p>{t.proof}</p>
          <CopyCode code={application.id} label={t.proofCopy} />
        </>
      )}
      {state === 'approved' && (
        <>
          <p>{t.approvedHint}</p>
          <Button className="ac-button" onClick={activate}>{t.activate}<ArrowRight size={18} /></Button>
        </>
      )}
      {state === 'rejected' && (
        <>
          <p>{t.waitToRetry}</p>
          <Button className="ac-button" onClick={() => setRetry(true)}>{t.retry}</Button>
        </>
      )}
      <RequestError session={session} />
    </div>
  );
}

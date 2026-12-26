import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { ArrowClockwise, ArrowLeft, ArrowRight, FilmStrip, IconContext, IdentificationCard, Key, SignOut, VideoCamera } from '@phosphor-icons/react';
import { Button } from '@allay/ui/components/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@allay/ui/components/tabs';
import { ICON_DEFAULTS } from '@allay/ui/lib/icons';
import { useTranslation, I18nextProvider } from 'react-i18next';
import { Nav } from '../components/Nav';
import { Footer } from '../components/Footer';
import { initSiteI18n } from '../i18n';
import { ActivationArt, brandMessages, SupporterLandscape } from '@allay/ui/brand';
import { initPrefs, usePrefs } from '../prefs';
import { Activation } from './Activation';
import { IdentityCard } from './IdentityCard';
import { CreatorPanel } from './CreatorPanel';
import { ProfilePanel } from './ProfilePanel';
import { Wall } from './Wall';
import { useSession } from './community';
import { messages } from './messages';
import { portalCopy } from './portalCopy';
import '../site.css';
import './page.css';

const tabs = [
  ['activate', Key], ['profile', IdentificationCard], ['creator', VideoCamera], ['credits', FilmStrip],
] as const;
type Tab = (typeof tabs)[number][0];

function currentTab(): Tab {
  return tabs.find(([tab]) => window.location.hash === '#' + tab)?.[0] ?? 'activate';
}

function Portal({ reset }: { reset: () => void }) {
  const { language } = usePrefs();
  const { i18n } = useTranslation();
  const a = messages[language];
  const t = portalCopy[language];
  const [tab, setTab] = useState(currentTab);
  const [ready, setReady] = useState(false);
  const session = useSession();
  const { profile, busy } = session;
  const card = tab === 'profile' && !!profile?.roles.length;
  const title = tab === 'activate' && ready ? a.finish : t[tab];
  const intro = tab === 'activate' ? (ready ? a.finishHint : a.lead) : tab === 'creator' ? t.applyIntro : t.access;
  useEffect(() => {
    if (i18n.language !== language) void i18n.changeLanguage(language);
    document.title = title + ' · ' + brandMessages[language].wordmark;
  }, [language, i18n, title]);

  useEffect(() => {
    const change = () => setTab(currentTab());
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);

  function go(next: Tab) {
    session.dismiss();
    if (tab !== next) window.location.hash = next;
    setTab(next);
    window.scrollTo(0, 0);
  }

  return (
    <main className="ac-body">
      <Tabs value={tab} onValueChange={(value) => {
        const next = tabs.find(([name]) => name === value);
        if (next) go(next[0]);
      }}>
        <div className="ac-toolbar">
          <a className="ac-back" href="../"><ArrowLeft size={16} />{a.back}</a>
          <TabsList className="ac-tabs" aria-label={t.center}>
            {tabs.map(([name, Icon]) => (
              <TabsTrigger key={name} value={name} data-testid={'tab-' + name}>
                <Icon size={17} />{t[name]}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {tab === 'credits' && (
          <TabsContent value="credits" className="ac-wall">
            <header className="ac-wall-banner">
              <div className="ac-scene" aria-hidden="true"><SupporterLandscape scene="credits" /></div>
              <div className="ac-kicker">{t.center}</div>
              <h1>{title}</h1>
            </header>
            <Wall />
          </TabsContent>
        )}
        <div className="ac-workspace" hidden={tab === 'credits'}>
          <div className="ac-intro">
            {card && profile ? (
              <>
                <h1 className="ac-card-title">{t.card}</h1>
                <IdentityCard profile={profile} />
                <div className="ac-meter">
                  <span>{a.used}</span>
                  <b>{profile.used} / 5</b>
                </div>
              </>
            ) : (
              <>
                <div className="ac-kicker">{t.center}</div>
                <h1>{title}</h1>
                <p>{intro}</p>
                {tab === 'activate' && (
                  <ol className="ac-steps">
                    {[a.stepDevice, a.stepIssue, a.stepPaste].map((item, i) => (
                      <li key={i} aria-current={i === (ready ? 2 : 1) ? 'step' : undefined}>
                        <span>{i + 1}</span>{item}
                      </li>
                    ))}
                  </ol>
                )}
                <div className="ac-scene" aria-hidden="true">
                  <SupporterLandscape scene={tab} />
                  {tab === 'activate' && <div className="ac-art"><ActivationArt /></div>}
                </div>
              </>
            )}
          </div>
          <TabsContent value="activate" keepMounted>
            <Activation clear={reset} setReady={setReady} openProfile={(value) => {
              session.clear();
              go('profile');
              void session.load(value);
            }} />
          </TabsContent>
          <TabsContent value="profile" className="ac-panel">
            <ProfilePanel session={session} showCreator={() => go('creator')} />
          </TabsContent>
          <TabsContent value="creator" className="ac-panel">
            <CreatorPanel session={session} activate={() => go('activate')} />
          </TabsContent>
        </div>
        {!profile && (
          <div className="ac-note">
            <span>{a.notice}</span>
            {__SPONSOR_URL__ && tab !== 'creator' && (
              <a className="ac-back" href={__SPONSOR_URL__} target="_blank" rel="noopener noreferrer">
                {a.sponsor}<ArrowRight size={15} />
              </a>
            )}
          </div>
        )}
        {profile && (
          <div className="ac-session">
            {(tab === 'profile' || tab === 'creator') && (
              <Button variant="ghost" data-testid="profile-refresh" disabled={!!busy} onClick={() => void session.load()}>
                <ArrowClockwise size={16} />{busy === 'profile' ? t.loading : t.refresh}
              </Button>
            )}
            <Button variant="ghost" data-testid="profile-clear" onClick={reset}>
              <SignOut size={16} />{t.exit}
            </Button>
          </div>
        )}
      </Tabs>
    </main>
  );
}

function Activate() {
  const [visit, setVisit] = useState(0);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    // 浏览器可能将整页放回前进/后退缓存。离开前销毁所有输入框和回执，恢复时再挂载。
    const hide = () => flushSync(() => setHidden(true));
    const show = () => setHidden(false);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', show);
    return () => {
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', show);
    };
  }, []);
  return (
    <div className="ac-page">
      <Nav subpage />
      {!hidden && <Portal key={visit} reset={() => setVisit((n) => n + 1)} />}
      <Footer compact />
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

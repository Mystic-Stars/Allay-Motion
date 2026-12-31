import { Button } from '@allay/ui/components/button';
import { ICON } from '@allay/ui/lib/icons';
import { ArrowLeft, CubeFocus, FilmSlate, FolderOpen, ImageSquare, Sparkle, Play, SquaresFour } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { RecentProject } from '../../../shared/project';
import type { TemplateEntry } from '../../../shared/templates';
import { localize } from '@allay/template-sdk';
import { trigger } from '../../app/registry';
import { useProjectStore } from '../../stores/projectStore';
import { useResourceStore } from '../../stores/resourceStore';
import { useTemplateStore } from '../../stores/templateStore';
import { useUiStore } from '../../stores/uiStore';
import { useSupporterGreeting } from '../../stores/useSupporterGreeting';
import { DEFAULT_TEMPLATE_ID } from '../../templates/catalog';
import { CompositionForm } from '../animation/CompositionDialog';
import { focusTemplateSearch } from '../commands/commands';
import { shortcutLabel, useShortcutFor } from '../commands/shortcutState';
import { coverKey, covers, useCoverStore } from '../gallery/covers';
import { HoverPlayer } from '../gallery/HoverPlayer';
import { newProject, openRecent } from '../project/actions';
import { kindIcon } from '../project/kinds';
import { hasUnsavedWork } from '../project/unsaved';
import { trySilentExample } from '../templates/pick';
import { closeStartPage } from './open';
import { recentDate } from './recent-date';

// “新建”页（docs/06-ui-design.md 6.17）：用模板做、从零做动画两张同样大的卡片，下面是封面、打开工程和最近的工程。
// 盖在编辑器上面（顶栏照常可用），打开它不动当前工程：点了具体的卡片、有没保存的改动时才问。
// 工程一换（新建、打开、双击文件、恢复、装好一个模板）这一页就自己关掉，各处不用分别处理。

/** 没有原版素材和资源包时播这个：它缺贴图时自己画冰面，别的多半是一片占位格 */
const TEXTURELESS_TEMPLATE_ID = 'allay.builtin.ice-shatter';

function useExample() {
  // 素材状态还没到时先不挑，免得刚播起来又换掉
  const id = useResourceStore((s) => (!s.state || (s.state.detecting && !s.state.hasAssets) ? null : s.state.hasAssets ? DEFAULT_TEMPLATE_ID : TEXTURELESS_TEMPLATE_ID));
  return useTemplateStore((s) => (id === null ? undefined : (s.entries.findLast((e) => e.id === id && !e.baseMissing) ?? s.entries.find((e) => !e.baseMissing))));
}

/** 模板卡片的画面：默认模板的悬停预览，和模板库卡片里播的是同一份 */
function TemplateArt({ entry }: { entry?: TemplateEntry }) {
  const key = entry ? coverKey(entry.id, entry.version) : null;
  const hover = useCoverStore((s) => (s.hover?.key === key ? s.hover : null));
  const cover = useCoverStore((s) => (key ? s.covers[key]?.url : undefined));
  useEffect(() => {
    if (!entry) return;
    if (document.documentElement.dataset.reducedMotion === 'true') {
      covers.check([entry]);
      return;
    }
    covers.setHover(entry);
    return () => covers.setHover(null);
  }, [entry]);
  const source = hover?.sheet ?? hover?.partial;
  if (hover && source && hover.ready > 0) return <HoverPlayer source={source} frames={hover.frames} ready={hover.ready} cols={hover.cols} />;
  return cover ? <img src={cover} alt="" className="preview-checker-sm size-full object-cover" /> : <div className="preview-checker-sm size-full" />;
}

/** 动画卡片的画面：几条图层、关键帧和走动的播放头 */
function AnimationArt() {
  const rows = [
    { x: 40, w: 150, keys: [52, 120, 176], cls: 'fill-primary-soft' },
    { x: 84, w: 190, keys: [98, 190, 258], cls: 'fill-control-hi' },
    { x: 60, w: 110, keys: [74, 154], cls: 'fill-control-hi' },
    { x: 150, w: 130, keys: [166, 220, 264], cls: 'fill-primary-soft' },
  ];
  return (
    <svg viewBox="0 0 320 180" className="size-full bg-well" aria-hidden="true">
      {rows.map((r, i) => (
        <g key={i} transform={`translate(0 ${34 + i * 30})`}>
          <rect x={r.x} width={r.w} height={20} rx={5} className={r.cls} />
          {r.keys.map((k) => (
            <rect key={k} x={k - 4} y={6} width={8} height={8} rx={1.5} transform={`rotate(45 ${k} 10)`} className="fill-fg-muted" />
          ))}
        </g>
      ))}
      <g className="start-playhead">
        <rect x={39} y={20} width={2} height={136} className="fill-primary" />
        <circle cx={40} cy={20} r={5} className="fill-primary" />
      </g>
    </svg>
  );
}

function Card({ title, body, art, children, testId }: { title: string; body: string; art: ReactNode; children: ReactNode; testId: string }) {
  return (
    <section className="flex min-w-0 flex-col overflow-hidden rounded-xl bg-surface-1" aria-label={title} data-testid={testId}>
      <div className="aspect-video w-full overflow-hidden">{art}</div>
      <div className="flex flex-1 flex-col items-start gap-1 p-4">
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
        <p className="text-sm text-fg-muted">{body}</p>
        <div className="mt-auto pt-3">{children}</div>
      </div>
    </section>
  );
}

function Recents() {
  const { t, i18n } = useTranslation();
  const [recents, setRecents] = useState<RecentProject[] | null>(null);
  useEffect(() => void window.allay.project.recents().then(setRecents), []);
  if (!recents) return null;
  return (
    <section className="flex flex-col gap-2" aria-label={t('project.recents')}>
      <h2 className="text-sm font-semibold text-fg-muted">{t('project.recents')}</h2>
      {recents.length === 0 ? (
        <p className="text-sm text-fg-subtle" data-testid="start-no-recents">{t('project.noRecents')}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-1" data-testid="start-recents">
          {recents.map((r) => {
            const Icon = kindIcon(r.kind);
            return (
              <li key={r.id} className="min-w-0">
                <Button variant="ghost" className="h-auto w-full justify-start gap-2.5 px-2.5 py-1.5" title={r.folder} data-kind={r.kind} onClick={() => void openRecent(r.id)}>
                  <Icon size={ICON.md} className="shrink-0 text-fg-subtle" role="img" aria-label={r.kind ? t(`project.kinds.${r.kind}`) : undefined} aria-hidden={r.kind ? undefined : true} />
                  <span className="min-w-0 flex-1 truncate text-left">{r.name}</span>
                  <span className="shrink-0 num text-xs text-fg-subtle">{recentDate(r.at, i18n.language)}</span>
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** 用模板做：当前工程还是没动过的模板工程时直接回到它，否则新建一个（有没保存的改动时先问） */
async function startWithTemplate(): Promise<void> {
  const s = useProjectStore.getState();
  const untouched = s.template && !s.template.animation && !s.handle && !hasUnsavedWork(s);
  if (!untouched) {
    await newProject();
    if (useProjectStore.getState().template === s.template) return; // 用户取消了
  }
  focusTemplateSearch();
}

export function StartPage() {
  const { t, i18n } = useTranslation();
  const example = useExample();
  const offline = example?.id === TEXTURELESS_TEMPLATE_ID;
  const greeting = useSupporterGreeting();
  const launch = useUiStore((s) => s.startPage === 'launch');
  // 启动时初始模板装好之前先不让点：装它会换掉工程。之后打开的这一页随时能点（可能一个能用的模板都没有），离开它总是可以
  const ready = useProjectStore((s) => s.template !== null) || !launch;
  const [creating, setCreating] = useState(false);
  const first = useRef<HTMLButtonElement>(null);
  const newAnimation = useRef<HTMLButtonElement>(null);
  const openShortcut = useShortcutFor('openProject');

  useEffect(() => useProjectStore.subscribe((s, prev) => {
    if (prev.template && s.template !== prev.template) closeStartPage();
  }), []);

  useEffect(() => {
    if (ready) first.current?.focus({ preventScroll: true });
  }, [ready]);

  const cancelForm = () => {
    setCreating(false);
    requestAnimationFrame(() => newAnimation.current?.focus());
  };

  // Esc：先收起表单，再关掉这一页。对话框、菜单、下拉里的 Esc 归它们自己
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (useUiStore.getState().dialog || (e.target instanceof Element && e.target.closest('[role="dialog"], [role="menu"], [role="listbox"], [data-slot="popover-content"]'))) return;
      e.preventDefault();
      if (creating) cancelForm();
      else if (ready) closeStartPage();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [creating, ready]);

  return (
    <main className="absolute inset-0 z-10 overflow-y-auto bg-background" aria-label={t('start.title')} data-testid="start-page">
      <div className="mx-auto flex w-full max-w-[880px] flex-col gap-5 px-6 pt-6 pb-10">
        <header className="flex h-control items-center justify-between">
          <h1 className="min-w-0 truncate pr-4 text-lg font-semibold text-foreground" title={greeting || undefined} data-testid="start-heading">
            {greeting || t('start.title')}
          </h1>
          <Button variant="ghost" size="sm" onClick={closeStartPage} data-testid="start-close">
            {!launch && <ArrowLeft size={ICON.sm} />}
            {t(launch ? 'start.skip' : 'start.back')}
          </Button>
        </header>
        <div className="grid grid-cols-2 gap-4">
          <Card title={t('start.template.title')} body={t(offline ? 'presetFlow.exampleBody' : 'start.template.body')} art={<TemplateArt entry={example} />} testId="start-template-card">
            <div className="flex flex-wrap gap-2">
              <Button ref={first} disabled={!ready} onClick={() => void startWithTemplate()} data-testid="start-template">
                <SquaresFour size={ICON.sm} />
                {t('start.template.action')}
              </Button>
              {offline && (
                <Button variant="secondary" disabled={!ready} onClick={() => void trySilentExample(example.id, example.version, i18n.language)} data-testid="start-try-example">
                  <Play size={ICON.sm} />
                  {t('presetFlow.tryExample', { name: localize(example.manifest.name, i18n.language) })}
                </Button>
              )}
            </div>
          </Card>
          {creating ? (
            <section className="flex min-w-0 flex-col gap-3 rounded-xl bg-surface-1 p-4" aria-label={t('anim.commands.new')} data-testid="start-animation-form">
              <h2 className="text-base font-semibold text-foreground">{t('anim.commands.new')}</h2>
              <CompositionForm creating onCancel={cancelForm} />
            </section>
          ) : (
            <Card title={t('start.animation.title')} body={t('start.animation.body')} art={<AnimationArt />} testId="start-animation-card">
              <Button ref={newAnimation} disabled={!ready} onClick={() => setCreating(true)} data-testid="start-animation">
                <FilmSlate size={ICON.sm} />
                {t('start.animation.action')}
              </Button>
            </Card>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" disabled={!ready} onClick={() => trigger('coverCinematicDialog')} data-testid="start-cinematic">
            <Sparkle size={ICON.sm} />
            {t('cover.cinematic.title')}
          </Button>
          <Button variant="secondary" disabled={!ready} onClick={() => trigger('coverNewDialog')} data-testid="start-cover">
            <ImageSquare size={ICON.sm} />
            {t('start.cover')}
          </Button>
          <Button variant="secondary" disabled={!ready} onClick={() => trigger('itemIntro')} data-testid="start-item-intro">
            <CubeFocus size={ICON.sm} />
            {t('styleFlow.itemIntro.menu')}
          </Button>
          <Button variant="secondary" disabled={!ready} onClick={() => trigger('openProject')} data-testid="start-open">
            <FolderOpen size={ICON.sm} />
            {t('project.open')}
            {openShortcut && <span className="num text-xs text-fg-subtle">{shortcutLabel(openShortcut)}</span>}
          </Button>
        </div>
        <Recents />
      </div>
    </main>
  );
}

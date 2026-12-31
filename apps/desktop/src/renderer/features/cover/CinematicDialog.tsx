// “大片画风”（docs/cover-maker.md）：画风、角色、场景、标题同在一页，打开就有一张完整的图，选什么马上看到。
// 每样都有默认值，不调任何参数也能直接导出；“继续编辑”把同一份文档交给封面工作区。
import type { SkinValue } from '@allay/template-sdk';
import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { Input, Spinner } from '@allay/ui/components/misc';
import { SkinFace, SkinField } from '@allay/ui/editor';
import { ICON } from '@allay/ui/lib/icons';
import { cn } from '@allay/ui/lib/utils';
import { CaretLeft, CaretRight, PersonArmsSpread, Plus, X } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CINEMATIC_SCENES, CINEMATIC_STYLES, cinematicDoc, DEFAULT_CINEMATIC, MAX_CAST, POSE_SETS, SHOT_COUNT, withStyle, type CinematicSpec } from '../../../shared/animation/cover-cinematic';
import { DOC_PARAM } from '../../../shared/animation/schema';
import { COVER_PRESETS } from '../../../shared/cover';
import { trigger } from '../../app/registry';
import { TracedRenderError } from '../../engine-host/path-trace';
import { DEFAULT_OUTPUT } from '../../stores/projectStore';
import { currentStamp, useResourceStore } from '../../stores/resourceStore';
import { useUiStore } from '../../stores/uiStore';
import { draftRef, sourceFromDoc } from '../animation/source';
import { coverFileName } from './CoverExportDialog';
import { CinematicPainter } from './cinematic-preview';
import { coverVanilla } from './layout-preview';
import { saveCoverPlan, type CoverProgress, type RenderMode, type SavedCover } from './output-plan';
import { coverProblemText } from './render';

const FORMATS = { wide: COVER_PRESETS[1], tall: COVER_PRESETS[3] } as const;
type Format = keyof typeof FORMATS;
type Phase = { kind: 'idle' } | { kind: 'working'; progress: CoverProgress | null } | { kind: 'done'; file: SavedCover; plain: boolean } | { kind: 'failed'; message: string };
/** 加人时依次给的皮肤 */
const EXTRAS: readonly SkinValue[] = [
  { source: 'default', model: 'slim' },
  { source: 'preset', texture: 'minecraft:entity/player/slim/ari', model: 'slim' },
  { source: 'preset', texture: 'minecraft:entity/player/wide/zuri', model: 'wide' },
];

function paint(canvas: HTMLCanvasElement | null, image: ImageData) {
  if (!canvas) return;
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext('2d')?.putImageData(image, 0, 0);
}

function Thumb({ painter, spec, vanilla, label }: { painter: CinematicPainter | null; spec: CinematicSpec; vanilla: boolean; label: string }) {
  const { t, i18n } = useTranslation();
  const ref = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const { style, scene } = spec;
  useEffect(() => {
    if (!painter) return;
    // 缩略图固定用默认角色和不带标题的画面，换角色、打字时不用重画
    const size = { width: 640, height: 360 };
    const doc = cinematicDoc({ ...DEFAULT_CINEMATIC, style, scene, shot: 0 }, 'thumb', size, t, { vanilla });
    return painter.thumb({ doc, ...size, maxEdge: 320, locale: i18n.language }, (image) => {
      if (!image) return;
      paint(ref.current, image);
      setReady(true);
    });
  }, [painter, style, scene, vanilla, t, i18n.language]);
  return <span className="relative block aspect-video w-full overflow-hidden rounded-md bg-well">
    {!ready && <span aria-hidden className="allay-breathe absolute inset-0 bg-skeleton" />}
    <canvas ref={ref} className={cn('size-full object-cover', !ready && 'opacity-0')} aria-hidden="true" data-ready={ready} />
    <span className="sr-only">{label}</span>
  </span>;
}

function Choice({ selected, onClick, label, testId, children }: { selected: boolean; onClick(): void; label: string; testId: string; children: ReactNode }) {
  return <button type="button" aria-pressed={selected} data-testid={testId} onClick={onClick}
    className="group flex min-w-0 flex-col gap-1 rounded-md text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-1 focus-visible:outline-none">
    <span className={cn('block w-full rounded-md transition-shadow duration-(--dur-1)', selected ? 'ring-2 ring-primary' : 'group-hover:ring-2 group-hover:ring-fg-subtle')}>{children}</span>
    <span className={cn('w-full truncate text-xs font-medium', selected ? 'text-primary-text' : 'text-foreground')} aria-hidden="true">{label}</span>
  </button>;
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => <section className="flex flex-col gap-2" aria-label={title}>
  <h3 className="text-sm font-semibold text-foreground">{title}</h3>
  {children}
</section>;

export function CinematicDialog({ onClose }: { onClose(): void }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const vanilla = useResourceStore((s) => coverVanilla(s.state));
  const stamp = useResourceStore((s) => s.state?.stamp ?? '');
  const rate = useUiStore((s) => s.settings.editor.tracedCoverRate);
  const [spec, setSpec] = useState<CinematicSpec>(DEFAULT_CINEMATIC);
  const [format, setFormat] = useState<Format>('wide');
  const [active, setActive] = useState(0);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [painter, setPainter] = useState<CinematicPainter | null>(null);
  const [shown, setShown] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const running = useRef<AbortController | null>(null);
  const busy = phase.kind === 'working';
  const size = FORMATS[format];
  const styleName = t(`cover.cinematic.styles.${spec.style}`);
  const name = spec.title.trim() || styleName;

  // 素材换了就换一个 Worker：旧的贴图缓存不能再用
  useEffect(() => {
    if (vanilla === null) return;
    const next = new CinematicPainter();
    setPainter(next);
    return () => next.dispose();
  }, [vanilla, stamp]);
  useEffect(() => () => running.current?.abort(), []);

  const doc = useMemo(() => cinematicDoc(spec, name, size, t, { vanilla: !!vanilla }), [spec, name, size, t, vanilla]);
  useEffect(() => {
    if (!painter || vanilla === null) return;
    setShown('loading');
    let cancel: (() => void) | undefined;
    // 打字时等手停一下再画
    const timer = window.setTimeout(() => {
      cancel = painter.show({ doc, width: size.width, height: size.height, maxEdge: 1080, locale }, (image) => {
        if (image) paint(canvas.current, image);
        setShown(image ? 'ready' : 'failed');
      });
    }, 120);
    return () => { window.clearTimeout(timer); cancel?.(); };
  }, [painter, doc, size, locale, vanilla, attempt]);

  const change = (patch: Partial<CinematicSpec>) => {
    setSpec((s) => ({ ...s, ...patch }));
    setPhase({ kind: 'idle' });
  };
  const turn = (by: number) => change({ shot: (spec.shot + by + SHOT_COUNT) % SHOT_COUNT });
  const setSkin = (i: number, skin: SkinValue) => change({ skins: spec.skins.map((s, k) => (k === i ? skin : s)) });
  const edit = () => {
    onClose();
    trigger('coverCinematic', { ...spec, skins: [...spec.skins], width: size.width, height: size.height });
  };

  const exportCover = async () => {
    if (running.current || vanilla === null) return;
    const abort = new AbortController();
    running.current = abort;
    const at = currentStamp();
    const params = { [DOC_PARAM]: JSON.stringify(doc) };
    let file: SavedCover | undefined;
    const save = async (mode: RenderMode) => {
      const started = performance.now();
      let rendered = 0;
      setPhase({ kind: 'working', progress: null });
      await saveCoverPlan([{
        draft: { id: 'current', name: '', doc, output: { width: size.width, height: size.height, fps: DEFAULT_OUTPUT.fps }, time: 0 },
        width: size.width, height: size.height, part: 'all', format: 'png', background: '#000000', suggestedName: coverFileName(null, name.replace(/\s+/g, ' ')),
      }], { template: sourceFromDoc(draftRef(), doc), params, locale, quality: 92, mode, reframe: false }, false, abort.signal, (progress) => {
        // 存盘对话框开着的时间不算进渲染耗时
        rendered = performance.now() - started;
        setPhase({ kind: 'working', progress });
      }, (saved) => { file = saved; }, () => at === currentStamp());
      if (mode === 'high' && file) useUiStore.getState().setEditor({ tracedCoverRate: rendered / 1000 / ((size.width * size.height) / 1e6) });
    };
    try {
      let plain = false;
      try {
        await save('high');
      } catch (error) {
        // 显卡画不了高质量：直接用实时画质存，不让人去找设置
        if (!(error instanceof TracedRenderError) || abort.signal.aborted) throw error;
        plain = true;
        await save('realtime');
      }
      setPhase(file ? { kind: 'done', file, plain } : { kind: 'idle' });
    } catch (error) {
      setPhase(abort.signal.aborted ? { kind: 'idle' } : { kind: 'failed', message: coverProblemText(error) });
    } finally {
      running.current = null;
    }
  };

  const seconds = rate === null ? null : Math.max(1, Math.round((rate * size.width * size.height) / 1e6));
  const time = seconds === null ? null : seconds < 90 ? t('cover.cinematic.seconds', { count: seconds }) : t('cover.cinematic.minutes', { count: Math.round(seconds / 60) });
  const trace = phase.kind === 'working' ? phase.progress?.trace : null;
  const percent = Math.round((trace?.done ?? 0) * 100);

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="h-[680px] max-h-[calc(100vh-2rem)] w-[1060px] max-w-[calc(100vw-2rem)]" data-testid="cover-cinematic" showClose={!busy} closeLabel={t('cover.close')} onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); }}>
        <div className="flex flex-col gap-0.5">
          <DialogTitle>{t('cover.cinematic.title')}</DialogTitle>
          <DialogDescription>{t('cover.cinematic.hint')}</DialogDescription>
        </div>
        <div className="flex min-h-0 flex-1 gap-5">
          <div inert={busy} className="flex w-[336px] shrink-0 flex-col gap-5 overflow-y-auto px-1 pt-1 pb-2" data-testid="cinematic-options">
            <Section title={t('cover.cinematic.steps.style')}>
              <div className="grid grid-cols-3 gap-2">
                {CINEMATIC_STYLES.map((style) => <Choice key={style} selected={spec.style === style} testId={`cinematic-style-${style}`} label={t(`cover.cinematic.styles.${style}`)}
                  onClick={() => spec.style !== style && change(withStyle(spec, style))}>
                  <Thumb painter={painter} vanilla={!!vanilla} label={t(`cover.cinematic.styles.${style}`)} spec={{ ...DEFAULT_CINEMATIC, style, scene: CINEMATIC_SCENES[style][0] }} />
                </Choice>)}
              </div>
            </Section>
            <Section title={t('cover.cinematic.steps.cast')}>
              <div className="flex flex-wrap items-center gap-2">
                {spec.skins.map((skin, i) => <button key={i} type="button" aria-pressed={active === i} aria-label={t('cover.cinematic.person', { n: i + 1 })} data-testid={`cinematic-person-${i}`} onClick={() => setActive(i)}
                  className={cn('rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none', active === i ? 'ring-2 ring-primary' : 'hover:ring-2 hover:ring-fg-subtle')}>
                  <SkinFace value={skin} />
                </button>)}
                {spec.skins.length < MAX_CAST && <Button type="button" variant="secondary" size="icon-sm" aria-label={t('cover.cinematic.addPerson')} title={t('cover.cinematic.addPerson')} data-testid="cinematic-add"
                  onClick={() => { change({ skins: [...spec.skins, EXTRAS[spec.skins.length - 1]!] }); setActive(spec.skins.length); }}><Plus size={ICON.sm} /></Button>}
                <Button type="button" variant="ghost" size="sm" className="ml-auto gap-1" data-testid="cinematic-pose" onClick={() => change({ pose: (spec.pose + 1) % POSE_SETS })}>
                  <PersonArmsSpread size={ICON.sm} />{t('cover.cinematic.pose')}
                </Button>
              </div>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1"><SkinField value={spec.skins[active]!} label={t('cover.cinematic.person', { n: active + 1 })} testId="cinematic-skin" onChange={(skin) => setSkin(active, skin)} /></div>
                {spec.skins.length > 1 && <Button type="button" variant="ghost" size="icon-sm" aria-label={t('cover.cinematic.removePerson')} title={t('cover.cinematic.removePerson')} data-testid="cinematic-remove"
                  onClick={() => { change({ skins: spec.skins.filter((_, i) => i !== active) }); setActive(Math.max(0, active - 1)); }}><X size={ICON.sm} /></Button>}
              </div>
            </Section>
            <Section title={t(spec.style === 'studio' ? 'cover.cinematic.steps.backdrop' : 'cover.cinematic.steps.scene')}>
              <div className="grid grid-cols-3 gap-2">
                {CINEMATIC_SCENES[spec.style].map((scene) => <Choice key={scene} selected={spec.scene === scene} testId={`cinematic-scene-${scene}`} label={t(`cover.cinematic.scenes.${scene}`)} onClick={() => spec.scene !== scene && change({ scene })}>
                  <Thumb painter={painter} vanilla={!!vanilla} label={t(`cover.cinematic.scenes.${scene}`)} spec={{ ...DEFAULT_CINEMATIC, style: spec.style, scene }} />
                </Choice>)}
              </div>
            </Section>
            <Section title={t('cover.cinematic.steps.title')}>
              <Input value={spec.title} maxLength={40} placeholder={t('cover.cinematic.titleHint')} aria-label={t('cover.cinematic.steps.title')} data-testid="cinematic-title" onChange={(e) => change({ title: e.currentTarget.value })} />
            </Section>
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            {vanilla === false && <p className="text-xs text-fg-muted" data-testid="cinematic-offline">{t('cover.cinematic.offline')}{' '}
              <button type="button" className="text-primary-text hover:underline" onClick={() => { onClose(); trigger('resources'); }}>{t('cover.cinematic.connect')}</button></p>}
            <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-lg bg-well" aria-busy={shown === 'loading'} data-testid="cinematic-preview" data-state={shown}>
              <canvas ref={canvas} width={16} height={9} role="img" aria-label={t('cover.cinematic.preview', { style: styleName })} className="max-h-full max-w-full object-contain" />
              {shown === 'loading' && <span className="absolute top-3 right-3 rounded-full bg-surface-1/80 p-1.5"><Spinner /><span className="sr-only">{t('cover.library.loading')}</span></span>}
              {shown === 'failed' && <span className="absolute flex flex-col items-center gap-2 rounded-lg bg-surface-1 p-4 text-sm text-foreground" role="alert">{t('cover.library.failed')}
                <Button variant="secondary" size="sm" type="button" onClick={() => setAttempt((n) => n + 1)}>{t('cover.library.retry')}</Button></span>}
            </div>
            <div className="flex items-center justify-between gap-3" inert={busy}>
              <div className="flex items-center gap-1 text-xs text-fg-muted">
                <span className="mr-1">{t('cover.cinematic.shot')}</span>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={t('cover.cinematic.previous')} data-testid="cinematic-previous" onClick={() => turn(-1)}><CaretLeft size={ICON.sm} /></Button>
                <span className="num" data-testid="cinematic-shot">{spec.shot + 1} / {SHOT_COUNT}</span>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={t('cover.cinematic.next')} data-testid="cinematic-next" onClick={() => turn(1)}><CaretRight size={ICON.sm} /></Button>
              </div>
              <div className="inline-flex h-control items-stretch gap-0.5 rounded-lg bg-well p-0.5" role="group" aria-label={t('cover.cinematic.format')}>
                {(Object.keys(FORMATS) as Format[]).map((f) => <button key={f} type="button" aria-pressed={format === f} data-testid={`cinematic-format-${f}`} onClick={() => { setFormat(f); setPhase({ kind: 'idle' }); }}
                  className={cn('rounded-md px-2 text-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none', format === f ? 'bg-surface-1 text-foreground' : 'text-fg-muted hover:text-foreground')}>{t(`cover.cinematic.formats.${f}`)}</button>)}
              </div>
            </div>
          </div>
        </div>
        <DialogFooter className="items-center">
          <div className="mr-auto min-w-0 text-xs text-fg-muted" role="status">
            {phase.kind === 'idle' && <span data-testid="cinematic-estimate">{time ? t('cover.cinematic.highTime', { time }) : t('cover.cinematic.high')}</span>}
            {phase.kind === 'working' && <div className="grid w-80 gap-1.5" data-testid="cinematic-progress">
              <span className="flex justify-between gap-3"><span>{trace ? t(`cover.traceStages.${trace.stage}`) : t('cover.exporting')}</span>
                {trace && <span className="num">{percent}%{trace.left !== null && ` · ${t('cover.timeLeft', { seconds: Math.max(1, Math.round(trace.left)) })}`}</span>}</span>
              <span className="block h-1 overflow-hidden rounded-full bg-well"><span className="block h-full rounded-full bg-primary" style={{ width: `${percent}%` }} /></span>
            </div>}
            {phase.kind === 'done' && <div className="flex min-w-0 items-center gap-2" data-testid="cinematic-done">
              <span className="truncate" title={phase.file.fileName}>{t('cover.saved', { name: phase.file.fileName })}{phase.plain && ` ${t('cover.cinematic.plain')}`}</span>
              <Button variant="ghost" type="button" size="sm" onClick={() => void window.allay.cover.reveal(phase.file.id)}>{t('cover.reveal')}</Button>
            </div>}
            {phase.kind === 'failed' && <span className="text-danger" role="alert" data-testid="cinematic-error">{phase.message}</span>}
          </div>
          {busy ? <Button variant="ghost" type="button" data-testid="cinematic-cancel" onClick={() => running.current?.abort()}>{t('anim.menu.cancel')}</Button>
            : <Button variant="secondary" type="button" data-testid="cinematic-edit" disabled={vanilla === null} onClick={edit}>{t('cover.cinematic.edit')}</Button>}
          <Button type="button" data-testid="cinematic-export" disabled={busy || vanilla === null || shown === 'failed'} onClick={() => void exportCover()}>{t(busy ? 'cover.exporting' : 'cover.cinematic.export')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

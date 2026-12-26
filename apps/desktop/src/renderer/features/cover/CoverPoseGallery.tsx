import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { ToggleGroup, ToggleGroupItem } from '@allay/ui/components/misc';
import { Switch } from '@allay/ui/components/switch';
import { ICON } from '@allay/ui/lib/icons';
import { ArrowCounterClockwise, PersonSimpleRun } from '@phosphor-icons/react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_COVER_ID } from '../../../shared/animation/cover-layouts';
import { currentPose, GALLERY_POSES, poseSample, setCoverPose, type PoseChoice, type PosePlayer } from '../../../shared/animation/cover-pose-gallery';
import { staticPose } from '../../../shared/animation/cover-poses';
import type { AnimationDoc } from '../../../shared/animation/schema';
import { useProjectStore, withOrigin } from '../../stores/projectStore';
import { editDoc } from '../animation/source';
import { useAnimationUi } from '../animation/uiState';
import { LayoutImage } from './CoverTemplates';

interface Snapshot {
  layer: PosePlayer;
  params: AnimationDoc['params'];
  revision: number;
}

function editable(doc: AnimationDoc, layer: PosePlayer) {
  if (!doc.cover || layer.hidden || !staticPose(layer)) return false;
  for (let id = layer.parent; id;) {
    const parent = doc.layers.find((p) => p.id === id);
    if (!parent || parent.locked || parent.hidden) return false;
    id = parent.parent;
  }
  return true;
}

/** 试姿势和切角度不写工程。确认时重新检查版本，避免把另一处刚做的动画换掉。 */
export function applyGalleryPose(id: string, revision: number, pose: PoseChoice, mirror: boolean): boolean {
  const project = useProjectStore.getState();
  const animation = project.template?.animation;
  const actor = animation?.doc.layers.find((l) => l.id === id);
  if (revision !== project.revision || !animation || animation.issues.length || actor?.type !== 'player' || !editable(animation.doc, actor)) return false;
  const ok = withOrigin({ source: 'ui', labelKey: 'cover.poseGallery.apply' }, () => editDoc((draft) => {
    const target = draft.layers.find((l) => l.id === id);
    if (target?.type === 'player') setCoverPose(target, pose, mirror);
  }));
  if (ok) useAnimationUi.getState().select({ layer: id, key: null });
  return ok;
}

const angles = { front: 0, side: 26, back: 158 };
const views = ['front', 'side', 'back'] as const;

function PoseImage({ snapshot, pose, mirror, view }: { snapshot: Snapshot; pose: PoseChoice; mirror: boolean; view?: keyof typeof angles }) {
  const doc = useMemo(() => poseSample(snapshot.layer, snapshot.params, pose, mirror, angles[view ?? 'side']), [snapshot, pose, mirror, view]);
  // 样张中有用户的皮肤和装备，不能传通用的缓存键。
  return <LayoutImage id={DEFAULT_COVER_ID} width={view ? 512 : 224} height={view ? 576 : 252} large={!!view} doc={doc} />;
}

function PoseDialog({ snapshot, close }: { snapshot: Snapshot; close(): void }) {
  const { t } = useTranslation();
  const { layer, revision } = snapshot;
  const stale = useProjectStore((s) => s.revision !== revision);
  const [initial] = useState(() => currentPose(layer));
  const [pose, choose] = useState<PoseChoice>(initial.pose);
  const [mirror, setMirror] = useState(initial.mirror);
  const [view, setView] = useState<keyof typeof angles>('side');
  const [blocked, setBlocked] = useState(false);
  const mirrored = pose !== 'rest' && mirror;
  const changed = pose !== initial.pose || mirrored !== initial.mirror;
  const grid = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    grid.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
  }, []);
  const select = (next: PoseChoice) => {
    choose(next);
    if (next === 'rest') setMirror(false);
  };
  const apply = () => {
    if (applyGalleryPose(layer.id, revision, pose, mirrored)) close();
    else setBlocked(true);
  };
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="w-[900px]" closeLabel={t('anim.menu.cancel')} data-testid="cover-pose-gallery"
        onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); }}>
        <DialogTitle className="truncate">{t('cover.poseGallery.title')} · {layer.name}</DialogTitle>
        <div className="flex h-[min(60vh,510px)] min-h-0 gap-4">
          <div className="flex w-[304px] shrink-0 flex-col gap-2">
            <div className="min-h-0 flex-1">
              <PoseImage snapshot={snapshot} pose={pose} mirror={mirrored} view={view} />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span aria-live="polite" className="truncate font-medium">{t(pose === 'custom' ? 'cover.poseGallery.current' : `cover.poses.${pose}`)}</span>
              <ToggleGroup value={[view]} aria-label={t('cover.poseGallery.view')} onValueChange={([value]) => {
                const next = views.find((v) => v === value);
                if (next) setView(next);
              }}>
                {views.map((v) => <ToggleGroupItem key={v} value={v} data-testid={`cover-pose-view-${v}`}>{t(`cover.poseGallery.${v}`)}</ToggleGroupItem>)}
              </ToggleGroup>
            </div>
          </div>
          <div ref={grid} className="grid min-w-0 flex-1 grid-cols-4 content-start gap-3 overflow-y-auto p-1">
            {GALLERY_POSES.map((id, i) => (
              <button key={id} type="button" data-testid={`cover-pose-${id}`} aria-pressed={pose === id} onClick={() => select(id)}
                tabIndex={pose === id || (pose === 'custom' && !i) ? 0 : -1}
                className="flex min-w-0 scroll-my-1 flex-col gap-1 rounded-lg text-xs text-fg-muted hover:ring-2 hover:ring-fg-subtle focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-pressed:text-primary-text aria-pressed:ring-2 aria-pressed:ring-primary"
                onKeyDown={(e) => {
                  const next = { ArrowLeft: i - 1, ArrowRight: i + 1, ArrowUp: i - 4, ArrowDown: i + 4, Home: 0, End: GALLERY_POSES.length - 1 }[e.key];
                  if (next === undefined) return;
                  e.preventDefault();
                  const index = Math.max(0, Math.min(GALLERY_POSES.length - 1, next));
                  grid.current?.querySelectorAll('button')[index]?.focus();
                  select(GALLERY_POSES[index]!);
                }}>
                <span className="aspect-[8/9] w-full"><PoseImage snapshot={snapshot} pose={id} mirror={mirror} /></span>
                <span className="w-full truncate px-1 pb-1 font-medium">{t(`cover.poses.${id}`)}</span>
              </button>
            ))}
          </div>
        </div>
        <DialogFooter className="mt-0 items-center">
          <label className="mr-2 flex shrink-0 items-center gap-2">
            <Switch data-testid="cover-pose-mirror" checked={mirrored} disabled={pose === 'rest'} onCheckedChange={setMirror} />
            {t('cover.poseGallery.mirror')}
          </label>
          <div className="mr-auto text-xs text-fg-muted">
            {stale || blocked ? <p role="alert" className="text-warning">{t('cover.library.blocked')}</p> : <>
              <p>{t('cover.poseGallery.hint')}</p>
              {layer.action === 'idle' && pose !== 'custom' && <p>{t('cover.poseGallery.idle')}</p>}
            </>}
          </div>
          <Button variant="ghost" size="icon" disabled={!changed} aria-label={t('cover.poseGallery.current')} title={t('cover.poseGallery.current')}
            onClick={() => { choose(initial.pose); setMirror(initial.mirror); }}><ArrowCounterClockwise size={ICON.sm} /></Button>
          <Button variant="ghost" onClick={close}>{t('anim.menu.cancel')}</Button>
          <Button data-testid="cover-pose-apply" disabled={!changed || stale} onClick={apply}>{t('cover.poseGallery.apply')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CoverPoseGallery({ layer }: { layer: PosePlayer }) {
  const { t } = useTranslation();
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const animation = useProjectStore((s) => s.template?.animation);
  const revision = useProjectStore((s) => s.revision);
  const disabled = !animation || !!animation.issues.length || !editable(animation.doc, layer);
  const open = () => {
    if (disabled) return;
    setSnapshot({ layer, params: animation.doc.params, revision });
  };
  return (
    <>
      <Button size="sm" variant="secondary" disabled={disabled} aria-haspopup="dialog" className="w-full justify-start"
        data-testid={`cover-pose-gallery-${layer.id}`} onClick={open}>
        <PersonSimpleRun size={ICON.sm} />{t('cover.poseGallery.title')}
        <span className="num ml-auto text-xs text-fg-subtle">{GALLERY_POSES.length}</span>
      </Button>
      {disabled && <span className="text-xs text-fg-subtle">{t('cover.poseGallery.unavailable')}</span>}
      {snapshot && <PoseDialog snapshot={snapshot} close={() => setSnapshot(undefined)} />}
    </>
  );
}

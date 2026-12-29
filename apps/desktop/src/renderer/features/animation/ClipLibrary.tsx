// 时间轴的“动作片段”视图左边的片段库（docs/animation-editor.md 6.22、6.24）：点一下放到选中角色的播放头处，
// 拖到一条轨道上就从松手的时刻开始。放上去的是普通关键帧，和检查器里的“放到播放头”是同一条命令。
import { Button } from '@allay/ui/components/button';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@allay/ui/components/context-menu';
import { Input, ToggleGroup, ToggleGroupItem } from '@allay/ui/components/misc';
import { ICON } from '@allay/ui/lib/icons';
import { cn } from '@allay/ui/lib/utils';
import { DownloadSimple, MagnifyingGlass, PersonSimpleRun, X } from '@phosphor-icons/react';
import { useEffect, useMemo, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { builtinClipsFor, CLIP_GROUPS } from '../../../shared/animation/clip-library';
import { clipOf } from '../../../shared/animation/clips';
import { isHumanoid } from '../../../shared/animation/roles';
import type { AnimationDoc, Layer } from '../../../shared/animation/schema';
import type { MotionEntry } from '../../../shared/motions';
import { trigger } from '../../app/registry';
import { useModelBones } from '../models/modelBones';
import { importMotions, loadMotions, motionCategories, motionOf, useMotionLibrary } from './motionLibrary';
import { exportMotions, MotionDialog, reportImport, type MotionEdit } from './MotionDialog';
import { MotionPreview } from './MotionPreview';
import { motionNameKey } from './motionActions';
import { layerAtPoint } from './PickWhip';
import { trackPointer } from './pointer';
import { useAnimationUi } from './uiState';

export type ClipLayer = Extract<Layer, { type: 'player' | 'entity' | 'model' }>;
export const takesClips = (l: Layer): l is ClipLayer => l.type === 'player' || l.type === 'entity' || l.type === 'model';

/** 这个角色能用哪些自带动作 */
export const builtinClips = (layer: ClipLayer): readonly string[] => builtinClipsFor(layer);

/** 预览里画人还是四足动物：自带的动物动作和选中了四足动物时画动物 */
export const figureOf = (id: string, layer: ClipLayer | null) => ((CLIP_GROUPS.animal as readonly string[]).includes(id) || (layer?.type === 'entity' && !isHumanoid(layer.entity)) ? 'animal' : 'human');

interface Item {
  id: string;
  name: string;
  motion?: MotionEntry;
  saved?: true;
}

export function ClipLibrary({ doc, timeAt }: { doc: AnimationDoc; timeAt(clientX: number): number }) {
  const { t } = useTranslation();
  const selected = useAnimationUi((s) => s.layer);
  const [drag, setDrag] = useState<{ name: string; x: number; y: number; box: DOMRect | null } | null>(null);
  const picked = doc.layers.find((l) => l.id === selected);
  const target = picked && takesClips(picked) && !picked.locked ? picked : null;
  const bones = useModelBones(target?.type === 'model' ? target.model : '');
  const saved = doc.clips ?? [];
  const motions = useMotionLibrary((s) => s.list);
  const [query, setQuery] = useState('');
  const [asClip, setAsClip] = useState(false);
  const [shown, setShown] = useState<{ id: string; item: Element; box: DOMRect } | null>(null);
  const [edit, setEdit] = useState<MotionEdit | null>(null);
  useEffect(() => void loadMotions(), []);
  // 选中了角色时只列它能用的那几组
  const fits = target ? builtinClips(target) : null;
  const words = query.trim().toLowerCase();
  const match = (title: string) => (c: Item) => words === '' || `${c.name} ${title} ${c.id}`.toLowerCase().includes(words);
  const group = (key: string, title: string, items: Item[]) => ({ key, title, items: items.filter(match(title)) });
  const groups = [
    group('saved', t('anim.clips.groups.saved'), saved.map((c) => ({ id: c.id, name: c.name, saved: true }))),
    ...motionCategories(motions).map((c) => group(`motions:${c}`, c ? t('anim.motions.group', { name: c }) : t('anim.motions.title'), motions.filter((m) => m.category === c).map((m) => ({ id: m.id, name: m.name, motion: m })))),
    ...Object.entries(CLIP_GROUPS).map(([key, ids]) => group(key, t(key === 'face' || key === 'gesture' ? `clipsFlow.groups.${key}` : `anim.clips.groups.${key}`), ids.filter((id) => !fits || fits.includes(id)).map((id) => ({ id, name: t(motionNameKey(id)) })))),
  ].filter((g) => g.items.length > 0);
  const content = useMemo(() => (shown ? motions.find((m) => m.id === shown.id) ?? clipOf(doc, shown.id) : null), [shown, motions, doc]);
  const usable = (layer: ClipLayer, id: string) => saved.some((c) => c.id === id) || motionOf(id) !== null || builtinClips(layer).includes(id);
  const place = (layer: ClipLayer, clip: string, at?: number) => {
    const input = { layer: layer.id, clip, ...(at !== undefined && { at }) };
    if (asClip && layer.type !== 'model') {
      const name = saved.find((c) => c.id === clip)?.name ?? motions.find((c) => c.id === clip)?.name ?? t(motionNameKey(clip));
      trigger('animInsertMotionClip', { ...input, name });
    } else trigger('animPlaceClip', { ...input, ...(layer.id === target?.id && bones.length > 0 && { bones: bones.map((b) => b.name) }) });
  };
  const under = (ev: PointerEvent, clip: string) => {
    const hit = layerAtPoint(ev.clientX, ev.clientY);
    const layer = doc.layers.find((l) => l.id === hit?.id);
    return hit && layer && takesClips(layer) && !layer.locked && usable(layer, clip) ? { layer, box: hit.el.getBoundingClientRect() } : null;
  };
  const start = (e: ReactPointerEvent, clip: { id: string; name: string }) => {
    if (e.button !== 0) return;
    const { clientX: x0, clientY: y0 } = e;
    setShown(null);
    let moved = false;
    trackPointer(e, {
      move: (ev) => {
        if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
        moved = true;
        setDrag({ name: clip.name, x: ev.clientX, y: ev.clientY, box: under(ev, clip.id)?.box ?? null });
      },
      up: (ev) => {
        setDrag(null);
        if (!moved || ev.type !== 'pointerup') return;
        const hit = under(ev, clip.id);
        if (hit) place(hit.layer, clip.id, timeAt(ev.clientX));
      },
    }, { live: true });
  };
  return (
    <div className="flex w-44 shrink-0 flex-col border-r border-divider" data-testid="clip-library">
      {target?.type !== 'model' && <ToggleGroup className="mx-2.5 mt-1 shrink-0" aria-label={t('clipsFlow.placement')} value={[asClip ? 'instance' : 'keys']} onValueChange={(v: string[]) => v[0] && setAsClip(v[0] === 'instance')}>
        <ToggleGroupItem value="keys" data-testid="motion-place-keys">{t('anim.timeline.keys')}</ToggleGroupItem>
        <ToggleGroupItem value="instance" data-testid="motion-place-instance" title={t('clipsFlow.insertHint')}>{t('clipsFlow.clip')}</ToggleGroupItem>
      </ToggleGroup>}
      <p className="shrink-0 truncate px-3.5 pt-1.5 pb-1.5 text-xs text-fg-subtle" title={target ? t('anim.clips.libraryFor', { name: target.name }) : t('anim.clips.libraryHint')}>{t(target ? 'anim.clips.libraryShort' : 'anim.clips.libraryPick')}</p>
      <div className="flex shrink-0 items-center gap-1 px-2.5 pb-1">
        <div className="relative min-w-0 flex-1">
          <MagnifyingGlass size={ICON.xs} className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
          <Input value={query} onChange={(e) => setQuery(e.currentTarget.value)} placeholder={t('anim.motions.search')} aria-label={t('anim.motions.search')} className="h-6 pr-6 pl-6 text-xs" data-testid="clip-search" />
          {query && (
            <button type="button" aria-label={t('anim.motions.clearSearch')} className="absolute top-1/2 right-0.5 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded-sm text-fg-subtle hover:text-foreground" onClick={() => setQuery('')}>
              <X size={ICON.xs} />
            </button>
          )}
        </div>
        <Button variant="ghost" size="icon-sm" className="shrink-0 text-fg-subtle" aria-label={t('anim.motions.import')} title={t('anim.motions.import')} data-testid="motion-import" onClick={() => void importMotions().then(reportImport)}>
          <DownloadSimple size={ICON.sm} />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2" role="group" aria-label={t('anim.clips.title')} onPointerLeave={() => setShown(null)} onScroll={() => setShown((s) => (s?.item.matches(':hover') ? { ...s, box: s.item.getBoundingClientRect() } : null))}>
        {groups.length === 0 && <p className="px-2 py-2 text-xs text-fg-subtle">{t('anim.motions.noResults')}</p>}
        {groups.map((g) => (
          <section key={g.key} aria-label={g.title} data-testid={`clip-group-${g.key}`}>
            <h3 className="truncate px-2 pt-2 pb-1 text-xs text-fg-subtle" title={g.title}>{g.title}</h3>
            <ul>
              {g.items.map((c) => {
                const button = (
                  <button type="button" aria-disabled={!target || !usable(target, c.id)} title={t(asClip && target?.type !== 'model' ? 'clipsFlow.insertHint' : 'anim.clips.libraryItem')} data-testid={`clip-item-${c.id}`}
                    className={cn('flex h-7 w-full cursor-grab items-center gap-1.5 rounded-md px-2 text-left text-sm hover:bg-control', target && usable(target, c.id) ? 'text-foreground' : 'text-fg-muted')}
                    onPointerMove={(e) => !drag && shown?.id !== c.id && setShown({ id: c.id, item: e.currentTarget, box: e.currentTarget.getBoundingClientRect() })}
                    onFocus={(e) => e.currentTarget.matches(':focus-visible') && setShown({ id: c.id, item: e.currentTarget, box: e.currentTarget.getBoundingClientRect() })}
                    onBlur={() => setShown(null)}
                    onPointerDown={(e) => start(e, c)}
                    onClick={() => target && usable(target, c.id) && place(target, c.id)}>
                    <PersonSimpleRun size={ICON.sm} className="shrink-0 text-fg-subtle" />
                    <span className="truncate">{c.name}</span>
                  </button>
                );
                const { motion } = c;
                if (!motion && !c.saved) return <li key={c.id}>{button}</li>;
                return (
                  <li key={c.id}>
                    <ContextMenu onOpenChange={() => setShown(null)}>
                      <ContextMenuTrigger render={<div />}>{button}</ContextMenuTrigger>
                      <ContextMenuContent data-testid="motion-menu">
                        {motion ? (
                          <>
                            <ContextMenuItem onClick={() => setEdit({ kind: 'edit', motion })}>{t('anim.motions.edit')}</ContextMenuItem>
                            <ContextMenuItem onClick={() => void exportMotions([motion.id])}>{t('anim.motions.export')}</ContextMenuItem>
                            <ContextMenuItem onClick={() => void exportMotions(motions.map((m) => m.id))}>{t('anim.motions.exportAll')}</ContextMenuItem>
                            <ContextMenuSeparator />
                            <ContextMenuItem className="text-danger" onClick={() => setEdit({ kind: 'remove', motion })}>{t('anim.motions.remove')}</ContextMenuItem>
                          </>
                        ) : (
                          <ContextMenuItem onClick={() => setEdit({ kind: 'save', clip: c.id, name: c.name })}>{t('anim.motions.save')}…</ContextMenuItem>
                        )}
                      </ContextMenuContent>
                    </ContextMenu>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      {edit && <MotionDialog edit={edit} onClose={() => setEdit(null)} />}
      {shown && content && !drag && createPortal(
        <div className="pointer-events-none fixed z-[90] rounded-lg bg-surface-2 p-1 shadow-float" data-testid="motion-popover" style={{ left: shown.box.right + 10, top: Math.max(8, Math.min(window.innerHeight - 176, shown.box.top - 70)) }}>
          <MotionPreview clip={content} kind={figureOf(shown.id, target)} playing size={160} />
        </div>,
        document.body,
      )}
      {drag && createPortal(
        <div className="pointer-events-none fixed inset-0 z-[100]" data-testid="clip-drag" data-ok={drag.box !== null}>
          {drag.box && <span className="absolute rounded-md border-[1.5px] border-primary" style={{ left: drag.box.left, top: drag.box.top, width: drag.box.width, height: drag.box.height }} />}
          <span className="absolute rounded-md bg-surface-2 px-2 py-1 text-sm shadow-float" style={{ left: drag.x + 12, top: drag.y + 8 }}>{drag.name}</span>
        </div>,
        document.body,
      )}
    </div>
  );
}

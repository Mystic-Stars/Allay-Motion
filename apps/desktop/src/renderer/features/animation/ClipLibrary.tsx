// 时间轴的“动作片段”视图左边的片段库（docs/animation-editor.md 6.22、6.24）：点一下放到选中角色的播放头处，
// 拖到一条轨道上就从松手的时刻开始。放上去的是普通关键帧，和检查器里的“放到播放头”是同一条命令。
import { ICON } from '@allay/ui/lib/icons';
import { cn } from '@allay/ui/lib/utils';
import { PersonSimpleRun } from '@phosphor-icons/react';
import { useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { builtinClipsFor, CLIP_GROUPS } from '../../../shared/animation/clip-library';
import type { AnimationDoc, Layer } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { useModelBones } from '../models/modelBones';
import { layerAtPoint } from './PickWhip';
import { trackPointer } from './pointer';
import { useAnimationUi } from './uiState';

export type ClipLayer = Extract<Layer, { type: 'player' | 'entity' | 'model' }>;
export const takesClips = (l: Layer): l is ClipLayer => l.type === 'player' || l.type === 'entity' || l.type === 'model';

/** 这个角色能用哪些自带动作 */
export const builtinClips = (layer: ClipLayer): readonly string[] => builtinClipsFor(layer);

export function ClipLibrary({ doc, timeAt }: { doc: AnimationDoc; timeAt(clientX: number): number }) {
  const { t } = useTranslation();
  const selected = useAnimationUi((s) => s.layer);
  const [drag, setDrag] = useState<{ name: string; x: number; y: number; box: DOMRect | null } | null>(null);
  const picked = doc.layers.find((l) => l.id === selected);
  const target = picked && takesClips(picked) && !picked.locked ? picked : null;
  const bones = useModelBones(target?.type === 'model' ? target.model : '');
  const saved = doc.clips ?? [];
  // 选中了角色时只列它能用的那几组
  const fits = target ? builtinClips(target) : null;
  const groups = [
    { key: 'saved', items: saved.map((c) => ({ id: c.id, name: c.name })) },
    ...Object.entries(CLIP_GROUPS).map(([key, ids]) => ({ key, items: ids.filter((id) => !fits || fits.includes(id)).map((id) => ({ id: id as string, name: t(`anim.clips.names.${id}`) })) })),
  ].filter((g) => g.items.length > 0);
  const usable = (layer: ClipLayer, id: string) => saved.some((c) => c.id === id) || builtinClips(layer).includes(id);
  const place = (layer: ClipLayer, clip: string, at?: number) =>
    trigger('animPlaceClip', { layer: layer.id, clip, ...(at !== undefined && { at }), ...(layer.id === target?.id && bones.length > 0 && { bones: bones.map((b) => b.name) }) });
  const under = (ev: PointerEvent, clip: string) => {
    const hit = layerAtPoint(ev.clientX, ev.clientY);
    const layer = doc.layers.find((l) => l.id === hit?.id);
    return hit && layer && takesClips(layer) && !layer.locked && usable(layer, clip) ? { layer, box: hit.el.getBoundingClientRect() } : null;
  };
  const start = (e: ReactPointerEvent, clip: { id: string; name: string }) => {
    if (e.button !== 0) return;
    const { clientX: x0, clientY: y0 } = e;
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
      <p className="shrink-0 truncate px-3.5 pt-1.5 pb-1.5 text-xs text-fg-subtle" title={target ? t('anim.clips.libraryFor', { name: target.name }) : t('anim.clips.libraryHint')}>{t(target ? 'anim.clips.libraryShort' : 'anim.clips.libraryPick')}</p>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2" role="group" aria-label={t('anim.clips.title')}>
        {groups.map((g) => (
          <section key={g.key} aria-label={t(`anim.clips.groups.${g.key}`)} data-testid={`clip-group-${g.key}`}>
            <h3 className="px-2 pt-2 pb-1 text-xs text-fg-subtle">{t(`anim.clips.groups.${g.key}`)}</h3>
            <ul>
              {g.items.map((c) => (
                <li key={c.id}>
                  <button type="button" aria-disabled={!target || !usable(target, c.id)} title={t('anim.clips.libraryItem')} data-testid={`clip-item-${c.id}`}
                    className={cn('flex h-7 w-full cursor-grab items-center gap-1.5 rounded-md px-2 text-left text-sm hover:bg-control', target && usable(target, c.id) ? 'text-foreground' : 'text-fg-muted')}
                    onPointerDown={(e) => start(e, c)}
                    onClick={() => target && usable(target, c.id) && place(target, c.id)}>
                    <PersonSimpleRun size={ICON.sm} className="shrink-0 text-fg-subtle" />
                    <span className="truncate">{c.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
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

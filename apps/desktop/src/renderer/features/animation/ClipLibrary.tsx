// 时间轴的“动作片段”视图左边的片段库（docs/animation-editor.md 6.22、6.24）：点一下放到选中角色的播放头处，
// 拖到一条轨道上就从松手的时刻开始。放上去的是普通关键帧，和检查器里的“放到播放头”是同一条命令。
import { ICON } from '@allay/ui/lib/icons';
import { cn } from '@allay/ui/lib/utils';
import { PersonSimpleRun } from '@phosphor-icons/react';
import { useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { BUILTIN_CLIP_IDS } from '../../../shared/animation/clip-library';
import { isHumanoid, jointsOf } from '../../../shared/animation/roles';
import type { AnimationDoc, Layer } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { useModelBones } from '../models/modelBones';
import { layerAtPoint } from './PickWhip';
import { trackPointer } from './pointer';
import { useAnimationUi } from './uiState';

export type ClipLayer = Extract<Layer, { type: 'player' | 'entity' | 'model' }>;
export const takesClips = (l: Layer): l is ClipLayer => l.type === 'player' || l.type === 'entity' || l.type === 'model';

/** 这个角色能用哪些自带动作：动物只有头能用，没有头的一个都用不了 */
export function builtinClips(layer: ClipLayer): readonly string[] {
  return layer.type !== 'entity' || isHumanoid(layer.entity) ? BUILTIN_CLIP_IDS : jointsOf(layer).includes('head') ? ['look'] : [];
}

export function ClipLibrary({ doc, timeAt }: { doc: AnimationDoc; timeAt(clientX: number): number }) {
  const { t } = useTranslation();
  const selected = useAnimationUi((s) => s.layer);
  const [drag, setDrag] = useState<{ name: string; x: number; y: number; box: DOMRect | null } | null>(null);
  const picked = doc.layers.find((l) => l.id === selected);
  const target = picked && takesClips(picked) && !picked.locked ? picked : null;
  const bones = useModelBones(target?.type === 'model' ? target.model : '');
  const saved = doc.clips ?? [];
  const items = [...saved.map((c) => ({ id: c.id, name: c.name })), ...BUILTIN_CLIP_IDS.map((id) => ({ id: id as string, name: t(`anim.clips.names.${id}`) }))];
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
      <ul className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2" aria-label={t('anim.clips.title')}>
        {items.map((c) => (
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

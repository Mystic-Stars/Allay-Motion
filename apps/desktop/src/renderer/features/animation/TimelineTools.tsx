import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogTitle } from '@allay/ui/components/dialog';
import { ICON } from '@allay/ui/lib/icons';
import { BezierCurve, LineSegment, Record as RecordIcon, Steps, WaveSine } from '@phosphor-icons/react';
import { useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { TAG_COLORS, type TagColor } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { EaseMenu } from './EaseMenu';
import { EASE_PRESETS, EaseGlyph } from './easePresets';
import { useAnimationUi } from './uiState';

export const tagInk: Record<TagColor, string> = {
  blue: 'var(--tag-blue)', amber: 'var(--tag-amber)', green: 'var(--tag-green)', violet: 'var(--tag-violet)', rose: 'var(--tag-rose)',
};

export type TagTarget = { kind: 'marker'; id: string; color?: TagColor | undefined }
  | { kind: 'layer'; id: string; layers: string[]; color?: TagColor | undefined; mixed: boolean };

export function TagDialog({ target, close, origin }: { target: TagTarget | null; close(): void; origin: RefObject<HTMLElement | null> }) {
  const { t } = useTranslation();
  const mixed = target?.kind === 'layer' && target.mixed;
  return (
    <Dialog open={!!target} onOpenChange={(open) => !open && close()}>
      <DialogContent className="w-72" finalFocus={origin}>
        <DialogTitle>{t('anim.tag.title')}</DialogTitle>
        <div role="radiogroup" aria-label={t('anim.tag.title')} className="grid grid-cols-2 gap-1">
          {[...TAG_COLORS, null].map((color) => (
            <label key={color ?? 'none'} className="flex h-control items-center gap-2 rounded-md px-2 hover:bg-control has-checked:bg-control-hi focus-within:ring-1 focus-within:ring-ring" data-testid={`anim-tag-${color ?? 'none'}`}>
              <input type="radio" name="animation-tag" className="accent-primary" defaultChecked={!mixed && (target?.color ?? null) === color}
                onClick={() => {
                  if (target) trigger('animTagColor', { kind: target.kind, id: target.id, color, ...(target.kind === 'layer' && { layers: target.layers }) });
                  close();
                }} />
              <span className="size-3 rounded-sm border border-divider" style={{ backgroundColor: color ? tagInk[color] : undefined }} />
              {t(`anim.tag.${color ?? 'none'}`)}
            </label>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

const transitions = [
  ['linear', LineSegment], ['cubicInOut', BezierCurve], ['bounceOut', WaveSine], ['hold', Steps],
] as const;

/** 关键帧工具：关键帧视图里是左栏的一排小图标；曲线视图里（wide）横跨上面一条，缓动带名字和曲线。方向键只在可用按钮间移动焦点。 */
export function TimelineTools({ wide = false }: { wide?: boolean }) {
  const { t } = useTranslation();
  const recording = useAnimationUi((s) => s.recording);
  const keys = useAnimationUi((s) => s.keys);
  const [index, setIndex] = useState(0);
  const active = keys.length ? index : 0;
  const count = wide ? EASE_PRESETS.length : transitions.length;
  return (
    <div className="flex h-full items-center" role="toolbar" aria-label={t('anim.quick.title')}
      onKeyDown={(e) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'));
        const current = items.indexOf(e.target as HTMLButtonElement);
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : current + (e.key === 'ArrowLeft' ? -1 : 1);
        items[(next + items.length) % items.length]?.focus();
      }}>
      <Button size="icon-xs" variant="ghost" aria-pressed={recording} title={t('anim.quick.recordHint')} aria-label={t('anim.quick.record')}
        tabIndex={active === 0 ? 0 : -1} onFocus={() => setIndex(0)} className="w-6 aria-pressed:text-danger" data-testid="anim-record" onClick={() => trigger('animToggleRecord')}>
        <RecordIcon size={ICON.sm} weight={recording ? 'fill' : 'regular'} />
      </Button>
      {wide && <span className="mx-1 text-xs text-fg-subtle">{t(keys.length ? 'anim.ease.title' : 'anim.quick.selectKeys')}</span>}
      {wide && EASE_PRESETS.map(([ease, name], i) => (
        <Button key={ease} size="sm" variant="ghost" className="shrink-0 gap-1.5 px-1.5" disabled={!keys.length} tabIndex={active === i + 1 ? 0 : -1} onFocus={() => setIndex(i + 1)}
          data-testid={`anim-ease-${ease}`} onClick={() => trigger('animSetKeysEase', { keys, ease })}>
          <span className="contents @max-[900px]/timeline:hidden"><EaseGlyph ease={ease} /></span>
          {t(`anim.ease.names.${name}`)}
        </Button>
      ))}
      {!wide && transitions.map(([ease, Icon], i) => (
        <span key={ease} className="flex" title={keys.length ? t(`anim.quick.${ease}`) : t('anim.quick.selectKeys')}>
          <Button size="icon-xs" variant="ghost" className="w-6" disabled={!keys.length} tabIndex={active === i + 1 ? 0 : -1} onFocus={() => setIndex(i + 1)}
            aria-label={t(`anim.quick.${ease}`)} data-testid={`anim-ease-${ease}`} onClick={() => trigger('animSetKeysEase', { keys, ease })}>
            <Icon size={ICON.sm} />
          </Button>
        </span>
      ))}
      <EaseMenu label={t(wide ? 'anim.ease.rest' : 'anim.ease.more')} tabIndex={active === count + 1 ? 0 : -1} onFocus={() => setIndex(count + 1)} />
    </div>
  );
}

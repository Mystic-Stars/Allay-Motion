// 缓动面板（docs/animation-editor.md 6.25）：选中关键帧后点关键帧工具里的“缓动”或按 T。常用的几条带名字放上面，
// 其余按“形状 × 缓入 / 缓出 / 缓入缓出”排成表，每格是曲线的样子。点一下就用在选中的全部关键帧上；最后一项去曲线视图里细调。
import { Popover, PopoverContent, PopoverTrigger } from '@allay/ui/components/popover';
import { MiniCurve, type EasingValue } from '@allay/ui/editor';
import { ICON } from '@allay/ui/lib/icons';
import { cn } from '@allay/ui/lib/utils';
import { CaretDown, ChartLine, WaveSine } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { keyIndexAt, keysOf } from '../../../shared/animation/edit';
import { SMOOTH_ENDS } from '../../../shared/animation/smooth';
import type { AnimEasing } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { shortcutLabel, useShortcutFor } from '../commands/shortcutState';
import { useEditDoc } from './composition';
import { EASE_PRESETS, EaseGlyph } from './easePresets';
import { useStage } from './stageTools';
import { useAnimationUi } from './uiState';

const FAMILIES = ['quad', 'cubic', 'quart', 'quint', 'expo', 'circ', 'back'] as const;
const SHAPES = ['In', 'Out', 'InOut'] as const;

export function EaseMenu({ tabIndex, onFocus, label }: { tabIndex: number; onFocus(): void; label: string }) {
  const { t } = useTranslation();
  const open = useStage((s) => s.easeMenu);
  const keys = useAnimationUi((s) => s.keys);
  const doc = useEditDoc();
  const key = useShortcutFor('animEaseMenu');
  // 选中的都是同一种时标出来
  const eases = new Set(keys.map((k) => {
    const track = doc?.layers.find((l) => l.id === k.layer)?.props[k.prop];
    return JSON.stringify(keysOf(track)[keyIndexAt(track, k.t)]?.ease ?? 'linear');
  }));
  const current = eases.size === 1 ? [...eases][0] : null;
  const set = (ease: AnimEasing) => {
    trigger('animSetKeysEase', { keys, ease });
    useStage.setState({ easeMenu: false });
  };
  const cell = (ease: AnimEasing) => cn('flex items-center rounded-md hover:bg-control', current === JSON.stringify(ease) && 'bg-control-hi');
  return (
    <Popover open={open && keys.length > 0} onOpenChange={(v) => useStage.setState({ easeMenu: v })}>
      <span className="flex" title={keys.length > 0 ? `${t('anim.ease.title')}${key ? ` (${shortcutLabel(key)})` : ''}` : t('anim.quick.selectKeys')}>
        <PopoverTrigger disabled={keys.length === 0} tabIndex={tabIndex} onFocus={onFocus} aria-label={t('anim.ease.title')} data-testid="anim-ease-menu"
          className="flex h-6 items-center gap-0.5 rounded-md px-1 text-fg-muted hover:bg-control hover:text-foreground disabled:pointer-events-none disabled:opacity-40">
          <span className="text-xs">{label}</span>
          <CaretDown size={ICON.xs - 1} />
        </PopoverTrigger>
      </span>
      <PopoverContent side="top" align="start" className="w-72 p-2" data-testid="anim-ease-panel">
        <div className="grid grid-cols-2 gap-0.5" role="group" aria-label={t('anim.ease.common')}>
          {EASE_PRESETS.map(([ease, name]) => (
            <button key={name} type="button" className={cn(cell(ease), 'h-8 gap-2 px-2 text-sm')} aria-pressed={current === JSON.stringify(ease)} data-testid={`anim-ease-pick-${ease}`} onClick={() => set(ease)}>
              <EaseGlyph ease={ease} />
              {t(`anim.ease.names.${name}`)}
            </button>
          ))}
        </div>
        <table className="mt-2 w-full border-t border-divider text-xs text-fg-subtle">
          <thead><tr><td />{SHAPES.map((s) => <th key={s} scope="col" className="pt-1.5 font-normal">{t(`anim.ease.shapes.${s}`)}</th>)}</tr></thead>
          <tbody>
            {FAMILIES.map((f) => (
              <tr key={f}>
                <th scope="row" className="pr-2 text-left font-normal">{t(`anim.ease.families.${f}`)}</th>
                {SHAPES.map((s) => {
                  const ease = `${f}${s}` as AnimEasing;
                  const name = t(`editor.easing.names.${f}${s}`);
                  return (
                    <td key={s}>
                      <button type="button" className={cn(cell(ease), 'h-6 w-full justify-center')} aria-label={name} title={name} aria-pressed={current === JSON.stringify(ease)} data-testid={`anim-ease-pick-${f}${s}`} onClick={() => set(ease)}>
                        <MiniCurve value={ease as EasingValue} />
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-2 grid gap-0.5 border-t border-divider pt-1.5" role="group" aria-label={t('anim.commands.smoothTracks')}>
          {SMOOTH_ENDS.map((ends) => (
            <button key={ends} type="button" className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm hover:bg-control" data-testid={`anim-ease-smooth-${ends}`}
              onClick={() => {
                trigger('animSmoothTracks', { ends });
                useStage.setState({ easeMenu: false });
              }}>
              <WaveSine size={ICON.sm} />
              {t(`anim.ease.smoothTracks.${ends}`)}
            </button>
          ))}
        </div>
        <button type="button" className="mt-1.5 flex h-8 w-full items-center gap-2 rounded-md border-t border-divider px-2 text-sm hover:bg-control" data-testid="anim-ease-graph"
          onClick={() => {
            useStage.setState({ easeMenu: false });
            useAnimationUi.getState().setView('graph');
          }}>
          <ChartLine size={ICON.sm} />
          {t('anim.ease.openGraph')}
        </button>
      </PopoverContent>
    </Popover>
  );
}

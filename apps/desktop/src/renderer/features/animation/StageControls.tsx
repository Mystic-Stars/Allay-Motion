// 预览区四周的控件（docs/animation-editor.md 6.25）：左边竖排的工具，右上角的视角和显示开关，右边可以收起的数值栏，指针处的“添加”菜单。
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@allay/ui/components/dropdown-menu';
import { ScrollArea } from '@allay/ui/components/misc';
import { ICON, ICON_WEIGHT } from '@allay/ui/lib/icons';
import { cn } from '@allay/ui/lib/utils';
import { ScrubNumberField } from '@allay/ui/editor';
import { ArrowsClockwise, ArrowsOutCardinal, CaretDown, Cursor, Ghost, Plus, Resize, SelectionAll, Sliders, X, type Icon } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { MAX_GHOSTS } from '../../../shared/animation/onion';
import { resolveShared } from '../../../shared/animation/resolve';
import { sceneOf } from '../../../shared/animation/scene3d';
import type { AnimProp } from '../../../shared/animation/schema';
import type { ViewSide } from '../../../shared/animation/view-from';
import { trigger } from '../../app/registry';
import { useProjectStore } from '../../stores/projectStore';
import { shortcutLabel, useShortcutFor } from '../commands/shortcutState';
import { PropRow } from './AnimPropsPanel';
import { useEditDoc } from './composition';
import { shownProps } from './InspectorFields';
import { AddLayerItems } from './LayersPanel';
import { PreviewPerformance } from './PreviewPerformance';
import { pointer, sceneToView, useStage, type StageTool } from './stageTools';
import { useAnimationUi } from './uiState';

/** 左边工具条占的宽度：画面让出来 */
export const STAGE_TOOLS_RESERVE = 48;

const button = (on: boolean) =>
  cn('grid size-8 place-items-center rounded-lg text-fg-muted transition-colors duration-(--dur-1) hover:bg-control hover:text-foreground disabled:pointer-events-none disabled:opacity-40', on && 'bg-control-hi text-foreground');

/** key 写死的是只在没有别的命令占用时才生效的键（R 在有随机种子时是“换随机”） */
const TOOLS: { tool: StageTool; icon: Icon; command?: string; key?: string }[] = [
  { tool: 'select', icon: Cursor },
  { tool: 'move', icon: ArrowsOutCardinal, command: 'animMove' },
  { tool: 'rotate', icon: ArrowsClockwise, command: 'animRotate', key: 'R' },
  { tool: 'scale', icon: Resize, command: 'animScale' },
];

function Tool({ tool, icon: ToolIcon, command, key: fallback }: (typeof TOOLS)[number]) {
  const { t } = useTranslation();
  const on = useStage((s) => s.tool === tool);
  const shortcut = useShortcutFor(command ?? '') ?? fallback;
  const name = t(`anim.stage.tools.${tool}`);
  return (
    <button type="button" className={button(on)} aria-pressed={on} aria-label={name} title={`${name}${shortcut ? ` (${shortcutLabel(shortcut)})` : ''}\n${t(`anim.stage.toolHints.${tool}`)}`} data-testid={`stage-tool-${tool}`} onClick={() => useStage.setState({ tool })}>
      <ToolIcon size={ICON.md} weight={on ? ICON_WEIGHT.active : ICON_WEIGHT.normal} />
    </button>
  );
}

export function StageTools() {
  const { t } = useTranslation();
  const add = useShortcutFor('animAddMenu');
  return (
    <div role="toolbar" aria-orientation="vertical" aria-label={t('anim.stage.toolbar')} className="absolute top-11 left-2 z-20 flex flex-col gap-0.5 rounded-xl bg-surface-2 p-0.5 shadow-float" data-testid="stage-tools">
      {TOOLS.map((x) => <Tool key={x.tool} {...x} />)}
      <span className="mx-1.5 my-0.5 h-px bg-control-hi" aria-hidden="true" />
      <button type="button" className={button(false)} aria-label={t('anim.layers.add')} title={`${t('anim.layers.add')}${add ? ` (${shortcutLabel(add)})` : ''}`} data-testid="stage-add"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          useStage.setState({ addAt: { x: r.right + 6, y: r.top } });
        }}>
        <Plus size={ICON.md} />
      </button>
    </div>
  );
}

const SIDES: { side: ViewSide | null; command: string }[] = [
  { side: null, command: 'animViewCamera' },
  { side: 'front', command: 'animViewFront' },
  { side: 'right', command: 'animViewRight' },
  { side: 'top', command: 'animViewTop' },
];

function Side({ side, command, disabled }: { side: ViewSide | null; command: string; disabled: boolean }) {
  const { t } = useTranslation();
  const now = useStage((s) => s.view ? s.view.side ?? 'solo' : null);
  const shortcut = useShortcutFor(command);
  const name = side ?? 'camera';
  return (
    <button type="button" aria-pressed={now === side} disabled={disabled && side !== null} data-testid={`stage-view-${name}`}
      title={disabled && side !== null ? t('anim.stage.viewNeedsScene') : `${t(`anim.stage.viewHints.${name}`)}${shortcut ? ` (${shortcutLabel(shortcut)})` : ''}`}
      className={cn('h-6 rounded-md px-1.5 text-fg-muted hover:text-foreground disabled:opacity-40', now === side && 'bg-control-hi text-foreground')} onClick={() => trigger(command)}>
      {t(`anim.stage.views.${name}`)}
    </button>
  );
}

/** 洋葱皮的开关，旁边的小箭头里设前后各几个姿势 */
function OnionControl() {
  const { t } = useTranslation();
  const on = useStage((s) => s.onion);
  const range = useStage((s) => s.onionRange);
  const key = useShortcutFor('animToggleOnion');
  const count = (side: 'before' | 'after') => (
    <label className="grid grid-cols-[1fr_72px] items-center gap-3 px-2 py-1 text-sm text-fg-muted">
      {t(`anim.stage.onionRange.${side}`)}
      <ScrubNumberField value={range[side]} min={0} max={MAX_GHOSTS} step={1} decimals={0} label={t(`anim.stage.onionRange.${side}`)} testId={`stage-onion-${side}`} onChange={(v) => useStage.setState({ onionRange: { ...range, [side]: Math.round(v) }, onion: true })} />
    </label>
  );
  return (
    <span className="flex items-center">
      <button type="button" className={cn('grid size-6 place-items-center rounded-md text-fg-subtle hover:text-foreground', on && 'text-primary-text')} aria-pressed={on} aria-label={t('anim.stage.onion')} title={`${t('anim.stage.onionHint')}${key ? ` (${shortcutLabel(key)})` : ''}`} data-testid="stage-onion" onClick={() => trigger('animToggleOnion')}>
        <Ghost size={ICON.md} />
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger render={<button type="button" className="grid h-6 w-3.5 place-items-center rounded-md text-fg-subtle hover:text-foreground" aria-label={t('anim.stage.onionSettings')} title={t('anim.stage.onionSettings')} data-testid="stage-onion-settings" />}>
          <CaretDown size={ICON.xs} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52" data-testid="stage-onion-menu">
          {count('before')}
          {count('after')}
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
}

/** 标题行右边：从哪一面看、选框开关、数值栏开关 */
export function StageViewControls() {
  const { t } = useTranslation();
  // 能不能换角度跟着文档和选择变
  useProjectStore((s) => s.template);
  useAnimationUi((s) => s.layer);
  const overlays = useStage((s) => s.overlays);
  const numbers = useStage((s) => s.numbers);
  const key = useShortcutFor('animToggleNumbers');
  const none = sceneToView() === null;
  const toggle = (on: boolean) => cn('grid size-6 place-items-center rounded-md text-fg-subtle hover:text-foreground', on && 'text-primary-text');
  return (
    <span className="flex items-center gap-1" data-testid="stage-view">
      <span role="group" aria-label={t('anim.stage.view')} className="flex items-center rounded-lg bg-surface-2 p-0.5">
        {SIDES.map((s) => <Side key={s.command} {...s} disabled={none} />)}
      </span>
      <button type="button" className={toggle(overlays)} aria-pressed={overlays} aria-label={t('anim.stage.overlays')} title={t('anim.stage.overlaysHint')} data-testid="stage-overlays" onClick={() => trigger('animToggleOverlays')}>
        <SelectionAll size={ICON.md} />
      </button>
      <OnionControl />
      <PreviewPerformance />
      <button type="button" className={toggle(numbers)} aria-pressed={numbers} aria-label={t('anim.stage.numbers')} title={`${t('anim.stage.numbersHint')}${key ? ` (${shortcutLabel(key)})` : ''}`} data-testid="stage-numbers-toggle" onClick={() => trigger('animToggleNumbers')}>
        <Sliders size={ICON.md} />
      </button>
    </span>
  );
}

const NUMBER_PROPS: readonly AnimProp[] = ['x', 'y', 'z', 'rotX', 'rotY', 'rotZ', 'scale', 'scaleX', 'scaleY', 'scaleZ', 'opacity'];

/** 数值栏：选中图层的位置、旋转、缩放、不透明度。和属性里的“变换”是同一组控件 */
export function StageNumbers() {
  const { t } = useTranslation();
  const open = useStage((s) => s.numbers);
  const doc = useEditDoc();
  const id = useAnimationUi((s) => s.layer);
  if (!open || !doc) return null;
  const layer = doc.layers.find((l) => l.id === id);
  const resolvedLayer = layer && resolveShared(doc).layers.find((l) => l.id === layer.id);
  const shown = layer ? shownProps(layer, sceneOf(doc, layer.id) !== null) : [];
  return (
    <aside aria-label={t('anim.stage.numbers')} className="absolute top-11 right-2 z-20 flex max-h-[calc(100%-108px)] w-64 flex-col rounded-xl bg-surface-2 text-sm shadow-float" data-testid="stage-numbers">
      <div className="flex h-9 shrink-0 items-center gap-2 pr-1.5 pl-3">
        <span className="min-w-0 flex-1 truncate font-semibold">{layer?.name ?? t('anim.stage.numbers')}</span>
        <button type="button" className="grid size-6 place-items-center rounded-md text-fg-subtle hover:text-foreground" aria-label={t('anim.stage.closeNumbers')} title={t('anim.stage.closeNumbers')} onClick={() => useStage.setState({ numbers: false })}>
          <X size={ICON.sm} />
        </button>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <fieldset disabled={!!layer?.locked} className="flex flex-col gap-1 px-3 pb-3 disabled:opacity-60">
          {layer && resolvedLayer ? NUMBER_PROPS.filter((p) => shown.includes(p)).map((prop) => <PropRow key={prop} doc={doc} layer={layer} resolvedLayer={resolvedLayer} prop={prop} />) : <p className="py-1 text-fg-subtle">{t('anim.stage.nothing')}</p>}
        </fieldset>
      </ScrollArea>
    </aside>
  );
}

/** 指针处的“添加”菜单：和图层标题行的 + 是同一份条目 */
export function StageAddMenu() {
  const at = useStage((s) => s.addAt);
  return (
    <DropdownMenu open={at !== null} onOpenChange={(open) => !open && useStage.setState({ addAt: null })}>
      <DropdownMenuTrigger nativeButton={false} render={<span className="pointer-events-none fixed size-px" style={{ left: at?.x ?? 0, top: at?.y ?? 0 }} aria-hidden="true" tabIndex={-1} />} />
      <DropdownMenuContent side="right" align="start" className="grid w-88 grid-cols-2 items-start gap-x-1" data-testid="stage-add-menu">
        <AddLayerItems />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export const openAddMenu = () => useStage.setState({ addAt: { x: pointer.x, y: pointer.y } });

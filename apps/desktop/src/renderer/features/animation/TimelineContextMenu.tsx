// 动画时间轴的右键菜单（docs/animation-editor.md 6.7）：按点中的东西给不同的条目。
// 关键帧：复制、粘贴、删除、对齐到播放头、缓动；图层：复制、成组、隐藏 / 独显 / 锁定、删除；标记：跳过去、重命名、删除；
// 画面和图层面板的空白处：新建模型；
// 刻度和空白处：跳到这里、在这里加标记、工作区从这里开始 / 到这里结束、清除工作区、把关键帧粘贴到这里。
// 条目都经命令层执行（一个条目一步撤销），右侧显示生效的快捷键。
import { Button } from '@allay/ui/components/button';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuSub, ContextMenuSubTrigger, ContextMenuTrigger } from '@allay/ui/components/context-menu';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { DropdownMenuShortcut } from '@allay/ui/components/dropdown-menu';
import { Input } from '@allay/ui/components/misc';
import { useRef, useState, type FormEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { resolveDoc } from '../../../shared/animation/resolve';
import { sameKey, type KeyRef } from '../../../shared/animation/edit';
import { SMOOTH_ENDS } from '../../../shared/animation/smooth';
import { useTimeUnits } from './TimeField';
import { TagDialog, type TagTarget } from './TimelineTools';
import { ANIM_PROPS, type AnimEasing, type AnimProp } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { useTransportStore } from '../../stores/transportStore';
import { shortcutLabel, useShortcutFor } from '../commands/shortcutState';
import { useEditDoc, seekEditTime } from './composition';
import { useModelBones } from '../models/modelBones';
import { editInModelTool, useModelTool } from '../models/modelTool';
import { texturedContent } from './paintSession';
import { useAnimationUi } from './uiState';

/** 右键点中的东西 */
export type MenuTarget = { kind: 'key'; refs: KeyRef[] } | { kind: 'layer'; layer: string; /** 在画面上右键的位置，左上角 0、右下角 1 */ point?: [number, number] } | { kind: 'marker'; id: string; t: number; label: string } | { kind: 'time'; t: number } | { kind: 'stage' };

const EASES: { ease: AnimEasing | undefined; key: string }[] = [
  { ease: undefined, key: 'linear' },
  { ease: 'cubicInOut', key: 'smooth' },
  { ease: 'cubicOut', key: 'out' },
  { ease: 'cubicIn', key: 'in' },
  { ease: 'backOut', key: 'back' },
  { ease: 'hold', key: 'hold' },
];

function Shortcut({ command }: { command: string }) {
  const s = useShortcutFor(command);
  return s ? <DropdownMenuShortcut>{shortcutLabel(s)}</DropdownMenuShortcut> : null;
}

function Item({ onClick, children, command, danger, testId }: { onClick(): void; children: ReactNode; command?: string; danger?: boolean; testId?: string }) {
  return (
    <ContextMenuItem onClick={onClick} className={danger ? 'text-danger' : undefined} data-testid={testId}>
      {children}
      {command && <Shortcut command={command} />}
    </ContextMenuItem>
  );
}

/** 模型的骨骼：点一块就加骨骼图层（加过的选中它） */
function BoneMenu({ layer, model }: { layer: string; model: string }) {
  const { t } = useTranslation();
  const bones = useModelBones(model);
  if (bones.length === 0) return null;
  return (
    <><ContextMenuItem data-testid="anim-menu-pose" onClick={() => trigger('animPoseModel', { layer })}>{t('anim.commands.poseModel')}</ContextMenuItem>
    <ContextMenuSub>
      <ContextMenuSubTrigger data-testid="anim-menu-bones">{t('anim.commands.addBone')}</ContextMenuSubTrigger>
      <ContextMenuContent className="max-h-80 overflow-y-auto">
        {bones.map((b) => (
          <ContextMenuItem key={b.name} style={{ paddingLeft: 10 + b.depth * 12 }} data-testid="anim-menu-bone" onClick={() => trigger('animAddBone', { layer, bone: b.name })}>
            {b.name}
          </ContextMenuItem>
        ))}
      </ContextMenuContent>
    </ContextMenuSub></>
  );
}

/**
 * 包住时间轴的身体：右键时由 resolve 按点中的元素（和指针处的时刻）给出目标，菜单照目标列条目。
 * resolve 返回 null 时不弹菜单（让浏览器的默认行为也不出现）
 */
export function TimelineContextMenu({ resolve, children }: { resolve(e: ReactMouseEvent): MenuTarget | null; children: ReactNode }) {
  const { t } = useTranslation();
  const [target, setTarget] = useState<MenuTarget | null>(null);
  const { format } = useTimeUnits();
  const [tag, setTag] = useState<TagTarget | null>(null);
  const origin = useRef<HTMLElement>(null);
  const [rename, setRename] = useState<{ kind: 'layer' | 'marker'; id: string; label: string } | null>(null);
  const doc = useEditDoc();
  const modelTool = useModelTool((s) => s.state?.name);
  const inside = useAnimationUi((s) => s.inside);
  const seek = (time: number) => {
    useTransportStore.getState().setPlaying(false);
    seekEditTime(time);
  };
  const layer = target?.kind === 'layer' ? doc?.layers.find((l) => l.id === target.layer) : undefined;
  const shown = layer && doc ? resolveDoc(doc).layers.find((l) => l.id === layer.id) : undefined;
  const textured = shown !== undefined && texturedContent(shown) !== null;
  const onContext = (e: ReactMouseEvent) => {
    const el = e.target as Element;
    origin.current = el.closest<HTMLElement>('[data-testid="anim-layer"], button[data-layer-row], [data-testid="anim-marker"]')
      ?? el.closest('[data-testid="anim-track"]')?.querySelector<HTMLElement>('button[data-layer-row]') ?? null;
    const next = resolve(e);
    setTarget(next);
    if (!next) return;
    // 右键点到没选中的东西：先选中它（同文件管理器）
    const ui = useAnimationUi.getState();
    if (next.kind === 'key' && !next.refs.every((r) => ui.keys.some((k) => sameKey(k, r)))) ui.selectKeys(next.refs);
    if (next.kind === 'layer' && !ui.layers.includes(next.layer)) ui.selectLayers([next.layer]);
  };
  const submitRename = (e: FormEvent) => {
    e.preventDefault();
    if (rename?.kind === 'marker') trigger('animRenameMarker', { id: rename.id, label: rename.label });
    if (rename?.kind === 'layer' && rename.label.trim()) trigger('animRenameLayer', { layer: rename.id, name: rename.label });
    setRename(null);
  };
  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger render={<div className="contents" onContextMenu={onContext} />}>{children}</ContextMenuTrigger>
        {target && (
          <ContextMenuContent className="w-60" data-testid="anim-context-menu" data-kind={target.kind}>
            {layer?.type === 'group' && layer.composite && (
              <Item command="animEnterComposition" testId="anim-menu-enter" onClick={() => {
                useAnimationUi.getState().selectLayers([layer.id]);
                trigger('animEnterComposition');
              }}>{t('anim.commands.enterComposition')}</Item>
            )}
            {inside && <Item command="animExitComposition" testId="anim-menu-exit" onClick={() => trigger('animExitComposition')}>{t('anim.commands.exitComposition')}</Item>}
            {target.kind === 'key' && (
              <>
                <Item command="animCopySelection" onClick={() => trigger('animCopySelection')}>
                  {t('anim.commands.copySelection')}
                </Item>
                <Item command="animPasteSelection" onClick={() => trigger('animPasteSelection')}>
                  {t('anim.commands.pasteSelection')}
                </Item>
                <Item command="animAlignSelectionToPlayhead" onClick={() => trigger('animAlignSelectionToPlayhead')}>
                  {t('anim.commands.alignToPlayhead')}
                </Item>
                <ContextMenuSeparator />
                {EASES.map((e) => (
                  <Item key={e.key} {...(e.key === 'smooth' && { command: 'animSmoothKeys' })} testId={`anim-menu-ease-${e.key}`} onClick={() => e.key === 'smooth' ? trigger('animSmoothKeys') : trigger('animSetKeysEase', { keys: useAnimationUi.getState().keys, ...(e.ease !== undefined ? { ease: e.ease } : {}) })}>
                    {t(`anim.menu.eases.${e.key}`)}
                  </Item>
                ))}
                {SMOOTH_ENDS.map((ends) => (
                  <Item key={ends} testId={`anim-menu-smooth-${ends}`} onClick={() => trigger('animSmoothTracks', { ends })}>{t(`anim.ease.smoothTracks.${ends}`)}</Item>
                ))}
                <ContextMenuSeparator />
                <Item danger command="animDeleteSelection" onClick={() => trigger('animDeleteSelection')}>
                  {t('anim.commands.deleteSelection')}
                </Item>
              </>
            )}
            {target.kind === 'stage' && <Item testId="anim-menu-new-model" onClick={() => trigger('animNewModel')}>{t('anim.commands.newModel')}…</Item>}
            {target.kind === 'layer' && layer && (
              <>
                {!layer.locked && (layer.type === 'player' || textured || (layer.type === 'model' && layer.model !== '')) && (
                  <>
                    {layer.type === 'player' && <Item testId="anim-menu-edit-skin" onClick={() => trigger('animEditSkin', { layer: layer.id })}>{t('anim.commands.editSkin')}…</Item>}
                    {textured && <Item testId="anim-menu-edit-textures" onClick={() => trigger('animEditTextures', { layer: layer.id, ...(target.point ? { point: target.point } : {}) })}>{t(layer.type === 'structure' && target.point ? 'anim.commands.editBlockTextures' : layer.type === 'player' ? 'anim.commands.editHeldTextures' : 'anim.commands.editTextures')}…</Item>}
                    {layer.type === 'model' && <Item testId="anim-menu-edit-model" onClick={() => trigger('animEditModel', { layer: layer.id })}>{t('anim.commands.editModel')}…</Item>}
                    {layer.type === 'model' && modelTool && <Item testId="anim-menu-model-tool" onClick={() => void editInModelTool(layer.id, layer.model)}>{t('anim.modelTool.edit', { name: modelTool })}…</Item>}
                    {layer.type === 'model' && <BoneMenu layer={layer.id} model={layer.model} />}
                    <ContextMenuSeparator />
                  </>
                )}
                <Item testId="anim-menu-rename" onClick={() => setRename({ kind: 'layer', id: layer.id, label: layer.name })}>{t('anim.commands.renameLayer')}…</Item>
                <Item command="animCenterInFrame" testId="anim-menu-center" onClick={() => trigger('animCenterInFrame')}>{t('anim.layerEdit.center')}</Item>
                <Item testId="anim-menu-tag" onClick={() => {
                  const layers = useAnimationUi.getState().layers;
                  const mixed = !!doc?.layers.some((l) => layers.includes(l.id) && l.tagColor !== layer.tagColor);
                  setTag({ kind: 'layer', id: layer.id, color: layer.tagColor, layers, mixed });
                }}>{t('anim.tag.title')}…</Item>
                <Item command="animTrimIn" testId="anim-trim-in" onClick={() => trigger('animTrimIn')}>{t('anim.layerEdit.from')}</Item>
                <Item command="animTrimOut" testId="anim-trim-out" onClick={() => trigger('animTrimOut')}>{t('anim.layerEdit.to')}</Item>
                <Item command="animSplitSelection" testId="anim-split" onClick={() => trigger('animSplitSelection')}>{t('anim.layerEdit.split')}</Item>
                <ContextMenuSeparator />
                <Item testId="anim-menu-new-model" onClick={() => trigger('animNewModel')}>{t('anim.commands.newModel')}…</Item>
                <Item command="animDuplicateSelection" onClick={() => trigger('animDuplicateSelection')}>
                  {t('anim.commands.duplicateSelection')}
                </Item>
                <Item command="animPrecompose" testId="anim-menu-precompose" onClick={() => trigger('animPrecompose')}>
                  {t('anim.commands.precompose')}
                </Item>
                <Item command="animGroupSelection" onClick={() => trigger('animGroupSelection')}>
                  {t('anim.commands.groupSelection')}
                </Item>
                {layer.type === 'group' && (
                  <Item command="animUngroupSelection" onClick={() => trigger('animUngroupSelection')}>
                    {t('anim.commands.ungroupSelection')}
                  </Item>
                )}
                <ContextMenuSeparator />
                <Item testId="anim-menu-hide" onClick={() => trigger('animSetLayerFlags', { layer: layer.id, hidden: !layer.hidden })}>
                  {t(layer.hidden ? 'anim.layers.show' : 'anim.layers.hide')}
                </Item>
                <Item onClick={() => trigger('animSetLayerFlags', { layer: layer.id, solo: !layer.solo })}>{t(layer.solo ? 'anim.menu.unsolo' : 'anim.layers.solo')}</Item>
                <Item onClick={() => trigger('animSetLayerFlags', { layer: layer.id, locked: !layer.locked })}>{t(layer.locked ? 'anim.layers.unlock' : 'anim.layers.lock')}</Item>
                <ContextMenuSeparator />
                <Item danger command="animDeleteSelection" onClick={() => trigger('animDeleteSelection')}>
                  {t('anim.layers.remove')}
                </Item>
              </>
            )}
            {target.kind === 'marker' && (
              <>
                <Item onClick={() => seek(target.t)}>{t('anim.menu.seekMarker')}</Item>
                <Item testId="anim-menu-tag" onClick={() => setTag({ kind: 'marker', id: target.id, color: doc?.markers?.find((m) => m.id === target.id)?.tagColor })}>{t('anim.tag.title')}…</Item>
                <Item testId="anim-menu-rename-marker" onClick={() => setRename({ kind: 'marker', id: target.id, label: target.label })}>
                  {t('anim.commands.renameMarker')}…
                </Item>
                <ContextMenuSeparator />
                <Item danger testId="anim-menu-remove-marker" onClick={() => trigger('animRemoveMarker', { id: target.id })}>
                  {t('anim.commands.removeMarker')}
                </Item>
              </>
            )}
            {target.kind === 'time' && (
              <>
                <Item onClick={() => seek(target.t)}>{t('anim.menu.seekHere', { t: format(target.t) })}</Item>
                {!inside && <>
                <Item testId="anim-menu-add-marker" onClick={() => trigger('animAddMarker', { t: target.t })}>
                  {t('anim.menu.markerHere')}
                </Item>
                <ContextMenuSeparator />
                <Item testId="anim-menu-work-start" onClick={() => trigger('animSetWorkArea', { from: target.t })}>
                  {t('anim.menu.workStartHere')}
                </Item>
                <Item testId="anim-menu-work-end" onClick={() => trigger('animSetWorkArea', { to: target.t })}>
                  {t('anim.menu.workEndHere')}
                </Item>
                {doc?.workArea && <Item onClick={() => trigger('animClearWorkArea')}>{t('anim.commands.clearWorkArea')}</Item>}
                </>}
                {useAnimationUi.getState().clipboard && (
                  <>
                    <ContextMenuSeparator />
                    <Item
                      onClick={() => {
                        seek(target.t);
                        trigger('animPasteSelection');
                      }}
                    >
                      {t('anim.menu.pasteHere')}
                    </Item>
                  </>
                )}
              </>
            )}
          </ContextMenuContent>
        )}
      </ContextMenu>
      <TagDialog origin={origin} target={tag} close={() => setTag(null)} />
      <Dialog open={rename !== null} onOpenChange={(o) => !o && setRename(null)}>
        <DialogContent className="w-80" data-testid={`anim-rename-${rename?.kind ?? 'layer'}`}>
          <DialogTitle>{t(rename?.kind === 'marker' ? 'anim.commands.renameMarker' : 'anim.commands.renameLayer')}</DialogTitle>
          <form onSubmit={submitRename} className="flex flex-col gap-3">
            <Input autoFocus value={rename?.label ?? ''} maxLength={60} aria-label={t(rename?.kind === 'marker' ? 'anim.menu.markerName' : 'anim.props.name')} onChange={(e) => setRename((r) => (r ? { ...r, label: e.currentTarget.value } : r))} />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setRename(null)}>
                {t('anim.menu.cancel')}
              </Button>
              <Button type="submit">{t('anim.menu.ok')}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** 一个菱形元素上的 data-key-* 换成关键帧地址（图层那一行的菱形是这个时刻上这个图层所有属性的关键帧） */
export function keyRefsOf(el: HTMLElement, propsAt: (layer: string, t: number) => AnimProp[]): KeyRef[] {
  const layer = el.dataset.keyLayer!;
  const t = Number(el.dataset.keyT);
  const prop = el.dataset.keyProp as AnimProp | undefined;
  if (prop && (ANIM_PROPS as readonly string[]).includes(prop)) return [{ layer, prop, t }];
  return propsAt(layer, t).map((p) => ({ layer, prop: p, t }));
}

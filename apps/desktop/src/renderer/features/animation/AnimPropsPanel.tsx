// 属性编辑器（docs/animation-editor.md 6.3、3.4、3.5、6.24）：左边一竖排标签页，右边是选中那一页；只列当前对象有的类别。
// “全部”页是把当前对象的设置排成一长条，和分页之前一样。搜索按行名和组名过滤，跨页。
// - 没选图层：整段动画的设置（名字、类别、时长、剪辑点、相机）、参数表、“转为模板”。
// - 选了图层：内容（方块、物品、文字、字体、色块）和可动画属性；属性行左边的菱形是“在当前时刻加或删关键帧”，
//   有关键帧的属性改数值时自动在当前时刻落一个关键帧（After Effects 的做法）。
// - 选中了关键帧：时刻、数值、缓动；选中了好几个：对齐、复制、删除。选中了音效：音效、时刻、音量、速率、空间位置。
// 能暴露为参数的每一行右边有一个链接按钮：暴露为新参数、绑定到已有参数、解除绑定。绑定了的值显示参数的默认值，
// 改它就是改参数的默认值（转成模板后模板用户在属性面板里改）。
// 界面显示的都是解析过参数的值（resolve.ts），修改写回文档里的原样位置。控件和排版沿用属性面板，不另起样式。
import { FaceFields } from './FaceFields';
import { ItemModeFields, ThrowField } from './FlightFields';
import { CreatureFields, PoseFields, GearFields } from './RoleFields';
import { BENDS, FACE_PROPS, faceMin, type FaceProp, GRIPS, IK_PROPS, OVERLAY_PROPS, ROTATIONS, isGrip, isIk, isOverlay, isRoleProp, isRotation } from '../../../shared/animation/roles';
import { CameraFields } from './CameraFields';
import { TimeField } from './TimeField';
import { AudioClipFields } from './AudioClipFields';
import { Button } from '@allay/ui/components/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuItemIcon, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@allay/ui/components/dropdown-menu';
import { Input, ScrollArea } from '@allay/ui/components/misc';
import { Switch } from '@allay/ui/components/switch';
import {
  BlockPicker,
  BooleanField,
  ColorField,
  EasingField,
  EnumField,
  FontField,
  ItemPicker,
  ScrubNumberField,
  SeedField,
  SoundField,
  SpatialAudioRow,
  SkinField,
  StructureField,
  TextField,
  TextureField,
  type EasingValue,
  type FontValue,
} from '@allay/ui/editor';
import { ICON } from '@allay/ui/lib/icons';
import { cn } from '@allay/ui/lib/utils';
import { ArrowsOutCardinal, Export, FilmSlate, ListBullets, MagnifyingGlass, Palette, PersonSimpleRun, SpeakerHigh, StackSimple, SlidersHorizontal, TextAlignLeft, VideoCamera, X, type Icon, ArrowsClockwise, PaintBrush, Diamond, PlugsConnected, LinkSimple, LinkBreak, Lock, Plus, Trash, TreeStructure } from '@phosphor-icons/react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@allay/ui/components/select';
import { memo, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { closeLoop, keyIndexAt, keysOf, propValue } from '../../../shared/animation/edit';
import { compatibleTypes, paramUsage, readTarget, type BindTarget } from '../../../shared/animation/params';
import { resolveShared, type ResolvedDoc, type ResolvedLayer } from '../../../shared/animation/resolve';
import { splitSegment } from '../../../shared/animation/path';
import { canParent, parentOptions } from './parenting';
import { PickWhip } from './PickWhip';
import { ScriptMark } from './ScriptMark';
import { ScriptParams } from './ScriptParams';
import { EFFECT_PROPS, LOOK_PROPS, MAX_ANIMATION_DURATION, BLEND_MODES, isParamRef, isPartLayer, REPEAT_ORDERS, type AnimationDoc, type AnimEasing, type AnimParam, type AnimProp, type Layer } from '../../../shared/animation/schema';
import { commandEnabled, trigger, useRegistry } from '../../app/registry';
import { linkedFrame } from '../../../shared/animation/property-links';
import { useTransportStore } from '../../stores/transportStore';
import { useProjectStore } from '../../stores/projectStore';
import { useTemplateStore } from '../../stores/templateStore';
import { localized } from '../../templates/catalog';
import { EditorServicesProvider } from '../params/editorServices';
import { toggleKey } from './commands';
import { easeEval } from './easeEval';
import { useEditDoc, useEditTime, editTime, editDuration } from './composition';
import { AttachFields } from './AttachFields';
import { useAnimationUi } from './uiState';
import { TextureRow } from './TextureRow';
import { VideoField } from '../videos/VideoField';
import { PaintPanel } from './PaintPanel';
import { usePaintSession } from './paintSession';
import { RepeatSection } from './RepeatSection';
import { PathSection } from './PathSection';
import { BoneFields, ModelFields } from './ModelFields';
import { TemplateLayerFields } from './TemplateLayerFields';
import { TemplateBindingMenu } from './TemplateBindingMenu';
import { ClipFields } from './ClipFields';
import { PoseImport } from './pose/PoseImport';
import { OverlayFields } from './OverlayFields';
import { FacingFields } from './FacingFields';
import { canFace } from '../../../shared/animation/facing';
import { LoopFields } from './LoopFields';
import { showTab, useAnimArea, useAreas } from './areas';
import { MaximizeButton } from '../../app/Area';
import { usePanels } from '../../app/registry';
import { DOCUMENT_TABS, type LayerTab, type PropertyTab } from '../../../shared/anim-layout';
import { EffectFields } from './EffectFields';
import { LookFields } from './LookFields';
import { layerIcon } from './LayersPanel';
import { InspectorQuery, gripLabel, limbLabel, propLabel, Row, Group, patchLayer, shownProps } from './InspectorFields';
import { DialogueButton } from './speech/DialogueButton';
import { CompositionFields, PinnedField } from './CompositionFields';
import { FxFields } from './FxFields';
import { MaskSection } from './MaskSection';
import { canShatter, ShatterSection } from './ShatterSection';
import { CellFields, MotionRow, PickCellRow } from './CellFields';
import { LinkFields } from './LinkFields';
import { BlockStateRow, LightFields, StructureFields } from './SceneFields';
import { blockPatch, formatStateProps, isScene, sceneOf } from '../../../shared/animation/scene3d';

const PROP_META: Record<AnimProp, { step: number; unit?: string; min?: number; max?: number }> = {
  ...Object.fromEntries(ROTATIONS.map((prop) => [prop, { step: 1, unit: '°' }])) as Record<typeof ROTATIONS[number], { step: number; unit: string }>,
  ...Object.fromEntries(BENDS.map((prop) => [prop, { step: 1, unit: '°', min: 0, max: 150 }])) as Record<typeof BENDS[number], { step: number; unit: string; min: number; max: number }>,
  ...Object.fromEntries(GRIPS.map((prop) => [prop, prop.endsWith('Scale') ? { step: 0.01, min: 0, max: 20 } : prop.includes('Rot') ? { step: 1, unit: '°' } : { step: 0.1 }])) as Record<typeof GRIPS[number], { step: number }>,
  ...Object.fromEntries(IK_PROPS.map((prop) => [prop, prop.endsWith('Ik') ? { step: 0.01, min: 0, max: 1 } : prop.endsWith('Pole') ? { step: 1, unit: '°' } : { step: 1 }])) as Record<typeof IK_PROPS[number], { step: number }>,
  ...Object.fromEntries(FACE_PROPS.map((prop) => [prop, { step: 0.01, min: faceMin(prop), max: 1 }])) as unknown as Record<FaceProp, { step: number; min: number; max: number }>,
  hurt: { step: 0.01, min: 0, max: 1 },
  fall: { step: 0.01, min: 0, max: 1.2 },
  gaze: { step: 0.01, min: 0, max: 1 },
  gazeX: { step: 1 },
  gazeY: { step: 1 },
  gazeZ: { step: 1 },
  ik: { step: 0.01, min: 0, max: 1 },
  goalX: { step: 1 },
  goalY: { step: 1 },
  goalZ: { step: 1 },
  pole: { step: 1, unit: '°' },
  stride: { step: 0.01, min: 0, max: 1 },
  ...Object.fromEntries(OVERLAY_PROPS.map((prop) => [prop, { step: 0.01, min: 0, max: 1 }])) as Record<typeof OVERLAY_PROPS[number], { step: number; min: number; max: number }>,
  x: { step: 1 },
  y: { step: 1 },
  z: { step: 1 },
  rotX: { step: 1, unit: '°' },
  rotY: { step: 1, unit: '°' },
  rotZ: { step: 1, unit: '°' },
  scale: { step: 0.01, min: 0, max: 20 },
  scaleX: { step: 0.01, min: -20, max: 20 },
  scaleY: { step: 0.01, min: -20, max: 20 },
  scaleZ: { step: 0.01, min: -20, max: 20 },
  stretch: { step: 0.01, min: 0.1, max: 10 },
  opacity: { step: 0.01, min: 0, max: 1 },
  open: { step: 0.01, min: -0.2, max: 1.2 },
  crack: { step: 0.1, min: 0, max: 1 },
  slack: { step: 0.01, min: 0, max: 4 },
  amount: { step: 0.01, min: 0, max: 1 },
  progress: { step: 0.001, min: 0, max: 1 },
  facing: { step: 0.01, min: 0, max: 1 },
  draw: { step: 0.001, min: 0, max: 1 },
  blur: { step: 1, min: 0, max: 512 },
  glow: { step: 0.01, min: 0, max: 8 },
  brightness: { step: 0.01, min: -1, max: 1 },
  contrast: { step: 0.01, min: -1, max: 1 },
  hue: { step: 1, unit: '°', min: -180, max: 180 },
  saturation: { step: 0.01, min: -1, max: 1 },
  tint: { step: 0.01, min: 0, max: 1 },
  shadow: { step: 0.01, min: 0, max: 1 },
  emission: { step: 0.01, min: 0, max: 64 },
  intensity: { step: 0.01, min: 0, max: 64 },
  colorMix: { step: 0.01, min: 0, max: 1 },
  sky: { step: 0.01, min: 0, max: 1 },
  skyMix: { step: 0.01, min: 0, max: 1 },
  halo: { step: 0.01, min: 0, max: 8 },
  haloMix: { step: 0.01, min: 0, max: 1 },
  clouds: { step: 0.01, min: 0, max: 1 },
  cloudShift: { step: 0.01 },
  fog: { step: 0.01, min: 0, max: 1 },
  focus: { step: 5 },
  aperture: { step: 0.5, min: 0, max: 96 },
  bloom: { step: 0.01, min: 0, max: 8 },
  motes: { step: 0.1, min: 0, max: 64 },
  ao: { step: 0.01, min: 0, max: 4 },
  edge: { step: 0.01, min: 0, max: 8 },
  shine: { step: 0.01, min: 0, max: 4 },
  reflect: { step: 0.01, min: 0, max: 2 },
  lines: { step: 0.01, min: 0, max: 1 },
  bevel: { step: 0.01, min: 0, max: 8 },
  shafts: { step: 0.01, min: 0, max: 8 },
  exposure: { step: 0.05, min: -8, max: 8 },
  warmth: { step: 0.01, min: -1, max: 1 },
  vignette: { step: 0.01, min: 0, max: 1 },
};

function useDocs(): { doc: AnimationDoc; resolved: ResolvedDoc } | null {
  const doc = useEditDoc();
  const resolved = useMemo(() => doc && resolveShared(doc), [doc]);
  return doc && resolved ? { doc, resolved } : null;
}

/** 写一个能绑定的值：绑定着的改参数的默认值，没绑定的直接写进文档 */
function setBindable(doc: AnimationDoc, target: BindTarget, value: unknown, write: () => void): void {
  const raw = readTarget(doc, target);
  if (isParamRef(raw)) trigger('animUpdateParam', { key: raw.$param, patch: { default: value } });
  else write();
}

/** 行右边的链接按钮：暴露为参数、绑定到已有参数、解除绑定 */
function BindButton({ doc, target, label, canExpose = true }: { doc: AnimationDoc; target: BindTarget; label: string; canExpose?: boolean }) {
  const { t, i18n } = useTranslation();
  const raw = readTarget(doc, target);
  const bound = isParamRef(raw) ? doc.params.find((p) => p.key === raw.$param) : undefined;
  const types = compatibleTypes(target);
  const candidates = doc.params.filter((p) => types.includes(p.type) && p.key !== bound?.key);
  const testId = `anim-bind-${target.kind === 'template' ? `template-${target.key}` : target.kind === 'field' ? target.field : target.kind === 'prop' || target.kind === 'key' ? target.prop : target.kind}`;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            className={cn('shrink-0', bound ? 'text-primary-text' : 'text-fg-subtle')}
            aria-label={bound ? t('anim.params.boundTo', { name: localized(bound.label, i18n.language) }) : t('anim.params.expose')}
            title={bound ? t('anim.params.boundTo', { name: localized(bound.label, i18n.language) }) : t('anim.params.expose')}
            data-testid={testId}
            data-bound={bound ? bound.key : ''}
          />
        }
      >
        <LinkSimple size={ICON.xs} weight={bound ? 'bold' : 'regular'} />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56">
        {/* 分组标题必须放在分组里（Base UI 的要求，见 trial-crashes.test.ts） */}
        <DropdownMenuGroup>
          {bound && <DropdownMenuLabel>{t('anim.params.boundTo', { name: localized(bound.label, i18n.language) })}</DropdownMenuLabel>}
          <DropdownMenuItem disabled={!canExpose} data-testid={`${testId}-expose`} onClick={() => trigger('animExposeParam', { target, label })}>
            <DropdownMenuItemIcon icon={Plus} />
            {t('anim.params.exposeNew')}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        {target.kind === 'template' && <TemplateBindingMenu doc={doc} target={target} />}
        {candidates.length > 0 && <DropdownMenuSeparator />}
        {candidates.map((p) => (
          <DropdownMenuItem key={p.key} onClick={() => trigger('animBindParam', { target, key: p.key })}>
            <DropdownMenuItemIcon icon={LinkSimple} />
            {t('anim.params.bindTo', { name: localized(p.label, i18n.language) })}
          </DropdownMenuItem>
        ))}
        {bound && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem data-testid={`${testId}-unbind`} onClick={() => trigger('animUnbindParam', { target })}>
              <DropdownMenuItemIcon icon={LinkBreak} />
              {t('anim.params.unbind')}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const fullFont = (f: Partial<FontValue> | undefined): FontValue => ({ family: 'minecraft:default', bold: false, italic: false, underline: false, strikethrough: false, shadow: false, outline: null, ...f });

const NO_PARENT = '__none__';

/**
 * 父级下拉框里的选项。触发按钮得过焦点后，这张列表就一直挂着（键盘不打开也能选），所以合着时不跟着文档更新：
 * 图层多时每改一个数值都重列一遍会拖慢编辑。打开时按当时的文档重列，开着时照常跟着更新
 */
const ParentOptions = memo(
  function ParentOptions({ doc, layer, inside }: { doc: AnimationDoc; layer: string; inside: string | null; open: boolean }) {
    const { t } = useTranslation();
    return (
      <>
        {!inside && <SelectItem value={NO_PARENT}>{t('anim.props.noParent')}</SelectItem>}
        {parentOptions(doc, layer, inside).map((l) => (
          <SelectItem key={l.id} value={l.id}>
            {l.name}
          </SelectItem>
        ))}
      </>
    );
  },
  (a, b) => !b.open && a.layer === b.layer && a.inside === b.inside,
);

/** 父级：没有，或任何不是自己、不是自己子孙的图层 */
function ParentSelect({ doc, layer }: { doc: AnimationDoc; layer: Layer }) {
  const { t } = useTranslation();
  const inside = useAnimationUi((s) => s.inside);
  const [open, setOpen] = useState(false);
  return (
    <div className="flex items-center gap-1">
      <PickWhip label={t('anim.layers.pickParent')} testId="anim-parent-whip" canPick={(id) => canParent(doc, layer.id, id, inside)} onPick={(id) => trigger('animSetParent', { layer: layer.id, parent: id })} />
      <Select value={layer.parent ?? NO_PARENT} open={open} onOpenChange={setOpen} onValueChange={(v) => trigger('animSetParent', { layer: layer.id, parent: v === NO_PARENT ? null : String(v) })}>
        <SelectTrigger className="w-full" aria-label={t('anim.props.parent')} data-testid="anim-layer-parent">
          <SelectValue>{(v: unknown) => (v === NO_PARENT || v === undefined ? t('anim.props.noParent') : (doc.layers.find((l) => l.id === v)?.name ?? String(v)))}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <ParentOptions doc={doc} layer={layer.id} inside={inside} open={open} />
        </SelectContent>
      </Select>
    </div>
  );
}

/** 参数默认值的编辑控件（按参数类型） */
function ParamDefault({ p }: { p: AnimParam }) {
  const { t } = useTranslation();
  const set = (v: unknown) => trigger('animUpdateParam', { key: p.key, patch: { default: v } });
  const label = t('anim.params.default');
  switch (p.type) {
    case 'number':
      return <ScrubNumberField value={p.default} min={p.min} max={p.max} step={p.step ?? 1} label={label} testId={`anim-param-default-${p.key}`} onChange={set} />;
    case 'duration':
      return <TimeField value={p.default} min={p.min} max={p.max} step={0.01} minDecimals={2} label={label} testId={`anim-param-default-${p.key}`} onChange={set} />;
    case 'block':
      return <BlockPicker value={p.default} onChange={set} label={label} testId={`anim-param-default-${p.key}`} />;
    case 'item':
      return <ItemPicker value={p.default} onChange={set} label={label} testId={`anim-param-default-${p.key}`} />;
    case 'text':
      return <TextField value={p.default} maxLength={500} label={label} testId={`anim-param-default-${p.key}`} onChange={(v) => v && set(v)} />;
    case 'color':
      return <ColorField value={p.default} onChange={set} label={label} testId={`anim-param-default-${p.key}`} />;
    case 'font':
      return <FontField value={fullFont(p.default as Partial<FontValue>)} onChange={(v) => set(v)} label={label} testId={`anim-param-default-${p.key}`} />;
    case 'skin':
      return <SkinField value={p.default} onChange={set} label={label} testId={`anim-param-default-${p.key}`} />;
    case 'video':
      return <VideoField value={p.default} onChange={set} label={label} testId={`anim-param-default-${p.key}`} />;
    case 'sound':
      return <SoundField value={p.default} onChange={(v) => v && set(v)} label={label} testId={`anim-param-default-${p.key}`} />;
    case 'structure':
      return <StructureField value={p.default} onChange={set} label={label} testId={`anim-param-default-${p.key}`} />;
    case 'texture':
      // 参数的默认值只能是资源栈里的贴图（本机图片是用户在模板的属性面板里选的）
      return <TextureField value={p.default} onChange={set} label={label} testId={`anim-param-default-${p.key}`} />;
  }
}

function ParamsSection({ doc }: { doc: AnimationDoc }) {
  const { t, i18n } = useTranslation();
  return (
    <Group id="params" title={t('anim.params.title')} extra={doc.params.length > 0 ? String(doc.params.length) : undefined}>
      {doc.params.length === 0 ? (
        <p className="pb-1 text-xs leading-snug text-fg-subtle" data-testid="anim-params-empty">
          {t('anim.params.empty')}
        </p>
      ) : (
        <ul className="flex flex-col gap-2" data-testid="anim-params">
          {doc.params.map((p) => {
            const ParamBound = p.type === 'duration' ? TimeField : ScrubNumberField;
            return (
              <li key={p.key} className="flex flex-col gap-1 border-t border-divider pt-2 first:border-t-0 first:pt-0" data-testid="anim-param" data-key={p.key}>
                <div className="flex items-center gap-2">
                  <span className="rounded-[4px] bg-control px-1.5 text-[11px] leading-[18px] text-fg-muted">{t(p.type === 'video' ? 'videoFlow.video' : `anim.params.types.${p.type}`)}</span>
                  <span className="num min-w-0 flex-1 truncate text-xs text-fg-subtle">{p.key}</span>
                  <span className="text-xs text-fg-subtle">{t('anim.params.usage', { count: paramUsage(doc, p.key) })}</span>
                  <Button variant="ghost" size="icon-xs" aria-label={t('anim.params.remove')} title={t('anim.params.remove')} data-testid={`anim-param-remove-${p.key}`} onClick={() => trigger('animRemoveParam', { key: p.key })}>
                    <Trash size={ICON.xs} />
                  </Button>
                </div>
                <Row label={t('anim.params.label')}>
                  <TextField value={localized(p.label, i18n.language)} maxLength={60} label={t('anim.params.label')} testId={`anim-param-label-${p.key}`} onChange={(v) => v.trim() && trigger('animUpdateParam', { key: p.key, patch: { label: v.trim() } })} />
                </Row>
                <Row label={t('anim.params.default')}>
                  <ParamDefault p={p} />
                </Row>
                {(p.type === 'number' || p.type === 'duration') && (
                  <Row label={t('anim.params.range')}>
                    <div className="grid grid-cols-2 gap-[5px]">
                      <ParamBound value={p.min} step={p.type === 'duration' ? 0.1 : 1} lead={t('anim.params.min')} label={t('anim.params.min')} onChange={(v) => trigger('animUpdateParam', { key: p.key, patch: { min: Math.min(v, p.default) } })} />
                      <ParamBound value={p.max} step={p.type === 'duration' ? 0.1 : 1} lead={t('anim.params.max')} label={t('anim.params.max')} onChange={(v) => trigger('animUpdateParam', { key: p.key, patch: { max: Math.max(v, p.default) } })} />
                    </div>
                  </Row>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Group>
  );
}

function DocumentSettings({ doc, resolved, tab }: { doc: AnimationDoc; resolved: ResolvedDoc; tab: PropertyTab }) {
  const on = (t: PropertyTab) => tab === 'all' || tab === t;
  const { t, i18n } = useTranslation();
  const output = useProjectStore((s) => s.output);
  const { fps } = output;
  const convert = useRegistry((s) => s.commands.animConvertToTemplate);
  const origin = useProjectStore((s) => s.template?.animation?.origin);
  const originName = useTemplateStore((s) => (origin ? s.entries.find((e) => e.id === origin.id && e.version === origin.version)?.manifest.name : undefined));
  const issues = useProjectStore((s) => s.template?.animation?.issues.length ?? 0);
  const duration = resolved.duration;
  return (
    <>
      {on('document') && <>
      <Group id="doc" title={t('anim.props.document')}>
        <Row label={t('anim.props.name')}>
          <TextField value={doc.name} maxLength={60} label={t('anim.props.name')} testId="anim-doc-name" onChange={(v) => v.trim() && trigger('animUpdateDoc', { name: v.trim() })} />
        </Row>
        <Row label={t('anim.commands.canvas')}>
          <Button size="sm" variant="ghost" className="num" data-testid="anim-canvas-settings" onClick={() => trigger('animCanvasSettings')}>
            {output.width} × {output.height} · {output.fps} fps
          </Button>
        </Row>
        <Row label={t('anim.props.category')}>
          <EnumField
            value={doc.category}
            label={t('anim.props.category')}
            testId="anim-doc-category"
            options={(['overlay', 'transition', 'title'] as const).map((c) => ({ value: c, label: t(`gallery.categories.${c}`) }))}
            onChange={(v) => trigger('animUpdateDoc', { category: v })}
          />
        </Row>
        <Row label={t('anim.props.duration')} bind={<BindButton doc={doc} target={{ kind: 'duration' }} label={t('anim.props.duration')} />}>
          <TimeField
            value={duration}
            min={0.1}
            max={MAX_ANIMATION_DURATION}
            step={1 / fps}
            decimals={3}
            minDecimals={2}
            label={t('anim.props.duration')}
            testId="anim-doc-duration"
            onChange={(v) => setBindable(doc, { kind: 'duration' }, v, () => trigger('animUpdateDoc', { duration: v }))}
          />
        </Row>
        {doc.category === 'transition' && (
          <Row label={t('anim.props.cutTime')}>
            <TimeField value={doc.cutTime ?? 0} min={0} max={duration} step={1 / fps} decimals={3} minDecimals={2} label={t('anim.props.cutTime')} onChange={(v) => trigger('animUpdateDoc', { cutTime: v })} />
          </Row>
        )}
      </Group>
      </>}
      {on('camera') && <CameraFields doc={doc} />}
      {on('params') && <>
      <ParamsSection doc={doc} />
      <ScriptParams doc={doc} />
      <Group id="template" title={t('anim.props.asTemplate')}>
        <p className="pb-2 text-xs leading-snug text-fg-subtle">{origin ? t('anim.props.fromTemplateHint', { name: originName ? localized(originName, i18n.language) : origin.id }) : t('anim.props.asTemplateHint')}</p>
        <div className="flex flex-wrap gap-[5px]">
          {origin && (
            <Button variant="secondary" disabled={issues > 0} onClick={() => trigger('animUpdateTemplate')} data-testid="anim-update-template">
              <ArrowsClockwise size={ICON.sm} />
              {t('anim.commands.updateTemplate')}
            </Button>
          )}
          <Button variant="secondary" disabled={!convert || !commandEnabled(convert) || issues > 0} onClick={() => trigger('animConvertToTemplate')} data-testid="anim-convert">
            <TreeStructure size={ICON.sm} />
            {t(origin ? 'anim.commands.convertNew' : 'anim.commands.convert')}
          </Button>
        </div>
      </Group>
      </>}
    </>
  );
}

function LayerContent({ doc, layer, resolvedLayer, duration, look }: { doc: AnimationDoc; layer: Layer; resolvedLayer: ResolvedLayer; duration: number; look: boolean }) {
  const { t } = useTranslation();
  const set = (patch: Record<string, unknown>) => patchLayer(layer.id, patch);
  const fps = useProjectStore((s) => s.output.fps);
  // 输入框最多显示四位小数。拖到整帧或输入该帧的显示值时，恢复精确的帧时间。
  const setEnd = (side: 'from' | 'to', value: number) => {
    const frame = Math.round(value * fps) / fps;
    const at = Math.abs(value - frame) < 0.00005 ? frame : value;
    trigger('animSetLayerInterval', { layer: layer.id, [side]: Math.min(duration, at) });
  };
  const field = (name: FieldName, value: unknown) => setBindable(doc, { kind: 'field', layer: layer.id, field: name }, value, () => set({ [name]: value }));
  const bind = (name: FieldName, label: string) => <BindButton doc={doc} target={{ kind: 'field', layer: layer.id, field: name }} label={`${layer.name} · ${label}`} />;
  const r = resolvedLayer;
  const inScene = sceneOf(doc, layer.id) !== null;
  return (
    <Group id="content" title={t('anim.props.content')} extra={isScene(layer) ? t('anim.scene3d.name') : t(`anim.layerTypes.${layer.type}`)}>
      <Row label={t('anim.props.name')}>
        <TextField value={layer.name} maxLength={60} label={t('anim.props.name')} testId="anim-layer-name" onChange={(v) => v.trim() && set({ name: v.trim() })} />
      </Row>
      {layer.type === 'group' && layer.eventSequence && !layer.parent && !doc.cover && (
        <Button className="w-full" variant="secondary" data-testid="event-reopen" onClick={() => trigger('animEventComposer')}>{t('eventsFlow.reopen')}…</Button>
      )}
      {r.type === 'block' && (
        <>
          <Row label={t('anim.layerTypes.block')} bind={bind('block', t('anim.layerTypes.block'))}>
            <BlockPicker value={r.block} onChange={(v) => setBindable(doc, { kind: 'field', layer: layer.id, field: 'block' }, v, () => set(blockPatch(layer, v)))} label={t('anim.layerTypes.block')} testId="anim-layer-block" />
          </Row>
          {layer.type === 'block' && <BlockStateRow block={r.block} key={`${layer.id}.${formatStateProps(layer.state)}`} state={layer.state} set={set} />}
          {layer.type === 'block' && <MotionRow layer={layer} hide />}
          <Row label={t('anim.props.size')} bind={bind('size', t('anim.props.size'))}>
            <ScrubNumberField value={r.size} min={1} max={4000} step={1} label={t('anim.props.size')} onChange={(v) => field('size', v)} />
          </Row>
          <Row label={t('anim.props.dye')} bind={bind('color', t('anim.props.dye'))}>
            <ColorField value={r.color ?? '#FFFFFF'} onChange={(v) => setBindable(doc, { kind: 'field', layer: layer.id, field: 'color' }, v, () => set({ color: v.toUpperCase() === '#FFFFFF' ? null : v }))} label={t('anim.props.dye')} testId="anim-layer-dye" />
          </Row>
          <TextureRow layer={r} />
        </>
      )}
      {r.type === 'item' && (
        <>
          <Row label={t('anim.layerTypes.item')} bind={bind('item', t('anim.layerTypes.item'))}>
            <ItemPicker value={r.item} onChange={(v) => field('item', v)} label={t('anim.layerTypes.item')} testId="anim-layer-item" />
          </Row>
          <Row label={t('anim.props.size')} bind={bind('size', t('anim.props.size'))}>
            <ScrubNumberField value={r.size} min={1} max={4000} step={1} label={t('anim.props.size')} onChange={(v) => field('size', v)} />
          </Row>
          <Row label={t('anim.props.dye')} bind={bind('color', t('anim.props.dye'))}>
            <ColorField value={r.color ?? '#FFFFFF'} onChange={(v) => setBindable(doc, { kind: 'field', layer: layer.id, field: 'color' }, v, () => set({ color: v.toUpperCase() === '#FFFFFF' ? null : v }))} label={t('anim.props.dye')} testId="anim-layer-dye" />
          </Row>
          <TextureRow layer={r} />
        </>
      )}
      {r.type === 'structure' && <StructureFields resolved={r} field={field} bind={bind} />}
      {layer.type === 'structure' && <PickCellRow layer={layer} />}
      {r.type === 'model' && layer.type === 'model' && <ModelFields layer={layer} resolved={r} field={field} bind={bind} set={set} />}
      {r.type === 'bone' && layer.type === 'bone' && <BoneFields doc={doc} layer={layer} set={set} />}
      {layer.type === 'cell' && <CellFields doc={doc} layer={layer} set={set} />}
      {r.type === 'light' && layer.type === 'light' && <LightFields layer={layer} resolved={r} field={field} bind={bind} set={set} />}
      {r.type === 'fx' && layer.type === 'fx' && <FxFields doc={doc} layer={layer} resolved={r} field={field} bind={bind} set={set} />}
      {r.type === 'player' && <Row label={t('anim.props.skin')} bind={bind('skin', t('anim.props.skin'))}>
        <SkinField value={r.skin} onChange={(v) => field('skin', v)} label={t('anim.props.skin')} testId="anim-player-skin" />
        <Button variant="secondary" size="sm" className="mt-1.5" onClick={() => trigger('animEditSkin', { layer: layer.id })} data-testid="anim-edit-skin">
          <PaintBrush size={ICON.sm} />
          {t('anim.commands.editSkin')}
        </Button>
      </Row>}
      {r.type === 'entity' && <CreatureFields layer={r} />}
      {r.type === 'item' && <ItemModeFields layer={r} />}
      <ThrowField key={`throw-${r.id}`} layer={r} />
      {(r.type === 'player' || r.type === 'entity') && <Row label={t('anim.role.size')} bind={bind('size', t('anim.role.size'))}>
        <ScrubNumberField value={r.size} min={1} max={4000} step={1} label={t('anim.role.size')} testId="anim-role-size" onChange={(v) => field('size', v)} />
      </Row>}
      {r.type === 'text' && (
        <>
          <Row label={t('anim.layerTypes.text')} bind={bind('text', t('anim.layerTypes.text'))}>
            <TextField value={r.text} multiline maxLength={500} label={t('anim.layerTypes.text')} testId="anim-layer-text" onChange={(v) => v && field('text', v)} />
          </Row>
          <DialogueButton />
          <Row label={t('anim.props.font')} bind={bind('font', t('anim.props.font'))}>
            <FontField value={fullFont(r.font as Partial<FontValue> | undefined)} onChange={(v) => field('font', v)} label={t('anim.props.font')} testId="anim-layer-font" />
          </Row>
          <Row label={t('anim.props.fontSize')} bind={bind('size', t('anim.props.fontSize'))}>
            <ScrubNumberField value={r.size} min={0.5} max={100} step={0.5} label={t('anim.props.fontSize')} onChange={(v) => field('size', v)} />
          </Row>
          <Row label={t('anim.props.color')} bind={bind('color', t('anim.props.color'))}>
            <ColorField value={r.color} onChange={(v) => field('color', v)} label={t('anim.props.color')} palette="chat" />
          </Row>
          {inScene ? (
            <Row label={t('anim.props.textDepth')}>
              <ScrubNumberField value={r.depth ?? 1} min={0} max={64} step={0.25} label={t('anim.props.textDepth')} testId="anim-text-depth" onChange={(v) => set({ depth: v })} />
            </Row>
          ) : (
            <Row label={t('anim.props.shadow')}>
              <BooleanField value={r.shadow} onChange={(v) => set({ shadow: v })} label={t('anim.props.shadow')} />
            </Row>
          )}
          <Row label={t('anim.props.outline')}>
            <div className="flex h-7 items-center gap-2">
              <Switch checked={!!r.outline} onCheckedChange={(on) => set(on ? { outline: '#000000', outlineWidth: 1 } : { outline: undefined, outlineWidth: undefined })} aria-label={t('anim.props.outline')} data-testid="anim-text-outline" />
              {r.outline && <ColorField value={r.outline} onChange={(v) => set({ outline: v })} label={t('anim.props.outlineColor')} testId="anim-text-outline-color" />}
            </div>
          </Row>
          {r.outline && (
            <Row label={t('anim.props.outlineWidth')}>
              <ScrubNumberField value={r.outlineWidth ?? 0} min={0} max={16} step={0.25} label={t('anim.props.outlineWidth')} testId="anim-text-outline-width" onChange={(v) => set({ outlineWidth: v >= 0.25 ? v : undefined })} />
            </Row>
          )}
          <Row label={t('anim.props.align')}>
            <EnumField value={r.align} label={t('anim.props.align')} options={(['left', 'center', 'right'] as const).map((a) => ({ value: a, label: t(`anim.props.aligns.${a}`) }))} onChange={(v) => set({ align: v })} />
          </Row>
          {layer.type === 'text' && <CharsFields layer={layer} set={set} />}
        </>
      )}
      {(r.type === 'rect' || r.type === 'ellipse' || r.type === 'line') && layer.type === r.type && (
        <ShapeFields layer={layer as ShapeLayer} resolved={r} field={field} bind={bind} set={set} />
      )}
      {r.type === 'shape' && layer.type === 'shape' && <FreeShapeFields layer={layer} resolved={r} field={field} bind={bind} set={set} />}
      {r.type === 'image' && layer.type === 'image' && <ImageFields layer={layer} resolved={r} field={field} bind={bind} set={set} />}
      {r.type !== 'block' && r.type !== 'group' && r.type !== 'null' && r.type !== 'adjust' && r.type !== 'structure' && r.type !== 'model' && !isPartLayer(r.type) && r.type !== 'light' && !inScene && (
        <Row label={t('anim.props.blend')}>
          <EnumField
            value={(layer as { blend?: string }).blend ?? 'normal'}
            label={t('anim.props.blend')}
            testId="anim-layer-blend"
            options={BLEND_MODES.map((m) => ({ value: m, label: t(`anim.props.blends.${m}`) }))}
            onChange={(v) => set({ blend: v === 'normal' ? undefined : v })}
          />
        </Row>
      )}
      {!isPartLayer(layer.type) && <Row label={t('anim.props.parent')}>
        <ParentSelect doc={doc} layer={layer} />
      </Row>}
      <AttachFields doc={doc} layer={layer} />
      <PinnedField doc={doc} layer={layer} />
      <CompositionFields doc={doc} layer={layer} look={look} />
      <Row label={t('anim.props.visible')}>
        <div className="@container"><div className="grid gap-[5px] @[190px]:grid-cols-2">
          <TimeField value={layer.from ?? 0} min={0} max={Math.min(layer.to ?? duration, duration)} step={1 / fps} decimals={4} minDecimals={2} lead={t('anim.props.from')} label={t('anim.props.from')} onChange={(from) => setEnd('from', from)} />
          <TimeField value={Math.min(layer.to ?? duration, duration)} min={Math.min(layer.from ?? 0, duration)} max={duration} step={1 / fps} decimals={4} minDecimals={2} lead={t('anim.props.to')} label={t('anim.props.to')} onChange={(to) => setEnd('to', to)} />
        </div></div>
      </Row>
    </Group>
  );
}

/** 逐字动画（docs/animation-editor.md 3.8）：开关、每个字晚多少秒、名次、种子。和复制器不能同时开 */
function CharsFields({ layer, set }: { layer: Extract<Layer, { type: 'text' }>; set(patch: Record<string, unknown>): void }) {
  const { t } = useTranslation();
  const c = layer.chars;
  const patch = (p: Partial<NonNullable<typeof c>>) => set({ chars: { stagger: 0.05, order: 'index', seed: 1, ...c, ...p } });
  return (
    <>
      <Row label={t('anim.props.chars')}>
        <Switch
          checked={!!c}
          disabled={!c && (!!layer.repeat || !!layer.shatter)}
          onCheckedChange={(on) => (on ? patch({}) : set({ chars: undefined }))}
          aria-label={t('anim.props.chars')}
          title={!c && layer.repeat ? t('anim.props.charsNoRepeat') : !c && layer.shatter ? t('anim.shatter.off') : undefined}
          data-testid="anim-text-chars"
        />
      </Row>
      {c && (
        <>
          <Row label={t('anim.repeat.stagger')}>
            <TimeField value={c.stagger} min={0} max={5} step={0.01} minDecimals={2} label={t('anim.repeat.stagger')} testId="anim-chars-stagger" onChange={(v) => patch({ stagger: v })} />
          </Row>
          <Row label={t('anim.repeat.order')}>
            <EnumField value={c.order} label={t('anim.repeat.order')} testId="anim-chars-order" options={REPEAT_ORDERS.map((o) => ({ value: o, label: t(`anim.repeat.orders.${o}`) }))} onChange={(v) => patch({ order: v as NonNullable<typeof c>['order'] })} />
          </Row>
          {c.order === 'random' && (
            <Row label={t('anim.repeat.seed')}>
              <SeedField value={c.seed} onChange={(v) => patch({ seed: v })} label={t('anim.repeat.seed')} />
            </Row>
          )}
          <p className="pt-1 text-xs leading-snug text-fg-subtle">{t('anim.props.charsHint')}</p>
        </>
      )}
    </>
  );
}

export type FieldName = Extract<BindTarget, { kind: 'field' }>['field'];

/**
 * 图片图层（docs/animation-editor.md 4.7）：从资源栈选贴图（原版贴图、GUI 精灵），或导入本机图片；
 * 宽高；九宫格（GUI 面板、按钮拉伸时边框不变形）。
 */
function ImageFields({
  layer,
  resolved: r,
  field,
  bind,
  set,
}: {
  layer: Extract<Layer, { type: 'image' }>;
  resolved: Extract<ResolvedLayer, { type: 'image' }>;
  field(name: FieldName, value: unknown): void;
  bind(name: FieldName, label: string): ReactNode;
  set(patch: Record<string, unknown>): void;
}) {
  const { t } = useTranslation();
  const fileNames = useProjectStore((s) => s.fileNames);
  const ns = layer.nineSlice;
  const imageLabel = t(r.video ? 'videoFlow.fallback' : 'anim.props.image');
  const video = r.video !== undefined || r.referenceOnly;
  return (
    <>
      {window.allay.videos && <Row label={t('videoFlow.video')} bind={bind('video', t('videoFlow.video'))}>
        <VideoField value={r.video ?? null} onChange={(v) => field('video', v)} label={t('videoFlow.video')} testId="anim-layer-video" />
      </Row>}
      {video && <Row label={t('videoFlow.reference')}>
        <Switch checked={r.referenceOnly === true} onCheckedChange={(referenceOnly) => set({ referenceOnly })} aria-label={t('videoFlow.reference')} data-testid="anim-video-reference" />
      </Row>}
      {!r.referenceOnly && <Row label={imageLabel} bind={bind('image', imageLabel)}>
        <TextureField value={r.image} onChange={(v) => field('image', v)} allowFile={!isParamRef(layer.image)} fileNames={fileNames} label={imageLabel} testId="anim-layer-image" />
      </Row>}
      <Row label={t('anim.props.width')} bind={bind('width', t('anim.props.width'))}>
        <ScrubNumberField value={r.width} min={1} max={8000} step={1} label={t('anim.props.width')} testId="anim-image-width" onChange={(v) => field('width', v)} />
      </Row>
      <Row label={t('anim.props.height')} bind={bind('height', t('anim.props.height'))}>
        <ScrubNumberField value={r.height} min={1} max={8000} step={1} label={t('anim.props.height')} onChange={(v) => field('height', v)} />
      </Row>
      {!r.video && !r.referenceOnly && <Row label={t('anim.props.nineSlice')}>
        <Switch checked={!!ns} onCheckedChange={(on) => set({ nineSlice: on ? [4, 4, 4, 4] : undefined })} aria-label={t('anim.props.nineSlice')} data-testid="anim-image-nine" />
      </Row>}
      {ns && !r.video && !r.referenceOnly && (
        <>
          <Row label={t('anim.props.nineBorder')}>
            <div className="grid grid-cols-4 gap-[5px]">
              {(['left', 'top', 'right', 'bottom'] as const).map((side, i) => (
                <ScrubNumberField
                  key={side}
                  value={ns[i]!}
                  min={0}
                  max={512}
                  step={1}
                  label={t(`anim.props.sides.${side}`)}
                  onChange={(v) => set({ nineSlice: ns.map((x, j) => (j === i ? Math.round(v) : x)) })}
                />
              ))}
            </div>
          </Row>
          <Row label={t('anim.props.pixelSize')}>
            <ScrubNumberField value={layer.pixelSize} min={0.25} max={100} step={0.25} label={t('anim.props.pixelSize')} onChange={(v) => set({ pixelSize: v })} />
          </Row>
        </>
      )}
      <p className="pt-1 text-xs leading-snug text-fg-subtle">{t(r.referenceOnly ? 'videoFlow.referenceHint' : video ? 'videoFlow.screenHint' : 'anim.props.imageHint')}</p>
    </>
  );
}
type ShapeLayer = Extract<Layer, { type: 'rect' | 'ellipse' | 'line' }>;

/** 填充（纯色或渐变）与描边：矩形、椭圆和自由形状共用 */
function FillStrokeFields({
  layer,
  color,
  field,
  bind,
  set,
}: {
  layer: Extract<Layer, { type: 'rect' | 'ellipse' | 'line' | 'shape' }>;
  color: string;
  field(name: FieldName, value: unknown): void;
  bind(name: FieldName, label: string): ReactNode;
  set(patch: Record<string, unknown>): void;
}) {
  const { t } = useTranslation();
  const g = layer.gradient;
  const stroke = layer.type === 'line' ? undefined : layer.stroke;
  return (
    <>
      <Row label={t('anim.props.fill')}>
        <EnumField
          value={g ? g.type : 'solid'}
          label={t('anim.props.fill')}
          testId="anim-shape-fill"
          options={(['solid', 'linear', 'radial'] as const).map((f) => ({ value: f, label: t(`anim.props.fills.${f}`) }))}
          onChange={(v) => set({ gradient: v === 'solid' ? undefined : { type: v, from: g?.from ?? color, to: g?.to ?? '#FFFFFF', angle: g?.angle ?? 90 } })}
        />
      </Row>
      {g ? (
        <>
          <Row label={t('anim.props.gradientFrom')}>
            <ColorField value={g.from} onChange={(v) => set({ gradient: { ...g, from: v } })} label={t('anim.props.gradientFrom')} />
          </Row>
          <Row label={t('anim.props.gradientTo')}>
            <ColorField value={g.to} onChange={(v) => set({ gradient: { ...g, to: v } })} label={t('anim.props.gradientTo')} />
          </Row>
          {g.type === 'linear' && (
            <Row label={t('anim.props.gradientAngle')}>
              <ScrubNumberField value={g.angle} min={-360} max={360} step={1} unit="°" label={t('anim.props.gradientAngle')} onChange={(v) => set({ gradient: { ...g, angle: v } })} />
            </Row>
          )}
        </>
      ) : (
        <Row label={t('anim.props.color')} bind={bind('color', t('anim.props.color'))}>
          <ColorField value={color} onChange={(v) => field('color', v)} label={t('anim.props.color')} />
        </Row>
      )}
      {layer.type !== 'line' && (
        <>
          <Row label={t('anim.props.stroke')}>
            <Switch checked={!!stroke} onCheckedChange={(on) => set({ stroke: on ? { color: '#FFFFFF', width: 8 } : undefined })} aria-label={t('anim.props.stroke')} data-testid="anim-shape-stroke" />
          </Row>
          {stroke && (
            <Row label={t('anim.props.strokeStyle')}>
              <div className="grid grid-cols-[1fr_80px] gap-[5px]">
                <ColorField value={stroke.color} onChange={(v) => set({ stroke: { ...stroke, color: v } })} label={t('anim.props.strokeColor')} />
                <ScrubNumberField value={stroke.width} min={0.5} max={400} step={0.5} label={t('anim.props.strokeWidth')} testId="anim-shape-stroke-width" onChange={(v) => set({ stroke: { ...stroke, width: v } })} />
              </div>
            </Row>
          )}
        </>
      )}
    </>
  );
}

/** 自由贝塞尔形状：闭合开关、点数，在选中点后加点、删除选中点；点和手柄在预览里拖 */
function FreeShapeFields({
  layer,
  resolved: r,
  field,
  bind,
  set,
}: {
  layer: Extract<Layer, { type: 'shape' }>;
  resolved: Extract<ResolvedLayer, { type: 'shape' }>;
  field(name: FieldName, value: unknown): void;
  bind(name: FieldName, label: string): ReactNode;
  set(patch: Record<string, unknown>): void;
}) {
  const { t } = useTranslation();
  const n = layer.points.length;
  const selected = useAnimationUi((s) => s.shapePoint);
  const index = selected?.layer === layer.id && selected.index < n ? selected.index : n - 1;
  // 开放轮廓的末点没有下一段，改拆最后一段。
  const segment = layer.closed ? index : Math.min(index, n - 2);
  const changePoints = (add: boolean) => {
    const points = add ? splitSegment(layer, segment) : layer.points.filter((_, i) => i !== index);
    set({ points });
    useAnimationUi.setState({ shapePoint: { layer: layer.id, index: add ? segment + 1 : Math.min(index, points.length - 1) } });
  };
  return (
    <>
      <Row label={t('anim.shape.closed')}>
        <BooleanField value={layer.closed} onChange={(v) => set({ closed: v })} label={t('anim.shape.closed')} testId="anim-shape-closed" />
      </Row>
      <Row label={t('anim.shape.points')}>
        <div className="flex items-center gap-[5px]">
          <span className="min-w-6 tabular-nums" data-testid="anim-shape-count">{n}</span>
          <Button variant="secondary" size="sm" disabled={n >= 64} onClick={() => changePoints(true)} data-testid="anim-shape-add">
            {t('anim.shape.addPoint')}
          </Button>
          <Button variant="secondary" size="sm" disabled={n <= 2} onClick={() => changePoints(false)} data-testid="anim-shape-remove">
            {t('anim.shape.removePoint')}
          </Button>
        </div>
      </Row>
      <FillStrokeFields layer={layer} color={r.color} field={field} bind={bind} set={set} />
      <p className="pb-1 text-xs leading-snug text-fg-subtle">{t('anim.shape.hint')}</p>
    </>
  );
}

/** 形状（矩形、椭圆、线段）的大小、圆角、填充（纯色或渐变）、描边、线端（docs/animation-editor.md 4.6） */
function ShapeFields({
  layer,
  resolved: r,
  field,
  bind,
  set,
}: {
  layer: ShapeLayer;
  resolved: Extract<ResolvedLayer, { type: 'rect' | 'ellipse' | 'line' }>;
  field(name: FieldName, value: unknown): void;
  bind(name: FieldName, label: string): ReactNode;
  set(patch: Record<string, unknown>): void;
}) {
  const { t } = useTranslation();
  const isLine = r.type === 'line';
  const wLabel = t(isLine ? 'anim.props.length' : 'anim.props.width');
  const hLabel = t(isLine ? 'anim.props.thickness' : 'anim.props.height');
  return (
    <>
      <Row label={wLabel} bind={bind('width', wLabel)}>
        <ScrubNumberField value={r.width} min={1} max={8000} step={1} label={wLabel} testId="anim-shape-width" onChange={(v) => field('width', v)} />
      </Row>
      <Row label={hLabel} bind={bind('height', hLabel)}>
        <ScrubNumberField value={r.height} min={isLine ? 0.5 : 1} max={isLine ? 400 : 8000} step={1} label={hLabel} onChange={(v) => field('height', v)} />
      </Row>
      {r.type === 'rect' && (
        <Row label={t('anim.props.radius')} bind={bind('radius', t('anim.props.radius'))}>
          <ScrubNumberField value={r.radius ?? 0} min={0} max={4000} step={1} label={t('anim.props.radius')} testId="anim-shape-radius" onChange={(v) => field('radius', v)} />
        </Row>
      )}
      {layer.type === 'line' && (
        <Row label={t('anim.props.cap')}>
          <EnumField value={layer.cap} label={t('anim.props.cap')} options={(['round', 'butt'] as const).map((c) => ({ value: c, label: t(`anim.props.caps.${c}`) }))} onChange={(v) => set({ cap: v })} />
        </Row>
      )}
      <FillStrokeFields layer={layer} color={r.color} field={field} bind={bind} set={set} />
    </>
  );
}

/** 整个检查器只保留一份当前帧。只有展开的链接行会读取主时钟，来源按原文档的局部时间求值。 */
let linkCache: { doc: AnimationDoc; resolved: ResolvedDoc; time: number; frame: ResolvedDoc } | undefined;
function linkedValue(doc: AnimationDoc, time: number, id: string, prop: AnimProp): number {
  if (linkCache?.doc !== doc || linkCache.time !== time) {
    const resolved = linkCache?.doc === doc ? linkCache.resolved : resolveShared(doc);
    linkCache = { doc, resolved, time, frame: linkedFrame(resolved, time, easeEval) };
  }
  const layer = linkCache.frame.layers.find((l) => l.id === id);
  return layer ? propValue(layer, prop, time, easeEval) : 0;
}

export function PropRow({ doc, layer, resolvedLayer, prop }: { doc: AnimationDoc; layer: Layer; resolvedLayer: ResolvedLayer; prop: AnimProp }) {
  const { t } = useTranslation();
  const time = useEditTime();
  const editAt = useRef(time);
  const [open, setOpen] = useState(false);
  const linked = !!layer.links?.[prop];
  const track = linked ? undefined : layer.props[prop];
  const animated = keysOf(track).length > 0;
  const onKey = keyIndexAt(track, time) >= 0;
  const meta = PROP_META[prop];
  const label = propLabel(t, layer, prop);
  const original = useProjectStore((s) => linked ? s.template?.animation?.doc : undefined);
  const outer = useTransportStore((s) => linked ? s.time : 0);
  const value = linked && original ? linkedValue(original, outer, layer.id, prop) : propValue(resolvedLayer, prop, time, easeEval);
  // 绑定目标：没有关键帧时是这条属性的常量；有关键帧、当前时刻正好有一个时是那个关键帧的值
  const target: BindTarget | null = !animated ? { kind: 'prop', layer: layer.id, prop } : onKey ? { kind: 'key', layer: layer.id, prop, t: keysOf(track)[keyIndexAt(track, time)]!.t } : null;
  const title = t('anim.links.title', { prop: label });
  return (
    <>
      <Row
        label={isRotation(prop) ? prop.slice(-1) : isGrip(prop) ? gripLabel(t, prop) : isIk(prop) ? limbLabel(t, prop) : isOverlay(prop) ? t('anim.overlays.strength') : label}
        testId={`anim-prop-${prop}`}
        lead={
          <button
            type="button"
            className={cn('grid size-5 shrink-0 place-items-center rounded-sm hover:bg-control', onKey ? 'text-primary' : animated ? 'text-fg-muted' : 'text-fg-subtle/60')}
            aria-label={t(onKey ? 'anim.props.removeKey' : 'anim.props.addKey', { prop: label })}
            aria-pressed={onKey}
            title={t(onKey ? 'anim.props.removeKey' : 'anim.props.addKey', { prop: label })}
            disabled={linked}
            data-testid={`anim-key-toggle-${prop}`}
            onClick={() => toggleKey(layer.id, prop)}
          >
            <Diamond size={ICON.xs} weight={onKey ? 'fill' : 'regular'} />
          </button>
        }
        bind={<>
          <ScriptMark target={layer.id} prop={prop} />
          <button type="button" title={title} aria-label={title} aria-pressed={linked} aria-expanded={open} data-testid={`anim-link-${prop}`} className={cn('grid size-5 shrink-0 place-items-center rounded-sm hover:bg-control', linked ? 'text-primary' : 'text-fg-muted')} onClick={() => setOpen(!open)}><PlugsConnected size={ICON.xs} /></button>
          {target && !linked ? <BindButton doc={doc} target={target} label={`${layer.name} · ${label}`} /> : <span className="size-5 shrink-0" />}
        </>}
      >
        {linked ? <output data-testid={`anim-linked-${prop}`} className="text-primary tabular-nums">{Math.round(value * 1000) / 1000}</output> : <ScrubNumberField
          value={Math.round(value * 1000) / 1000}
          step={meta.step}
          {...(meta.min !== undefined ? { min: meta.min } : {})}
          {...(meta.max !== undefined ? { max: meta.max } : {})}
          {...(meta.unit ? { unit: meta.unit } : {})}
          label={label}
          testId={`anim-prop-value-${prop}`}
          key={layer.id}
          commitOnBlur
          onEditStart={() => {
            useTransportStore.getState().setPlaying(false);
            editAt.current = editTime();
          }}
          onChange={(v) => trigger('animSetPropValues', { layer: layer.id, values: { [prop]: v }, t: editAt.current })}
        />}
      </Row>
      {open && <LinkFields doc={doc} layer={layer} prop={prop} />}
    </>
  );
}

const EASE_DEFAULT: EasingValue = 'linear';

function KeyframeSettings({ doc, layer, resolvedLayer, duration }: { doc: AnimationDoc; layer: Layer; resolvedLayer: ResolvedLayer; duration: number }) {
  const { t } = useTranslation();
  const sel = useAnimationUi((s) => s.key);
  const count = useAnimationUi((s) => s.keys.length);
  const fps = useProjectStore((s) => s.output.fps);
  if (!sel || sel.layer !== layer.id || count > 1) return null;
  const track = layer.props[sel.prop];
  const index = keyIndexAt(track, sel.t);
  const key = keysOf(track)[index];
  const rkey = keysOf(resolvedLayer.props[sel.prop])[index];
  if (!key || !rkey) return null;
  const hold = key.ease === 'hold';
  const target: BindTarget = { kind: 'key', layer: layer.id, prop: sel.prop, t: key.t };
  // 只改缓动（不经 animSetKeyframe：那会把绑定到参数的值换成数）
  const setEase = (ease: EasingValue | 'hold' | undefined) => trigger('animSetKeysEase', { keys: [{ layer: layer.id, prop: sel.prop, t: key.t }], ...(ease !== undefined ? { ease: ease as AnimEasing } : {}) });
  return (
    <Group id="key" title={t('anim.props.keyframe')} extra={propLabel(t, layer, sel.prop)}>
      <Row label={t('anim.props.keyTime')}>
        <TimeField
          value={key.t}
          min={0}
          max={duration}
          step={1 / fps}
          decimals={3}
          minDecimals={2}
          label={t('anim.props.keyTime')}
          testId="anim-key-time"
          onChange={(v) => {
            trigger('animMoveKeyframe', { layer: layer.id, prop: sel.prop, from: key.t, to: v });
            useAnimationUi.getState().select({ layer: layer.id, key: { ...sel, t: Math.round(v * 10000) / 10000 } });
          }}
        />
      </Row>
      <Row label={t('anim.props.keyValue')} bind={<BindButton doc={doc} target={target} label={`${layer.name} · ${propLabel(t, layer, sel.prop)}`} />}>
        <ScrubNumberField
          value={rkey.v}
          step={PROP_META[sel.prop].step}
          label={t('anim.props.keyValue')}
          testId="anim-key-value" commitOnBlur onEditStart={() => useTransportStore.getState().setPlaying(false)}
          onChange={(v) => (isParamRef(key.v) ? trigger('animUpdateParam', { key: key.v.$param, patch: { default: v } }) : trigger('animSetKeyframe', { layer: layer.id, prop: sel.prop, t: key.t, v }))}
        />
      </Row>
      <Row label={t('anim.props.hold')}>
        <BooleanField value={hold} onChange={(v) => setEase(v ? 'hold' : 'linear')} label={t('anim.props.hold')} testId="anim-key-hold" />
      </Row>
      {!hold && (
        <Row label={t('anim.props.ease')}>
          <EasingField value={(key.ease as EasingValue | undefined) ?? EASE_DEFAULT} onChange={(v) => setEase(v)} label={t('anim.props.ease')} testId="anim-key-ease" />
        </Row>
      )}
      <p className="pt-1 text-xs leading-snug text-fg-subtle">{t('anim.props.easeHint')}</p>
      <LoopFields doc={doc} refs={[{ layer: layer.id, prop: sel.prop }]} />
      <Button variant="secondary" data-testid="anim-close-loop" disabled={!!layer.links?.[sel.prop] || !closeLoop(track, duration)}
        onClick={() => trigger('animCloseLoop', { layer: layer.id, prop: sel.prop })}>{t('anim.quick.loop')}</Button>
      <p className="text-xs text-fg-subtle">{t(layer.links?.[sel.prop] ? 'anim.quick.loopLinked' : 'anim.quick.loopHint')}</p>
    </Group>
  );
}

/** 选中了好几个关键帧 */
function MultiKeySettings({ doc }: { doc: AnimationDoc }) {
  const { t } = useTranslation();
  const keys = useAnimationUi((s) => s.keys);
  const count = keys.length;
  if (count < 2) return null;
  return (
    <Group id="keys" title={t('anim.keys.selected', { count })}>
      <div className="grid grid-cols-2 gap-[5px] py-1" data-testid="anim-multi-keys">
        <Button variant="secondary" onClick={() => trigger('animAlignSelectionToPlayhead')} data-testid="anim-keys-align">
          {t('anim.commands.alignToPlayhead')}
        </Button>
        <Button variant="secondary" onClick={() => trigger('animSnapSelectionToFrames')}>
          {t('anim.commands.snapToFrames')}
        </Button>
        <Button variant="secondary" onClick={() => trigger('animCopySelection')} data-testid="anim-keys-copy">
          {t('anim.commands.copySelection')}
        </Button>
        <Button variant="secondary" onClick={() => trigger('animDeleteSelection')} data-testid="anim-keys-delete">
          {t('anim.commands.deleteSelection')}
        </Button>
      </div>
      <LoopFields doc={doc} refs={keys} />
      <p className="pt-1 text-xs leading-snug text-fg-subtle">{t('anim.keys.hint')}</p>
    </Group>
  );
}

/** 选中了一个音效 */
function SoundSettings({ doc, resolved, id }: { doc: AnimationDoc; resolved: ResolvedDoc; id: string }) {
  const { t } = useTranslation();
  const fps = useProjectStore((s) => s.output.fps);
  const i = doc.sounds.findIndex((s) => s.id === id);
  const s = doc.sounds[i];
  const r = resolved.sounds[i];
  if (!s || !r) return null;
  const patch = (p: Record<string, unknown>) => trigger('animUpdateSound', { id, patch: p });
  const pos = s.position;
  return (
    <>
    <Group id="sound" title={t('anim.sounds.one')}>
      <DialogueButton />
      <Row label={t('anim.sounds.sound')} bind={<BindButton doc={doc} target={{ kind: 'sound', sound: id }} label={t('anim.sounds.sound')} />}>
        <SoundField value={r.sound} onChange={(v) => v && setBindable(doc, { kind: 'sound', sound: id }, v, () => patch({ sound: v }))} label={t('anim.sounds.sound')} testId="anim-sound-pick" />
      </Row>
      <Row label={t('anim.sounds.at')}>
        <TimeField value={r.at} min={0} max={resolved.duration} step={1 / fps} decimals={3} minDecimals={2} label={t('anim.sounds.at')} testId="anim-sound-at" onChange={(v) => patch({ at: v })} />
      </Row>
      <Row label={t('anim.sounds.gain')}>
        <ScrubNumberField value={s.gain} min={0} max={2} step={0.01} fill label={t('anim.sounds.gain')} testId="anim-sound-gain" onChange={(v) => patch({ gain: v })} />
      </Row>
      <Row label={t('anim.sounds.rate')}>
        <ScrubNumberField value={s.rate ?? 1} min={0.5} max={2} step={0.01} label={t('anim.sounds.rate')} testId="anim-sound-rate" onChange={(v) => patch({ rate: v === 1 ? null : v })} />
      </Row>
      <Row label={t('anim.sounds.positional')}>
        <Switch checked={!!pos} onCheckedChange={(on) => patch({ position: on ? { x: 0, y: 0, z: -4 } : null })} aria-label={t('anim.sounds.positional')} data-testid="anim-sound-positional" />
      </Row>
      {pos && (
        <Row label={t('anim.sounds.position')}>
          <div className="grid grid-cols-3 gap-[5px]">
            {(['x', 'y', 'z'] as const).map((axis) => (
              <ScrubNumberField key={axis} value={pos[axis]} min={-64} max={64} step={0.1} lead={axis.toUpperCase()} label={`${t('anim.sounds.position')} ${axis}`} testId={`anim-sound-pos-${axis}`} onChange={(v) => patch({ position: { ...pos, [axis]: v } })} />
            ))}
          </div>
        </Row>
      )}
      <SpatialAudioRow />
      <p className="pt-1 text-xs leading-snug text-fg-subtle">{t('anim.sounds.positionHint')}</p>
      <div className="pt-2">
        <Button variant="destructive" onClick={() => trigger('animRemoveSound', { id })} data-testid="anim-sound-remove">
          <Trash size={ICON.sm} />
          {t('anim.sounds.remove')}
        </Button>
      </div>
    </Group>
    <AudioClipFields key={id} doc={doc} resolved={resolved} index={i} id={id} />
    </>
  );
}

const LOOK_SET = new Set<AnimProp>([...EFFECT_PROPS, ...LOOK_PROPS, 'emission']);
const TAB_ICONS: Record<PropertyTab, Icon> = {
  all: ListBullets, document: FilmSlate, camera: VideoCamera, params: SlidersHorizontal, output: Export,
  content: TextAlignLeft, transform: ArrowsOutCardinal, action: PersonSimpleRun, look: Palette, modify: StackSimple, keys: Diamond, sound: SpeakerHigh,
};

/** 灯没有别的画面设置，亮度和颜色跟它的内容放在一页 */
const isLook = (layer: Layer, p: AnimProp) => LOOK_SET.has(p) || (layer.type === 'adjust' && p === 'opacity');
const isLightProp = (p: AnimProp) => p === 'intensity' || p === 'colorMix';

/** 这个图层有哪几页 */
function layerTabs(layer: Layer, props: readonly AnimProp[]): LayerTab[] {
  const out: LayerTab[] = ['content'];
  if (props.some((p) => !isLook(layer, p) && !isLightProp(p))) out.push('transform');
  if (layer.type === 'player' || layer.type === 'entity' || layer.type === 'model') out.push('action');
  if (props.some((p) => isLook(layer, p)) || (layer.type === 'group' && layer.composite)) out.push('look');
  if (layer.type !== 'group' && layer.type !== 'adjust' && !isPartLayer(layer.type)) out.push('modify');
  return out;
}

function TabStrip({ tabs, current }: { tabs: readonly (readonly PropertyTab[])[]; current: PropertyTab }) {
  const { t } = useTranslation();
  // 面板矮得放不下带字的标签时只留图标，名字在悬停提示里
  const many = tabs.flat().length > 9;
  const small = many ? '[@container_tabs_(max-height:424px)]:h-6' : '[@container_tabs_(max-height:350px)]:h-6';
  const noText = many ? '[@container_tabs_(max-height:424px)]:hidden' : '[@container_tabs_(max-height:350px)]:hidden';
  return (
    <div role="tablist" aria-orientation="vertical" aria-label={t('anim.tabs.title')} className="flex w-14 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-divider px-1 pt-1 pb-2 [scrollbar-width:none]" data-testid="props-tabs"
      onKeyDown={(e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        e.stopPropagation();
        const all = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
        const next = all[(all.indexOf(e.target as HTMLButtonElement) + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length];
        next?.focus();
        next?.click();
      }}>
      {tabs.map((group, i) => group.length > 0 && (
        <div key={i} role="presentation" className={cn('flex flex-col gap-0.5', i > 0 && 'mt-1 border-t border-divider pt-1')}>
          {group.map((id) => {
            const TabIcon = TAB_ICONS[id];
            const on = id === current;
            return (
              <button key={id} type="button" role="tab" id={`props-tab-${id}`} aria-selected={on} aria-controls="props-page" tabIndex={on ? 0 : -1} aria-label={t(`anim.tabs.${id}`)} title={`${t(`anim.tabs.${id}`)}\n${t(`anim.tabs.hints.${id}`)}`}
                className={cn(small, 'flex h-[34px] shrink-0 flex-col items-center justify-center gap-px rounded-md transition-colors duration-(--dur-1)', on ? 'bg-control-hi text-foreground' : 'text-fg-subtle hover:bg-control hover:text-foreground')}
                data-testid={id === 'output' ? 'right-tab-output' : `props-tab-${id}`} onClick={() => showTab(id)}>
                <TabIcon size={ICON.sm} weight={on ? 'fill' : 'regular'} aria-hidden="true" />
                <span className={cn(noText, 'max-w-full truncate text-[11px] leading-[13px]')}>{t(`anim.tabs.${id}`)}</span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function LayerPages({ doc, layer, resolvedLayer, tab }: { doc: AnimationDoc; layer: Layer; resolvedLayer: ResolvedLayer; tab: PropertyTab }) {
  const { t } = useTranslation();
  const on = (id: PropertyTab) => tab === 'all' || tab === id;
  const all = tab === 'all';
  const inScene = sceneOf(doc, layer.id) !== null;
  const role = resolvedLayer.type === 'player' || resolvedLayer.type === 'entity' ? resolvedLayer : null;
  const row = (prop: AnimProp) => <PropRow key={`${layer.id}.${prop}`} doc={doc} layer={layer} resolvedLayer={resolvedLayer} prop={prop} />;
  const props = shownProps(layer, inScene).filter((prop) => !isRoleProp(prop));
  const place = props.filter((p) => !isLook(layer, p) && !isLightProp(p));
  const look = props.filter((p) => isLook(layer, p));
  const light = props.filter(isLightProp);
  return (
    <>
      {on('keys') && <MultiKeySettings doc={doc} />}
      {layer.locked && (
        <div className="mx-3.5 mb-2 flex items-center gap-2 rounded-md bg-control px-2.5 py-1.5 text-xs text-fg-subtle" data-testid="anim-layer-locked">
          <Lock size={ICON.sm} weight="fill" className="shrink-0" />
          <span className="min-w-0 flex-1">{t('anim.layers.lockedHint')}</span>
          <Button variant="ghost" size="sm" onClick={() => trigger('animSetLayerFlags', { layer: layer.id, locked: false })}>
            {t('anim.layers.unlock')}
          </Button>
        </div>
      )}
      {/* 锁定的图层：内容照常显示，但不能改（inert 让里面的控件都不接收输入） */}
      <div {...(layer.locked ? { inert: true } : {})} className={cn(layer.locked && 'opacity-60')} data-testid="anim-layer-editor">
        {on('content') && <LayerContent doc={doc} layer={layer} resolvedLayer={resolvedLayer} duration={editDuration(doc)} look={all} />}
        {on('content') && layer.type === 'template' && resolvedLayer.type === 'template' && (
          <TemplateLayerFields key={`${layer.id}.${layer.template.id}@${layer.template.version}`} layer={layer} resolved={resolvedLayer} duration={editDuration(doc)}
            bind={(target, label, canExpose) => <BindButton doc={doc} target={target} label={label} canExpose={canExpose} />} />
        )}
        {tab === 'content' && light.length > 0 && <Group id="light" title={t('anim.tabs.look')}>{light.map(row)}</Group>}
        {on('action') && role && <>
          <PoseFields key={layer.id} layer={role} inScene={inScene} track={row} />
          {role.type === 'player' && <FaceFields key={`face-${layer.id}`} layer={role} track={row} />}
          {(layer.type === 'player' || layer.type === 'entity') && <ClipFields key={`clips-${layer.id}`} doc={doc} layer={layer} />}
          {(layer.type === 'player' || layer.type === 'entity') && <PoseImport key={`capture-${layer.id}`} doc={doc} layer={layer} />}
          {(layer.type === 'player' || layer.type === 'entity') && layer.overlays && <OverlayFields layer={layer} track={row} />}
          <GearFields key={`gear-${layer.id}`} layer={role} track={row} />
        </>}
        {on('action') && canFace(layer) && <FacingFields layer={layer} />}
        {on('action') && layer.type === 'model' && <ClipFields key={`clips-${layer.id}`} doc={doc} layer={layer} />}
        {/* progress 只在图层有路径时有意义 */}
        {all ? <Group id="transform" title={t('anim.props.transform')}>{props.map(row)}</Group> : tab === 'transform' && <Group id="transform" title={t('anim.props.transform')}>{place.map(row)}</Group>}
        {tab === 'look' && (
          <Group id="look" title={t('anim.tabs.lookTitle')}>
            {layer.type === 'group' && layer.scene3d && <LookFields doc={doc} layer={layer} />}
            {((layer.type === 'group' && layer.composite) || layer.type === 'adjust') && <EffectFields layer={layer} />}
            {look.map(row)}
          </Group>
        )}
        {on('keys') && <KeyframeSettings doc={doc} layer={layer} resolvedLayer={resolvedLayer} duration={editDuration(doc)} />}
        {on('modify') && <>
          {(layer.type === 'image' || layer.type === 'rect' || layer.type === 'ellipse' || layer.type === 'line' || layer.type === 'shape') && <MaskSection layer={layer} />}
          {canShatter(layer) && <ShatterSection layer={layer} resolved={resolvedLayer} />}
          <RepeatSection doc={doc} layer={layer} />
          {layer.type !== 'group' && layer.type !== 'adjust' && !isPartLayer(layer.type) && <PathSection doc={doc} layer={layer} />}
        </>}
      </div>
    </>
  );
}

export function AnimPropsPanel() {
  const { t } = useTranslation();
  const docs = useDocs();
  const selected = useAnimationUi((s) => s.layer);
  const soundId = useAnimationUi((s) => s.sound);
  const hasKeys = useAnimationUi((s) => s.keys.length > 0);
  const painting = usePaintSession((s) => s.session !== null);
  const query = useAreas((s) => s.query);
  const shown = useAreas((s) => s.tab);
  const layerTab = useAnimArea('layerTab');
  const documentTab = useAnimArea('documentTab');
  const Output = usePanels('right').find((p) => p.id === 'output')?.component;
  if (!docs) return null;
  const { doc, resolved } = docs;
  const index = doc.layers.findIndex((l) => l.id === selected);
  const layer = doc.layers[index] ?? null;
  const resolvedLayer = resolved.layers[index] ?? null;
  const sound = soundId && doc.sounds.some((s) => s.id === soundId) ? soundId : null;
  const own: PropertyTab[] = sound ? ['sound'] : layer ? [...layerTabs(layer, shownProps(layer, sceneOf(doc, layer.id) !== null).filter((p) => !isRoleProp(p))), ...(hasKeys ? ['keys' as const] : [])] : hasKeys ? ['keys'] : [];
  const groups: PropertyTab[][] = sound ? [own, [...DOCUMENT_TABS]] : layer ? [['all', ...own], [...DOCUMENT_TABS]] : [['all', ...DOCUMENT_TABS], own];
  const tabs = groups.flat();
  const wanted = shown ?? (sound ? 'sound' : layer ? layerTab : documentTab);
  const tab: PropertyTab = tabs.includes(wanted) ? wanted : sound ? 'sound' : layer ? 'content' : 'document';
  const q = query.trim().toLowerCase();
  const onDocument = !layer || (DOCUMENT_TABS as readonly string[]).includes(tab);
  const TitleIcon = layer && !sound && !onDocument ? layerIcon(layer) : null;
  return (
    <section aria-label={t('anim.tabs.title')} className="flex h-full min-w-0 flex-col overflow-hidden rounded-xl bg-surface-1" data-testid="panel-properties">
      <div className="flex h-panel-head shrink-0 items-center gap-1 pr-2 pl-3.5">
        <h2 className="mr-1.5 shrink-0 text-base font-semibold">{t('anim.tabs.title')}</h2>
        {painting ? <span className="flex-1" /> : (
          <label className="relative min-w-0 flex-1">
            <MagnifyingGlass size={ICON.xs} className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
            <Input value={query} className="pl-6 text-sm" aria-label={t('anim.tabs.search')} placeholder={t('anim.tabs.search')} data-testid="props-search" onChange={(e) => useAreas.setState({ query: e.currentTarget.value })}
              onKeyDown={(e) => {
                if (e.key !== 'Escape' || !query) return;
                e.stopPropagation();
                useAreas.setState({ query: '' });
              }} />
            {query && (
              <button type="button" className="absolute top-1/2 right-1 grid size-5 -translate-y-1/2 place-items-center rounded-sm text-fg-subtle hover:text-foreground" aria-label={t('anim.areas.clearSearch')} onClick={() => useAreas.setState({ query: '' })}>
                <X size={ICON.xs} />
              </button>
            )}
          </label>
        )}
        <MaximizeButton area="properties" />
      </div>
      <EditorServicesProvider>
        {painting ? <PaintPanel /> : (
          <div className="[container:tabs/size] flex min-h-0 flex-1">
            <TabStrip tabs={groups} current={q ? 'all' : tab} />
            <ScrollArea key={layer?.id ?? ''} className="min-h-0 min-w-0 flex-1" data-testid="anim-props" id="props-page" role="tabpanel" aria-labelledby={`props-tab-${tab}`} data-tab={tab}>
              {(layer || sound) && (
                <div className="flex h-8 items-center gap-1.5 pr-2 pl-3.5 text-sm text-fg-muted">
                  {TitleIcon && <TitleIcon size={ICON.sm} className="shrink-0" aria-hidden="true" />}
                  <span className="min-w-0 flex-1 truncate" data-testid="props-subject">{TitleIcon && layer ? layer.name : sound && tab === 'sound' ? t('anim.sounds.one') : doc.name}</span>
                  <Button variant="ghost" size="sm" className="shrink-0" onClick={() => useAnimationUi.getState().select({ layer: null, key: null })} data-testid="anim-back-to-doc">
                    {t('anim.props.backToDocument')}
                  </Button>
                </div>
              )}
              {q ? (
                <InspectorQuery.Provider value={q}>
                  <div className="group/find">
                    {sound ? <SoundSettings doc={doc} resolved={resolved} id={sound} /> : layer && resolvedLayer && <LayerPages doc={doc} layer={layer} resolvedLayer={resolvedLayer} tab="all" />}
                    <DocumentSettings doc={doc} resolved={resolved} tab="all" />
                    <p className="px-3.5 py-3 text-xs text-fg-subtle group-has-[[data-row]]/find:hidden">{t('anim.tabs.noMatch')}</p>
                  </div>
                </InspectorQuery.Provider>
              ) : tab === 'sound' && sound ? (
                <SoundSettings doc={doc} resolved={resolved} id={sound} />
              ) : tab === 'output' ? (
                Output && <Output />
              ) : layer && resolvedLayer && !(DOCUMENT_TABS as readonly string[]).includes(tab) ? (
                <LayerPages doc={doc} layer={layer} resolvedLayer={resolvedLayer} tab={tab} />
              ) : (
                <>
                  {(tab === 'keys' || tab === 'all') && <MultiKeySettings doc={doc} />}
                  {tab !== 'keys' && <DocumentSettings doc={doc} resolved={resolved} tab={tab} />}
                </>
              )}
            </ScrollArea>
          </div>
        )}
      </EditorServicesProvider>
    </section>
  );
}

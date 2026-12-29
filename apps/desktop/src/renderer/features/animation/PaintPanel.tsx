// 画皮肤、纹理时右栏的内容（docs/model-editor.md 1）：工具、颜色、画哪一层或哪张贴图、转动、展开图，和完成 / 取消。
import { Button } from '@allay/ui/components/button';
import { ScrollArea, ToggleGroup, ToggleGroupItem } from '@allay/ui/components/misc';
import { Slider } from '@allay/ui/components/slider';
import { BooleanField, ColorField, EnumField, ScrubNumberField, TextField } from '@allay/ui/editor';
import { ICON } from '@allay/ui/lib/icons';
import { cn } from '@allay/ui/lib/utils';
import { ArrowClockwise, ArrowCounterClockwise, Copy, Cursor, Eraser, Eyedropper, PaintBrush, PaintBucket, Plus, PlusSquare, Trash } from '@phosphor-icons/react';
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { boneBranch, MAX_BONE_NAME, MAX_BONES, MAX_BOX_POSITION, MAX_BOX_SIZE, MAX_BOXES, type Box, type BoxBone, type Vec3 } from '../../../shared/animation/box-model';
import { line, withoutOuter, type Pixel } from '../../../shared/animation/skin-paint';
import { EditorServicesProvider } from '../params/editorServices';
import { DraftStatus } from '../drafts/DraftStatus';
import { Group, Row } from './InspectorFields';
import { trackPointer } from './pointer';
import { addModelBone, addToModel, attachSelected, beginStroke, editModelBone, editSelected, endStroke, finishPaint, leavePaint, paintPixels, patchPaint, redoStroke, removeModelBone, removeSelected, selectModelBone, undoStroke, usePaintSession, type EditedImage, type PaintState, type PaintTool } from './paintSession';

const SHAPE_TOOLS: { tool: PaintTool; icon: typeof PaintBrush }[] = [
  { tool: 'select', icon: Cursor },
  { tool: 'add', icon: PlusSquare },
];
const TOOLS: { tool: PaintTool; icon: typeof PaintBrush }[] = [
  { tool: 'brush', icon: PaintBrush },
  { tool: 'eraser', icon: Eraser },
  { tool: 'fill', icon: PaintBucket },
  { tool: 'pick', icon: Eyedropper },
];

/** 正在画的那张图，摊平了看：和在画面上画落在同一份像素上 */
function ImageMap({ session }: { session: PaintState }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLCanvasElement>(null);
  const { active } = session;
  const { id, width, height, pixels } = session.images[active]!;
  const shown = session.skin && !session.showOuter ? withoutOuter(pixels) : pixels;
  useEffect(() => {
    ref.current?.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(shown), width, height), 0, 0);
  }, [shown, width, height]);
  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || session.saving) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pixel = (ev: { clientX: number; clientY: number }): Pixel => {
      const on = (v: number, from: number, size: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor(((v - from) / size) * n)));
      return [on(ev.clientX, rect.left, rect.width, width), on(ev.clientY, rect.top, rect.height, height)];
    };
    let last = pixel(e);
    const once = session.tool === 'fill' || session.tool === 'pick';
    beginStroke();
    paintPixels(active, [last]);
    trackPointer(
      e,
      {
        move: (ev) => {
          const next = pixel(ev);
          if (once || (next[0] === last[0] && next[1] === last[1])) return;
          paintPixels(active, line(last, next));
          last = next;
        },
        up: endStroke,
      },
      { live: true },
    );
  };
  return (
    <div className="preview-checker-sm overflow-hidden rounded-md">
      <canvas
        ref={ref}
        key={id}
        width={width}
        height={height}
        onPointerDown={onDown}
        aria-label={t(session.skin ? 'anim.skinPaint.map' : 'anim.texturePaint.map')}
        style={{ aspectRatio: `${width} / ${height}` }}
        className="block w-full cursor-crosshair touch-none [image-rendering:pixelated]"
        data-testid="skin-paint-map"
      />
    </div>
  );
}

/** 方块有好几张贴图时的选择：缩略图，名字在提示里 */
function Thumb({ image, on, choose }: { image: EditedImage; on: boolean; choose(): void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { width, height, pixels } = image;
  useEffect(() => {
    ref.current?.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
  }, [pixels, width, height]);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      aria-label={image.label ?? image.id}
      title={image.label ?? image.id}
      onClick={choose}
      className={cn('preview-checker-sm aspect-square overflow-hidden rounded-sm ring-1 focus-visible:outline-2 focus-visible:outline-primary', on ? 'ring-2 ring-primary' : 'ring-border')}
      data-testid="skin-paint-texture"
    >
      <canvas ref={ref} width={width} height={height} className="size-full object-cover object-top [image-rendering:pixelated]" />
    </button>
  );
}

const AXES = ['X', 'Y', 'Z'] as const;
const FIELDS = [
  { key: 'from', min: -MAX_BOX_POSITION, max: MAX_BOX_POSITION, step: 0.5 },
  { key: 'size', min: 1, max: MAX_BOX_SIZE, step: 1 },
  { key: 'rotation', min: -180, max: 180, step: 0.5 },
] as const;

type Field = (typeof FIELDS)[number];
/** 三个轴的数字；拖一次是一步 */
function Triple({ field: { min, max, step, key }, label, testId, value, onChange }: { field: Field; label: string; testId: string; value: Vec3; onChange(v: Vec3): void }) {
  return (
    <Row label={label}>
      <div className="grid grid-cols-3 gap-1">
        {AXES.map((axis, i) => (
          <ScrubNumberField
            key={axis}
            value={value[i]!}
            // 位置的范围很大，按范围拖会跳得太快：不给范围，越界在这里拦
            {...(key === 'from' ? {} : { min, max })}
            step={step}
            lead={axis}
            label={`${label} ${axis}`}
            testId={`${testId}-${axis.toLowerCase()}`}
            onEditStart={beginStroke}
            onChange={(v) => onChange(value.map((old, k) => (k === i ? Math.min(max, Math.max(min, key === 'size' ? Math.round(v) : v)) : old)) as Vec3)}
          />
        ))}
      </div>
    </Row>
  );
}

/** 选中的长方体：位置、大小、旋转、跟着哪块骨骼，复制和删除 */
function BoxFields({ boxes, bones, selected }: { boxes: readonly Box[]; bones: readonly BoxBone[]; selected: number }) {
  const { t } = useTranslation();
  const box = boxes[selected];
  if (!box) return null;
  return (
    <Group
      id="model-box"
      title={t('anim.modelEdit.selected', { name: box.name, n: boxes.length })}
      extra={
        <span className="flex items-center">
          <Button variant="ghost" size="icon-sm" disabled={boxes.length >= MAX_BOXES} onClick={() => addToModel(selected)} aria-label={t('anim.modelEdit.copy')} title={t('anim.modelEdit.copy')} data-testid="model-box-copy">
            <Copy size={ICON.md} />
          </Button>
          <Button variant="ghost" size="icon-sm" disabled={boxes.length < 2} onClick={removeSelected} aria-label={t('anim.modelEdit.remove')} title={t('anim.modelEdit.remove')} data-testid="model-box-remove">
            <Trash size={ICON.md} />
          </Button>
        </span>
      }
    >
      {FIELDS.map((field) => (
        <Triple key={field.key} field={field} label={t(`anim.modelEdit.fields.${field.key}`)} testId={`model-box-${field.key}`} value={box[field.key]} onChange={(v) => editSelected({ [field.key]: v })} />
      ))}
      {bones.length > 0 && (
        <Row label={t('anim.modelEdit.follows')}>
          <EnumField value={String(box.bone)} onChange={(v) => attachSelected(Number(v))} options={[{ value: '-1', label: t('anim.modelEdit.noBone') }, ...bones.map((b, i) => ({ value: String(i), label: b.name }))]} label={t('anim.modelEdit.follows')} testId="model-box-bone" />
        </Row>
      )}
    </Group>
  );
}

/** 骨骼：挑一块，改名字、父级、轴心；给选中的方块加一块，删一块 */
function BoneFields({ bones, selected }: { bones: readonly BoxBone[]; selected: number }) {
  const { t } = useTranslation();
  const bone = bones[selected];
  const below = boneBranch(bones, selected);
  const options = bones.map((b, i) => ({ value: String(i), label: b.name }));
  return (
    <Group
      id="model-bones"
      title={t('anim.modelEdit.bones', { n: bones.length })}
      extra={
        <span className="flex items-center">
          <Button variant="ghost" size="icon-sm" disabled={bones.length >= MAX_BONES} onClick={addModelBone} aria-label={t('anim.modelEdit.addBone')} title={t('anim.modelEdit.addBone')} data-testid="model-bone-add">
            <Plus size={ICON.md} />
          </Button>
          <Button variant="ghost" size="icon-sm" disabled={!bone} onClick={removeModelBone} aria-label={t('anim.modelEdit.removeBone')} title={t('anim.modelEdit.removeBone')} data-testid="model-bone-remove">
            <Trash size={ICON.md} />
          </Button>
        </span>
      }
    >
      {bones.length === 0 && <p className="pb-1.5 text-xs text-fg-subtle">{t('anim.modelEdit.bonesHint')}</p>}
      {bones.length > 1 && (
        <Row label={t('anim.modelEdit.bone')}>
          <EnumField value={String(selected)} onChange={(v) => selectModelBone(Number(v))} options={options} label={t('anim.modelEdit.bone')} testId="model-bone-pick" />
        </Row>
      )}
      {bone && (
        <>
          <Row label={t('anim.modelEdit.boneLabel')}>
            <TextField value={bone.name} onChange={(name) => editModelBone({ name })} maxLength={MAX_BONE_NAME - 4} label={t('anim.modelEdit.boneLabel')} testId="model-bone-name" />
          </Row>
          {bones.length > 1 && (
            <Row label={t('anim.modelEdit.boneParent')}>
              <EnumField value={String(bone.parent)} onChange={(v) => editModelBone({ parent: Number(v) })} options={[{ value: '-1', label: t('anim.modelEdit.noBone') }, ...options.filter((_, i) => !below.has(i))]} label={t('anim.modelEdit.boneParent')} testId="model-bone-parent" />
            </Row>
          )}
          <Triple field={FIELDS[0]} label={t('anim.modelEdit.pivot')} testId="model-bone-pivot" value={bone.origin} onChange={(origin) => editModelBone({ origin })} />
        </>
      )}
    </Group>
  );
}

export function PaintPanel() {
  const { t } = useTranslation();
  const session = usePaintSession((s) => s.session);
  if (!session) return null;
  const { model } = session;
  const words = session.skin ? 'anim.skinPaint' : model ? 'anim.modelEdit' : 'anim.texturePaint';
  const shaping = session.tool === 'select' || session.tool === 'add';
  const tools = model?.shape ? [...SHAPE_TOOLS, ...TOOLS] : TOOLS;
  const toolLabel = (tool: PaintTool) => t(tool === 'select' || tool === 'add' ? `anim.modelEdit.tools.${tool}` : `anim.skinPaint.tools.${tool !== 'eraser' || session.skin ? tool : model?.shape ? 'boxEraser' : 'textureEraser'}`);
  const draws = session.tool === 'brush' || session.tool === 'eraser';
  return (
    <EditorServicesProvider>
      <div className="flex min-h-0 flex-1 flex-col" data-testid="skin-paint-panel">
        <ScrollArea className="min-h-0 flex-1">
          <p className="px-3.5 pb-2 text-xs text-fg-subtle">{t(model && !model.shape ? 'anim.modelEdit.paintOnly' : `${words}.hint`)}</p>
          <Group
            id="skin-paint"
            title={t(`${words}.title`)}
            extra={
              <span className="flex items-center">
                <Button variant="ghost" size="icon-sm" disabled={session.undo.length === 0} onClick={undoStroke} aria-label={t('anim.skinPaint.undo')} title={t('anim.skinPaint.undo')} data-testid="skin-paint-undo">
                  <ArrowCounterClockwise size={ICON.md} />
                </Button>
                <Button variant="ghost" size="icon-sm" disabled={session.redo.length === 0} onClick={redoStroke} aria-label={t('anim.skinPaint.redo')} title={t('anim.skinPaint.redo')} data-testid="skin-paint-redo">
                  <ArrowClockwise size={ICON.md} />
                </Button>
              </span>
            }
          >
            <Row label={t('anim.skinPaint.tool')}>
              <ToggleGroup value={[session.tool]} onValueChange={(v) => v[0] && patchPaint({ tool: v[0] as PaintTool })} aria-label={t('anim.skinPaint.tool')} className="w-full">
                {tools.map(({ tool, icon: Icon }) => (
                  <ToggleGroupItem key={tool} value={tool} aria-label={toolLabel(tool)} title={toolLabel(tool)} data-testid={`skin-paint-${tool}`}>
                    <Icon />
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Row>
            {!shaping && (
              <Row label={t('anim.props.color')}>
                <ColorField value={session.color} onChange={(color) => patchPaint({ color })} label={t('anim.props.color')} palette="dye" testId="skin-paint-color" />
              </Row>
            )}
            {draws && (
              <Row label={t('anim.skinPaint.size')}>
                <EnumField value={String(session.size)} onChange={(v) => patchPaint({ size: Number(v) })} options={['1', '2', '3', '4'].map((value) => ({ value, label: value }))} label={t('anim.skinPaint.size')} testId="skin-paint-size" />
              </Row>
            )}
            {session.skin && <><Row label={t('anim.skinPaint.layer')}>
              <EnumField
                value={session.outer ? 'outer' : 'body'}
                onChange={(v) => patchPaint({ outer: v === 'outer', ...(v === 'outer' ? { showOuter: true } : {}) })}
                options={['body', 'outer'].map((value) => ({ value, label: t(`anim.skinPaint.layers.${value}`) }))}
                label={t('anim.skinPaint.layer')}
                testId="skin-paint-layer"
              />
            </Row>
            <Row label={t('anim.skinPaint.showOuter')}>
              <BooleanField value={session.showOuter} onChange={(showOuter) => patchPaint({ showOuter })} label={t('anim.skinPaint.showOuter')} testId="skin-paint-show-outer" />
            </Row></>}
            <Row label={t('anim.skinPaint.turn')}>
              <Slider value={session.yaw} min={-180} max={180} step={1} onValueChange={(yaw) => patchPaint({ yaw })} thumbLabel={t('anim.skinPaint.turn')} data-testid="skin-paint-turn" />
            </Row>
            {session.sharers.length > 1 && (
              <Row label={t('anim.skinPaint.all', { n: session.sharers.length })}>
                <BooleanField value={session.all} onChange={(all) => patchPaint({ all })} label={t('anim.skinPaint.all', { n: session.sharers.length })} testId="skin-paint-all" />
              </Row>
            )}
            {session.images.length > 1 && (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(2.5rem,1fr))] gap-1.5 pb-1.5" role="radiogroup" aria-label={t('anim.texturePaint.textures')}>
                {session.images.map((image, i) => (
                  <Thumb key={image.id} image={image} on={i === session.active} choose={() => patchPaint({ active: i })} />
                ))}
              </div>
            )}
            {!shaping && <ImageMap session={session} />}
          </Group>
          {shaping && model?.shape && <><BoxFields boxes={model.shape.boxes} bones={model.shape.bones} selected={model.selected} /><BoneFields bones={model.shape.bones} selected={model.bone} /></>}
        </ScrollArea>
        <DraftStatus slot="paint" />
        <div className="flex shrink-0 items-center gap-2 border-t border-border p-3.5">
          <span className="min-w-0 flex-1 text-xs text-fg-subtle">{t(`${words}.saveHint`)}</span>
          <Button variant="ghost" disabled={session.saving} onClick={() => void leavePaint()} data-testid="skin-paint-cancel">
            {t('anim.menu.cancel')}
          </Button>
          <Button disabled={session.saving} onClick={() => void finishPaint()} data-testid="skin-paint-done">
            {t('anim.skinPaint.done')}
          </Button>
        </div>
      </div>
    </EditorServicesProvider>
  );
}

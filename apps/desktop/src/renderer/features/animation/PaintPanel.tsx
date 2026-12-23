// 画皮肤、纹理时右栏的内容（docs/model-editor.md 1）：工具、颜色、画哪一层或哪张贴图、转动、展开图，和完成 / 取消。
import { Button } from '@allay/ui/components/button';
import { ScrollArea, ToggleGroup, ToggleGroupItem } from '@allay/ui/components/misc';
import { Slider } from '@allay/ui/components/slider';
import { BooleanField, ColorField, EnumField } from '@allay/ui/editor';
import { ICON } from '@allay/ui/lib/icons';
import { cn } from '@allay/ui/lib/utils';
import { ArrowClockwise, ArrowCounterClockwise, Eraser, Eyedropper, PaintBrush, PaintBucket } from '@phosphor-icons/react';
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { line, withoutOuter, type Pixel, type SkinTool } from '../../../shared/animation/skin-paint';
import { EditorServicesProvider } from '../params/editorServices';
import { Group, Row } from './InspectorFields';
import { trackPointer } from './pointer';
import { beginStroke, cancelPaint, endStroke, finishPaint, paintPixels, patchPaint, redoStroke, undoStroke, usePaintSession, type EditedImage, type PaintState } from './paintSession';

const TOOLS: { tool: SkinTool; icon: typeof PaintBrush }[] = [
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
      aria-label={image.id}
      title={image.id}
      onClick={choose}
      className={cn('preview-checker-sm aspect-square overflow-hidden rounded-sm ring-1 focus-visible:outline-2 focus-visible:outline-primary', on ? 'ring-2 ring-primary' : 'ring-border')}
      data-testid="skin-paint-texture"
    >
      <canvas ref={ref} width={width} height={height} className="size-full object-cover object-top [image-rendering:pixelated]" />
    </button>
  );
}

export function PaintPanel() {
  const { t } = useTranslation();
  const session = usePaintSession((s) => s.session);
  if (!session) return null;
  const words = session.skin ? 'anim.skinPaint' : 'anim.texturePaint';
  const draws = session.tool === 'brush' || session.tool === 'eraser';
  return (
    <EditorServicesProvider>
      <div className="flex min-h-0 flex-1 flex-col" data-testid="skin-paint-panel">
        <ScrollArea className="min-h-0 flex-1">
          <p className="px-3.5 pb-2 text-xs text-fg-subtle">{t(`${words}.hint`)}</p>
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
              <ToggleGroup value={[session.tool]} onValueChange={(v) => v[0] && patchPaint({ tool: v[0] as SkinTool })} aria-label={t('anim.skinPaint.tool')} className="w-full">
                {TOOLS.map(({ tool, icon: Icon }) => (
                  <ToggleGroupItem key={tool} value={tool} aria-label={t(`anim.skinPaint.tools.${tool === 'eraser' && !session.skin ? 'textureEraser' : tool}`)} title={t(`anim.skinPaint.tools.${tool === 'eraser' && !session.skin ? 'textureEraser' : tool}`)} data-testid={`skin-paint-${tool}`}>
                    <Icon />
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Row>
            <Row label={t('anim.props.color')}>
              <ColorField value={session.color} onChange={(color) => patchPaint({ color })} label={t('anim.props.color')} palette="dye" testId="skin-paint-color" />
            </Row>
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
            <ImageMap session={session} />
          </Group>
        </ScrollArea>
        <div className="flex shrink-0 items-center gap-2 border-t border-border p-3.5">
          <span className="min-w-0 flex-1 text-xs text-fg-subtle">{t(`${words}.saveHint`)}</span>
          <Button variant="ghost" disabled={session.saving} onClick={cancelPaint} data-testid="skin-paint-cancel">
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

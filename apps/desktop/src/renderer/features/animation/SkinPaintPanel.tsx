// 画皮肤时右栏的内容（docs/model-editor.md 1）：工具、颜色、画哪一层、转身、展开图，和完成 / 取消。
import { Button } from '@allay/ui/components/button';
import { ScrollArea, ToggleGroup, ToggleGroupItem } from '@allay/ui/components/misc';
import { Slider } from '@allay/ui/components/slider';
import { BooleanField, ColorField, EnumField } from '@allay/ui/editor';
import { ICON } from '@allay/ui/lib/icons';
import { ArrowClockwise, ArrowCounterClockwise, Eraser, Eyedropper, PaintBrush, PaintBucket } from '@phosphor-icons/react';
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { line, SKIN_SIZE, withoutOuter, type Pixel, type SkinTool } from '../../../shared/animation/skin-paint';
import { EditorServicesProvider } from '../params/editorServices';
import { Group, Row } from './InspectorFields';
import { trackPointer } from './pointer';
import { beginStroke, cancelSkinPaint, endStroke, finishSkinPaint, paintPixels, patchSkinPaint, redoStroke, undoStroke, useSkinPaint, type SkinSession } from './skinPaint';

const TOOLS: { tool: SkinTool; icon: typeof PaintBrush }[] = [
  { tool: 'brush', icon: PaintBrush },
  { tool: 'eraser', icon: Eraser },
  { tool: 'fill', icon: PaintBucket },
  { tool: 'pick', icon: Eyedropper },
];

/** 皮肤的展开图：和在身上画落在同一份像素上 */
function SkinMap({ session }: { session: SkinSession }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLCanvasElement>(null);
  const shown = session.showOuter ? session.pixels : withoutOuter(session.pixels);
  useEffect(() => {
    ref.current?.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(shown), SKIN_SIZE, SKIN_SIZE), 0, 0);
  }, [shown]);
  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || session.saving) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pixel = (ev: { clientX: number; clientY: number }): Pixel => {
      const on = (v: number, from: number, size: number) => Math.min(SKIN_SIZE - 1, Math.max(0, Math.floor(((v - from) / size) * SKIN_SIZE)));
      return [on(ev.clientX, rect.left, rect.width), on(ev.clientY, rect.top, rect.height)];
    };
    let last = pixel(e);
    const once = session.tool === 'fill' || session.tool === 'pick';
    beginStroke();
    paintPixels([last]);
    trackPointer(
      e,
      {
        move: (ev) => {
          const next = pixel(ev);
          if (once || (next[0] === last[0] && next[1] === last[1])) return;
          paintPixels(line(last, next));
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
        width={SKIN_SIZE}
        height={SKIN_SIZE}
        onPointerDown={onDown}
        aria-label={t('anim.skinPaint.map')}
        className="block aspect-square w-full cursor-crosshair touch-none [image-rendering:pixelated]"
        data-testid="skin-paint-map"
      />
    </div>
  );
}

export function SkinPaintPanel() {
  const { t } = useTranslation();
  const session = useSkinPaint((s) => s.session);
  if (!session) return null;
  const draws = session.tool === 'brush' || session.tool === 'eraser';
  return (
    <EditorServicesProvider>
      <div className="flex min-h-0 flex-1 flex-col" data-testid="skin-paint-panel">
        <ScrollArea className="min-h-0 flex-1">
          <p className="px-3.5 pb-2 text-xs text-fg-subtle">{t('anim.skinPaint.hint')}</p>
          <Group
            id="skin-paint"
            title={t('anim.skinPaint.title')}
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
              <ToggleGroup value={[session.tool]} onValueChange={(v) => v[0] && patchSkinPaint({ tool: v[0] as SkinTool })} aria-label={t('anim.skinPaint.tool')} className="w-full">
                {TOOLS.map(({ tool, icon: Icon }) => (
                  <ToggleGroupItem key={tool} value={tool} aria-label={t(`anim.skinPaint.tools.${tool}`)} title={t(`anim.skinPaint.tools.${tool}`)} data-testid={`skin-paint-${tool}`}>
                    <Icon />
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Row>
            <Row label={t('anim.props.color')}>
              <ColorField value={session.color} onChange={(color) => patchSkinPaint({ color })} label={t('anim.props.color')} palette="dye" testId="skin-paint-color" />
            </Row>
            {draws && (
              <Row label={t('anim.skinPaint.size')}>
                <EnumField value={String(session.size)} onChange={(v) => patchSkinPaint({ size: Number(v) })} options={['1', '2', '3', '4'].map((value) => ({ value, label: value }))} label={t('anim.skinPaint.size')} testId="skin-paint-size" />
              </Row>
            )}
            <Row label={t('anim.skinPaint.layer')}>
              <EnumField
                value={session.outer ? 'outer' : 'body'}
                onChange={(v) => patchSkinPaint({ outer: v === 'outer', ...(v === 'outer' ? { showOuter: true } : {}) })}
                options={['body', 'outer'].map((value) => ({ value, label: t(`anim.skinPaint.layers.${value}`) }))}
                label={t('anim.skinPaint.layer')}
                testId="skin-paint-layer"
              />
            </Row>
            <Row label={t('anim.skinPaint.showOuter')}>
              <BooleanField value={session.showOuter} onChange={(showOuter) => patchSkinPaint({ showOuter })} label={t('anim.skinPaint.showOuter')} testId="skin-paint-show-outer" />
            </Row>
            <Row label={t('anim.skinPaint.turn')}>
              <Slider value={session.yaw} min={-180} max={180} step={1} onValueChange={(yaw) => patchSkinPaint({ yaw })} thumbLabel={t('anim.skinPaint.turn')} data-testid="skin-paint-turn" />
            </Row>
            {session.sharers.length > 1 && (
              <Row label={t('anim.skinPaint.all', { n: session.sharers.length })}>
                <BooleanField value={session.all} onChange={(all) => patchSkinPaint({ all })} label={t('anim.skinPaint.all', { n: session.sharers.length })} testId="skin-paint-all" />
              </Row>
            )}
            <SkinMap session={session} />
          </Group>
        </ScrollArea>
        <div className="flex shrink-0 items-center gap-2 border-t border-border p-3.5">
          <span className="min-w-0 flex-1 text-xs text-fg-subtle">{t('anim.skinPaint.saveHint')}</span>
          <Button variant="ghost" disabled={session.saving} onClick={cancelSkinPaint} data-testid="skin-paint-cancel">
            {t('anim.menu.cancel')}
          </Button>
          <Button disabled={session.saving} onClick={() => void finishSkinPaint()} data-testid="skin-paint-done">
            {t('anim.skinPaint.done')}
          </Button>
        </div>
      </div>
    </EditorServicesProvider>
  );
}

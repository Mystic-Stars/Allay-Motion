// 对照图只属于当前窗口的这份封面。文件引用不进工程，图片和分隔线也不交给引擎。
import { Button } from '@allay/ui/components/button';
import { Popover, PopoverContent, PopoverTrigger } from '@allay/ui/components/popover';
import { Slider } from '@allay/ui/components/slider';
import { ICON } from '@allay/ui/lib/icons';
import { ArrowsHorizontal, CaretDown, Images, X } from '@phosphor-icons/react';
import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { create } from 'zustand';
import { notify } from '../../stores/noticeStore';
import { useProjectStore } from '../../stores/projectStore';
import { useFrameBox } from '../animation/StageOverlay';

interface Reference {
  picture: { name: string; url: string } | null;
  loading: boolean;
  split: number;
  opacity: number;
}

const initial: Reference = { picture: null, loading: false, split: 50, opacity: 100 };
const useReference = create<Reference>(() => initial);
let request = 0;

function clearReference() {
  request++;
  const { picture } = useReference.getState();
  if (picture) URL.revokeObjectURL(picture.url);
  useReference.setState(initial);
}

async function pickReference(errorMessage: string) {
  const project = useProjectStore.getState();
  if (!project.template?.animation?.doc.cover || useReference.getState().loading) return;
  const id = ++request;
  const current = () => id === request && useProjectStore.getState().epoch === project.epoch;
  useReference.setState({ loading: true });
  let url: string | undefined;
  try {
    const picked = await window.allay.files.pickImage();
    if (!picked || !current()) return;
    const bytes = await window.allay.files.read(picked.ref);
    if (!bytes || !current()) return;
    url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>]));
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!current()) return;
    const old = useReference.getState().picture;
    useReference.setState({ picture: { name: picked.name, url } });
    url = undefined;
    if (old) URL.revokeObjectURL(old.url);
  } catch {
    if (current()) notify('error', errorMessage);
  } finally {
    if (url) URL.revokeObjectURL(url);
    if (current()) useReference.setState({ loading: false });
  }
}

/** 第一次直接选图，再点按钮调节。关闭始终只需一步。 */
export function CoverReferenceButton() {
  const { t } = useTranslation();
  const cover = useProjectStore((s) => !!s.template?.animation?.doc.cover);
  const { picture, loading, split, opacity } = useReference();
  if (!cover) return null;
  const pick = () => void pickReference(t('cover.reference.failed'));
  const title = t('cover.reference.title');
  if (!picture) return (
    <Button variant="ghost" size="sm" data-testid="cover-reference-button" title={t('cover.reference.choose')} disabled={loading} onClick={pick}>
      <Images size={ICON.sm} />{title}
    </Button>
  );
  return (
    <div className="flex shrink-0 items-center">
      <Popover>
        <PopoverTrigger render={<Button variant="ghost" size="sm" className="text-primary-text" data-testid="cover-reference-button" />}>
          <Images size={ICON.sm} />{title}<CaretDown size={ICON.xs} />
        </PopoverTrigger>
        <PopoverContent align="start" className="flex w-64 flex-col gap-2" data-testid="cover-reference-controls">
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate font-semibold" title={picture.name}>{picture.name}</span>
            <Button variant="secondary" size="sm" disabled={loading} onClick={pick} data-testid="cover-reference-replace">{t('cover.reference.replace')}</Button>
          </div>
          {(['opacity', 'split'] as const).map((key) => {
            const value = key === 'split' ? split : opacity;
            const label = t(`cover.reference.${key}`);
            return (
              <div key={key} className="grid grid-cols-[4em_1fr_4.5ch] items-center gap-3 text-xs text-fg-muted">
                <span>{label}</span>
                <Slider thumbLabel={label} min={0} max={100} value={value} data-testid={`cover-reference-${key}`}
                  onValueChange={(v) => useReference.setState({ [key]: v })} />
                <span className="num text-right">{value}%</span>
              </div>
            );
          })}
          <p className="text-xs leading-relaxed text-fg-subtle">{t('cover.reference.hint')}</p>
        </PopoverContent>
      </Popover>
      <Button variant="ghost" size="icon-sm" aria-label={t('cover.reference.close')} title={t('cover.reference.close')} data-testid="cover-reference-close" onClick={clearReference}>
        <X size={ICON.sm} />
      </Button>
    </div>
  );
}

export function CoverReference({ failed }: { failed: boolean }) {
  const epoch = useProjectStore((s) => s.epoch);
  const picture = useReference((s) => s.picture);
  useLayoutEffect(() => clearReference, [epoch]);
  return picture && !failed ? <Comparison url={picture.url} /> : null;
}

function Comparison({ url }: { url: string }) {
  const { t } = useTranslation();
  const host = useRef<HTMLDivElement>(null);
  const box = useFrameBox(host);
  const { split, opacity } = useReference();
  const move = (value: number) => useReference.setState({ split: Math.min(100, Math.max(0, Math.round(value))) });
  const drag = (x: number) => {
    const rect = host.current?.getBoundingClientRect();
    if (rect?.width) move((x - rect.left) * 100 / rect.width);
  };
  return (
    <div ref={host} className="pointer-events-none absolute overflow-hidden" style={box ?? undefined} data-testid="cover-reference">
      {box && <>
        <img src={url} alt="" draggable={false} className="absolute inset-0 size-full bg-viewer object-contain"
          style={{ opacity: opacity / 100, clipPath: `inset(0 ${100 - split}% 0 0)` }} />
        {/* 图像留在选框下，只有分隔线的命中区在画布编辑层之上。 */}
        <div role="slider" tabIndex={0} aria-label={t('cover.reference.split')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={split}
          data-testid="cover-reference-divider" title={t('cover.reference.hint')}
          className="pointer-events-auto absolute inset-y-0 z-[16] flex w-6 -translate-x-1/2 cursor-col-resize touch-none items-center justify-center select-none"
          style={{ left: `${split}%` }}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag(e.clientX);
          }}
          onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) drag(e.clientX); }}
          onDoubleClick={() => move(50)}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 10 : 1;
            if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') move(split - step);
            else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') move(split + step);
            else if (e.key === 'Home') move(0);
            else if (e.key === 'End') move(100);
            else return;
            e.preventDefault();
            e.stopPropagation();
          }}>
          <span className="absolute inset-y-0 w-0.5 bg-primary" />
          <span className="relative grid size-6 place-items-center rounded-md bg-primary text-primary-foreground"><ArrowsHorizontal size={ICON.md} /></span>
        </div>
      </>}
    </div>
  );
}

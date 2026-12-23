// 新建和修改画布共用工程的输出规格。只在确认时提交，取消不会触碰当前工程。
import { useTimeUnits } from './TimeField';
import { MAX_ANIMATION_DURATION } from '../../../shared/animation/schema';
import { frameCount } from '@allay/engine/frames';
import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { Input } from '@allay/ui/components/misc';
import { EnumField } from '@allay/ui/editor';
import { ArrowsLeftRight } from '@phosphor-icons/react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { evenDimension, MAX_DIMENSION, MIN_DIMENSION } from '../../../shared/export';
import { trigger } from '../../app/registry';
import { DEFAULT_OUTPUT, useProjectStore } from '../../stores/projectStore';
import { FPS_OPTIONS, RESOLUTIONS } from '../settings/OutputSettingsForm';

export function CompositionDialog({ creating, onClose }: { creating: boolean; onClose(): void }) {
  const { t } = useTranslation();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[420px]" data-testid="anim-composition">
        <DialogTitle>{t(creating ? 'anim.commands.new' : 'anim.commands.canvas')}</DialogTitle>
        <CompositionForm creating={creating} onCancel={onClose} onSubmit={onClose} />
      </DialogContent>
    </Dialog>
  );
}

/** 名字、类别、画布、时长。对话框和“新建”页（docs/06-ui-design.md 6.17）里是同一份 */
export function CompositionForm({ creating, onCancel, onSubmit }: { creating: boolean; onCancel(): void; onSubmit?(): void }) {
  const { t } = useTranslation();
  const current = useProjectStore((s) => s.output);
  const initial = creating ? DEFAULT_OUTPUT : current;
  // 没改过名字时跟着当前界面语言显示和提交默认名，对话框开着时切换语言也一样
  const [edited, setName] = useState<string | null>(null);
  const name = edited ?? t('anim.defaultName');
  const [category, setCategory] = useState('overlay');
  const [start, setStart] = useState('example');
  const { showFrames, unit } = useTimeUnits();
  const [duration, setDuration] = useState(String(showFrames ? 2 * initial.fps : 2));
  const [fps, setFps] = useState(String(initial.fps));
  const [width, setWidth] = useState(String(initial.width));
  const [height, setHeight] = useState(String(initial.height));
  const [custom, setCustom] = useState(false);
  const preset = RESOLUTIONS.find((r) => r.width === Number(width) && r.height === Number(height));
  const scale = showFrames ? Number(fps) : 1;
  const seconds = Number(duration) / scale;
  const validDuration = seconds >= 0.1 && seconds <= MAX_ANIMATION_DURATION;
  const validSize = [width, height].every((v) => Number.isInteger(Number(v)) && Number(v) >= MIN_DIMENSION && Number(v) <= MAX_DIMENSION);
  const valid = validSize && (!creating || (validDuration && !!name.trim()));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    const output = { width: evenDimension(Number(width)), height: evenDimension(Number(height)), fps: Number(fps) };
    onSubmit?.();
    if (creating) trigger('animNew', { name, output, category, duration: seconds, blank: start === 'blank' });
    else if (output.width !== current.width || output.height !== current.height || output.fps !== current.fps) trigger('animSetCanvas', output);
  };
  const sizeProps = { type: 'number', min: MIN_DIMENSION, max: MAX_DIMENSION, required: true, className: 'num min-w-0' };
  return (
    <form onSubmit={submit} onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); }} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 text-xs text-fg-muted">
      {creating && (
        <>
          <label htmlFor="anim-new-name">{t('anim.props.name')}</label>
          <Input id="anim-new-name" autoFocus required value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <span>{t('anim.props.category')}</span>
          <EnumField label={t('anim.props.category')} value={category} options={['overlay', 'transition', 'title'].map((value) => ({ value, label: t(`gallery.categories.${value}`) }))} onChange={setCategory} />
          <span>{t('anim.composition.start')}</span>
          <EnumField label={t('anim.composition.start')} testId="anim-new-start" value={start} options={['example', 'blank'].map((value) => ({ value, label: t(`anim.composition.${value}`) }))} onChange={setStart} />
        </>
      )}
      <span>{t('output.resolution')}</span>
      <EnumField
        label={t('output.resolution')}
        testId="anim-new-preset"
        value={custom ? 'custom' : (preset?.key ?? 'custom')}
        options={[...RESOLUTIONS.map(({ key }) => ({ value: key, label: t(`output.resolutions.${key}`) })), { value: 'custom', label: t('export.resolutions.custom') }]}
        onChange={(key) => {
          const r = RESOLUTIONS.find((item) => item.key === key);
          setCustom(!r);
          if (r) {
            setWidth(String(r.width));
            setHeight(String(r.height));
          }
        }}
      />
      <span>{t('anim.composition.size')}</span>
      <div className="flex items-center gap-2">
        <Input {...sizeProps} id="anim-new-width" aria-label={t('export.width')} value={width} onChange={(e) => setWidth(e.target.value)} />
        <Button variant="ghost" type="button" size="icon-sm" title={t('anim.composition.swap')} aria-label={t('anim.composition.swap')} data-testid="anim-new-swap" onClick={() => { setWidth(height); setHeight(width); }}>
          <ArrowsLeftRight />
        </Button>
        <Input {...sizeProps} id="anim-new-height" aria-label={t('export.height')} value={height} onChange={(e) => setHeight(e.target.value)} />
      </div>
      {(!validSize || Number(width) % 2 !== 0 || Number(height) % 2 !== 0) ? <p className="col-start-2 text-warning">{t('export.customHint')}</p> : null}
      <span>{t('output.fps')}</span>
      <EnumField label={t('output.fps')} testId="anim-new-fps" value={fps} options={FPS_OPTIONS.map((f) => ({ value: String(f), label: `${f} fps` }))} onChange={setFps} />
      {creating && (
        <>
          <label htmlFor="anim-new-duration">{t('anim.props.duration')}</label>
          <div className="flex items-center gap-2">
            <Input id="anim-new-duration" className="num w-24" type="number" min={0.1 * scale} max={MAX_ANIMATION_DURATION * scale} step="any" required value={duration} onChange={(e) => setDuration(e.target.value)} />
            <span className="num">{unit}</span>
            <span className="num ml-auto" aria-live="polite">{validDuration ? t('anim.composition.frames', { count: frameCount(seconds, Number(fps)) }) : t('anim.composition.durationRange', { min: Number((0.1 * scale).toFixed(3)), max: MAX_ANIMATION_DURATION * scale, unit })}</span>
          </div>
        </>
      )}
      <DialogFooter className="col-span-2">
        <Button variant="ghost" type="button" onClick={onCancel}>{t('anim.menu.cancel')}</Button>
        <Button type="submit" data-testid="anim-composition-apply" disabled={!valid}>{t(creating ? 'anim.composition.create' : 'anim.menu.ok')}</Button>
      </DialogFooter>
    </form>
  );
}

import { Button } from '@allay/ui/components/button';
import { Input } from '@allay/ui/components/misc';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@allay/ui/components/select';
import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import { MAX_BATCH } from '../../../shared/export-queue';
import { frameCount } from '@allay/engine/frames';
import { nearestFrame, workAreaFrames, type ExportRange } from './selection';

export interface RangeDraft {
  kind: string;
  first: string;
  last: string;
}
export interface ShotFrames {
  name: string;
  range: ExportRange;
}
interface Context {
  area: { from: number; to: number } | null;
  fps: number;
  duration: number;
  time: number;
  shots: ShotFrames[];
}

export function resolveRange({ kind, first, last }: RangeDraft, { area, fps, duration, time, shots }: Context): ExportRange | undefined {
  if (kind === 'current') {
    const index = nearestFrame(time, duration, fps);
    return { first: index, last: index };
  }
  if (kind === 'work' && area) return workAreaFrames(area, duration, fps);
  if (kind === 'custom') return { first: first.trim() ? Number(first) : NaN, last: last.trim() ? Number(last) : NaN };
  if (kind.startsWith('shot-')) return shots[Number(kind.slice(5))]?.range;
  return undefined;
}

interface RangeProps {
  value: RangeDraft;
  context: Context;
  onChange(draft: RangeDraft): void;
  onShots?(first: number, last: number): void;
  canAddShots: boolean;
  remaining: number;
  valid: boolean;
}
export function ExportRanges({ value, context, onChange, onShots, canAddShots, remaining, valid }: RangeProps) {
  const { t } = useTranslation();
  const { duration, fps, shots, area } = context;
  const [bounds, setBounds] = useState({ from: '1', to: '' });
  const batch = shots.length > remaining;
  const startShot = batch ? Number(bounds.from) : 1;
  const endShot = batch ? Number(bounds.to || Math.min(shots.length, startShot + remaining - 1)) : shots.length;
  const count = endShot - startShot + 1;
  const canSplit = Number.isInteger(startShot) && Number.isInteger(endShot) && startShot > 0 && endShot <= shots.length && count > 0 && count <= remaining;
  const last = frameCount(duration, fps) - 1;
  const choices = [
    { id: 'all', label: t('delivery.range.all') },
    ...(area ? [{ id: 'work', label: t('delivery.range.work') }] : []),
    { id: 'current', label: t('delivery.range.current') },
    { id: 'custom', label: t('delivery.range.custom') },
    ...shots.map((shot, i) => ({ id: 'shot-' + i, label: t('delivery.range.shot', { n: i + 1, name: shot.name }) })),
  ];
  const selected = resolveRange(value, context);
  const hint = valid && selected ? t(selected.first === selected.last ? 'delivery.range.one' : 'delivery.range.hint', selected) : null;
  const update = (kind: string | null) => {
    if (!kind) return;
    if (kind === 'custom') onChange({ kind, first: String(selected?.first ?? 0), last: String(selected?.last ?? last) });
    else onChange({ ...value, kind });
  };
  return (
    <>
      <Select value={value.kind} onValueChange={update}>
        <SelectTrigger aria-label={t('delivery.range.label')} className="w-full" data-testid="export-range">
          <SelectValue>{choices.find((v) => v.id === value.kind)?.label ?? t('delivery.range.invalidChoice')}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {choices.map(({ id, label }) => <SelectItem key={id} value={id} data-testid={'export-range-' + id}>{label}</SelectItem>)}
        </SelectContent>
      </Select>
      {value.kind === 'custom' && (
        <div className="flex items-center gap-2">
          {(['first', 'last'] as const).map((key) => (
            <label key={key} className="flex min-w-0 flex-1 items-center gap-1 text-xs text-fg-muted">
              <span className="shrink-0">{t(`delivery.range.${key}`)}</span>
              <Input type="number" inputMode="numeric" min={0} max={last} step={1} className="num min-w-0" data-testid={'export-range-' + key}
                value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })} />
            </label>
          ))}
        </div>
      )}
      {hint && <span className="num text-xs text-fg-subtle" data-testid="export-range-hint">{hint}</span>}
      {!valid && <span role="alert" className="text-xs text-danger" data-testid="export-range-invalid">{t('delivery.range.invalid', { last })}</span>}
      {onShots && shots.length > 0 && batch && (
        <>
          <p className="text-xs text-fg-subtle">{t('delivery.range.capacity', { n: MAX_BATCH, left: remaining })}</p>
          {remaining > 0 && <div className="flex items-center gap-2">
            {(['from', 'to'] as const).map((field) => (
              <label key={field} className="flex min-w-0 flex-1 items-center gap-1 text-xs text-fg-muted">
                <span className="shrink-0">{t(`delivery.range.${field}`)}</span>
                <Input type="number" inputMode="numeric" min={1} max={shots.length} step={1} className="num min-w-0" data-testid={'export-shot-' + field}
                  value={bounds[field]} placeholder={field === 'to' ? String(endShot) : undefined}
                  onChange={(e) => setBounds({ ...bounds, [field]: e.target.value })} />
              </label>
            ))}
          </div>}
        </>
      )}
      {onShots && shots.length > 0 && remaining > 0 && (
        <Button variant="secondary" disabled={!canAddShots || !canSplit} onClick={() => onShots(startShot - 1, endShot)} data-testid="export-add-shots">
          {canSplit ? t('delivery.range.addShots', { count: count }) : t('delivery.range.outOfBounds')}
        </Button>
      )}
    </>
  );
}

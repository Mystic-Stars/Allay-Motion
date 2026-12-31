// 选构图时先看实际画幅，确认新建才切换工程。
import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { Input } from '@allay/ui/components/misc';
import { EnumField } from '@allay/ui/editor';
import { ICON } from '@allay/ui/lib/icons';
import { CaretRight, Sparkle } from '@phosphor-icons/react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_COVER_SIZE } from '../../../shared/cover';
import { DEFAULT_COVER_ID, type CoverLayoutId } from '../../../shared/animation/cover-layouts';
import { trigger } from '../../app/registry';
import { useResourceStore } from '../../stores/resourceStore';
import { CoverBrowser, LayoutImage } from './CoverTemplates';
import { coverVanilla } from './layout-preview';
import { CoverSizeFields, validCoverSize } from './SizeFields';

export function NewCoverDialog({ onClose }: { onClose(): void }) {
  const { t } = useTranslation();
  const [edited, setName] = useState<string | null>(null);
  const name = edited ?? t('cover.defaultName');
  const [start, setStart] = useState('example');
  const [layout, setLayout] = useState<CoverLayoutId>(DEFAULT_COVER_ID);
  const [width, setWidth] = useState(String(DEFAULT_COVER_SIZE.width));
  const [height, setHeight] = useState(String(DEFAULT_COVER_SIZE.height));
  const sizeValid = validCoverSize(width, height);
  const size = sizeValid ? { width: Number(width), height: Number(height) } : DEFAULT_COVER_SIZE;
  const vanilla = useResourceStore((s) => coverVanilla(s.state));
  const loading = start !== 'blank' && vanilla === null;
  const valid = sizeValid && !!name.trim() && !loading;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    onClose();
    trigger('coverNew', { name: name.trim(), ...size, blank: start === 'blank', layout });
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[900px]" data-testid="cover-new" closeLabel={t('anim.menu.cancel')} onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); }}>
        <DialogTitle>{t('cover.commands.new')}</DialogTitle>
        <button type="button" data-testid="cover-new-cinematic" onClick={() => trigger('coverCinematicDialog')}
          className="flex shrink-0 items-center gap-2 rounded-lg bg-well px-3 py-2 text-left text-xs hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
          <Sparkle size={ICON.md} className="shrink-0 text-primary-text" aria-hidden />
          <span className="font-semibold text-foreground">{t('cover.cinematic.title')}</span>
          <span className="min-w-0 truncate text-fg-muted">{t('cover.cinematic.hint')}</span>
          <CaretRight size={ICON.sm} className="ml-auto shrink-0 text-fg-subtle" aria-hidden />
        </button>
        <div className="flex h-[490px] min-h-0 gap-5">
          <CoverBrowser {...size} selected={start === 'blank' ? undefined : layout} dialog onChoose={(id) => { setLayout(id); setStart('example'); }} />
          <form onSubmit={submit} className="flex w-[344px] flex-col gap-3 overflow-y-auto">
            <div className="aspect-video shrink-0 overflow-hidden rounded-md bg-well">
              {start === 'blank' ? <div className="preview-checker-sm size-full" /> : <LayoutImage id={layout} {...size} large />}
            </div>
            <div className="font-semibold">{t(start === 'blank' ? 'cover.start.blank' : `cover.library.names.${layout}`)}</div>
            <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 text-xs text-fg-muted">
              <span>{t('anim.composition.start')}</span>
              <EnumField label={t('anim.composition.start')} testId="cover-new-start" value={start} options={['example', 'blank'].map((value) => ({ value, label: t(`cover.start.${value}`) }))} onChange={setStart} />
              <label htmlFor="cover-new-name">{t('anim.props.name')}</label>
              <Input id="cover-new-name" autoFocus required value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
              <CoverSizeFields idPrefix="cover-new" width={width} height={height} onChange={(w, h) => { setWidth(w); setHeight(h); }} />
            </div>
            <p className="text-xs text-fg-subtle">{t(loading ? 'cover.library.loading' : start !== 'blank' && !vanilla ? 'cover.library.offline' : 'cover.newHint')}</p>
            <DialogFooter className="mt-auto">
              <Button variant="ghost" type="button" onClick={onClose}>{t('anim.menu.cancel')}</Button>
              <Button type="submit" data-testid="cover-new-create" disabled={!valid}>{t('cover.create')}</Button>
            </DialogFooter>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}

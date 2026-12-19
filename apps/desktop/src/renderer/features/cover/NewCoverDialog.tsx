// 新建封面（docs/cover-maker.md 2）：名字、尺寸预设、起点（示例 / 空白）。只在确认时提交。
import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { Input } from '@allay/ui/components/misc';
import { EnumField } from '@allay/ui/editor';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_COVER_SIZE } from '../../../shared/cover';
import { trigger } from '../../app/registry';
import { CoverSizeFields, validCoverSize } from './SizeFields';

export function NewCoverDialog({ onClose }: { onClose(): void }) {
  const { t } = useTranslation();
  const [edited, setName] = useState<string | null>(null);
  const name = edited ?? t('cover.defaultName');
  const [start, setStart] = useState('example');
  const [width, setWidth] = useState(String(DEFAULT_COVER_SIZE.width));
  const [height, setHeight] = useState(String(DEFAULT_COVER_SIZE.height));
  const valid = validCoverSize(width, height) && !!name.trim();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    onClose();
    trigger('coverNew', { name: name.trim(), width: Number(width), height: Number(height), blank: start === 'blank' });
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[420px]" data-testid="cover-new">
        <DialogTitle>{t('cover.commands.new')}</DialogTitle>
        <form onSubmit={submit} onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); }} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 text-xs text-fg-muted">
          <label htmlFor="cover-new-name">{t('anim.props.name')}</label>
          <Input id="cover-new-name" autoFocus required value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <CoverSizeFields idPrefix="cover-new" width={width} height={height} onChange={(w, h) => { setWidth(w); setHeight(h); }} />
          <span>{t('anim.composition.start')}</span>
          <EnumField label={t('anim.composition.start')} testId="cover-new-start" value={start} options={['example', 'blank'].map((value) => ({ value, label: t(`cover.start.${value}`) }))} onChange={setStart} />
          <p className="col-span-2 text-fg-subtle">{t('cover.newHint')}</p>
          <DialogFooter className="col-span-2">
            <Button variant="ghost" type="button" onClick={onClose}>{t('anim.menu.cancel')}</Button>
            <Button type="submit" data-testid="cover-new-create" disabled={!valid}>{t('anim.composition.create')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// 存动作、改动作、删动作的对话框（docs/animation-editor.md 6.22.1），检查器和片段库共用。
import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { Input } from '@allay/ui/components/misc';
import { EnumField } from '@allay/ui/editor';
import i18next from 'i18next';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { ImportMotionsResult, MotionEntry } from '../../../shared/motions';
import type { KeyRef } from '../../../shared/animation/edit';
import { trigger } from '../../app/registry';
import { notify } from '../../stores/noticeStore';
import { motionCategories, removeMotion, updateMotion, useMotionLibrary } from './motionLibrary';

export type MotionEdit =
  /** 存角色的关键帧：进工程还是进动作库由用户选 */
  | { kind: 'keys'; layer: string; keys?: readonly KeyRef[] }
  /** 工程里的片段存进动作库 */
  | { kind: 'save'; clip: string; name: string }
  | { kind: 'edit'; motion: MotionEntry }
  | { kind: 'remove'; motion: MotionEntry };

export function MotionDialog({ edit, onClose }: { edit: MotionEdit; onClose(): void }) {
  const { t } = useTranslation();
  const categories = motionCategories(useMotionLibrary((s) => s.list)).filter(Boolean);
  const [name, setName] = useState(edit.kind === 'edit' ? edit.motion.name : edit.kind === 'save' ? edit.name : '');
  const [category, setCategory] = useState(edit.kind === 'edit' ? edit.motion.category : '');
  const [to, setTo] = useState('project');
  const library = edit.kind !== 'keys' || to === 'library';
  const close = (open: boolean) => !open && onClose();
  if (edit.kind === 'remove') {
    return (
      <Dialog open onOpenChange={close}>
        <DialogContent className="w-80" data-testid="motion-remove-dialog">
          <DialogTitle>{t('anim.motions.removeTitle', { name: edit.motion.name })}</DialogTitle>
          <DialogDescription>{t('anim.motions.removeHint')}</DialogDescription>
          <DialogFooter>
            <Button variant="ghost" onClick={onClose}>{t('anim.menu.cancel')}</Button>
            <Button variant="destructive" data-testid="motion-remove-confirm" onClick={() => {
              onClose();
              void removeMotion(edit.motion.id).then((done) => !done && notify('error', t('anim.motions.errors.write-failed')));
            }}>{t('anim.motions.remove')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const title = name.trim();
    if (!title) return;
    if (edit.kind === 'edit') void updateMotion(edit.motion.id, { name: title, category: category.trim() }).then((r) => !r?.ok && notify('error', t(`anim.motions.errors.${r?.error ?? 'write-failed'}`)));
    else if (edit.kind === 'save') trigger('animSaveMotion', { clip: edit.clip, name: title, category: category.trim() });
    else if (library) trigger('animSaveMotion', { layer: edit.layer, name: title, category: category.trim(), ...(edit.keys && { keys: edit.keys }) });
    else trigger('animSaveClip', { layer: edit.layer, name: title, ...(edit.keys && { keys: edit.keys }) });
    onClose();
  };
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="w-80" data-testid="anim-clip-dialog">
        <DialogTitle>{t(edit.kind === 'edit' ? 'anim.motions.edit' : edit.kind === 'save' ? 'anim.motions.save' : 'anim.clips.save')}</DialogTitle>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <Input autoFocus value={name} maxLength={60} aria-label={t('anim.clips.name')} placeholder={t('anim.clips.name')} data-testid="motion-name" onChange={(e) => setName(e.currentTarget.value)} />
          {edit.kind === 'keys' && <EnumField value={to} label={t('anim.motions.to')} testId="motion-to" options={[{ value: 'project', label: t('anim.motions.toProject') }, { value: 'library', label: t('anim.motions.toLibrary') }]} onChange={setTo} />}
          {library && (
            <div className="flex flex-col gap-1.5">
              <Input value={category} maxLength={30} aria-label={t('anim.motions.category')} placeholder={t('anim.motions.categoryHint')} data-testid="motion-category" onChange={(e) => setCategory(e.currentTarget.value)} />
              {categories.length > 0 && (
                <div className="flex max-h-20 flex-wrap gap-1 overflow-y-auto">
                  {categories.map((c) => <Button key={c} type="button" size="sm" variant="secondary" aria-pressed={c === category.trim()} onClick={() => setCategory(c)}>{c}</Button>)}
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>{t('anim.menu.cancel')}</Button>
            <Button type="submit" disabled={!name.trim()}>{t('anim.menu.ok')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** 导出成一个文件；取消时不说话 */
export async function exportMotions(ids: readonly string[]): Promise<void> {
  const r = await window.allay.motions.exportFile(ids).catch(() => null);
  if (!r) notify('error', i18next.t('anim.motions.errors.write-failed'));
  else if (!r.canceled) notify('info', i18next.t('anim.motions.exported', { count: ids.length }));
}

export function reportImport(r: ImportMotionsResult): void {
  if ('canceled' in r) return;
  if (!r.ok) notify('error', i18next.t(`anim.motions.errors.${r.error}`));
  else notify('info', i18next.t(r.skipped > 0 ? 'anim.motions.importedSome' : 'anim.motions.imported', { count: r.added, skipped: r.skipped }));
}

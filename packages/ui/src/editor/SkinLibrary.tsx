import type { SkinValue } from '@allay/template-sdk';
import { PencilSimple, Plus, Trash, User } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog';
import { Input } from '../components/ui/misc';
import { ICON } from '../lib/icons';
import { useEditor } from './context';

// 皮肤库的管理：改名、删除、导入（从皮肤下拉的“管理皮肤库…”打开）。删除要再点一次确认，先说明用到它的动画会怎样。

/** 皮肤的脸（宿主给的 blob: URL）；取不到时为 null。按“来源 + ID + 手臂”取，同一个皮肤换了对象不重取 */
export function useFace(value: SkinValue): string | null {
  const editor = useEditor();
  const face = editor.skins?.face;
  const [url, setUrl] = useState<{ key: string; url: string | null } | null>(null);
  const key = `${value.source}|${value.source === 'user' ? value.id : value.source === 'preset' ? value.texture : ''}|${value.model}`;
  useEffect(() => {
    if (!face) return;
    const [source, id, model] = key.split('|') as [string, string, 'wide' | 'slim'];
    const v: SkinValue = source === 'user' ? { source: 'user', id, model } : source === 'preset' ? { source, texture: id, model } : { source: 'default', model };
    let alive = true;
    void face(v).then((u) => alive && setUrl({ key, url: u }));
    return () => {
      alive = false;
    };
  }, [key, face, editor.resourceStamp]);
  return url?.key === key ? url.url : null;
}

/** 皮肤的脸，取不到时是占位图标 */
export function SkinFace({ value, testId }: { value: SkinValue; testId?: string }) {
  const face = useFace(value);
  return (
    <div className="flex size-control shrink-0 items-center justify-center overflow-hidden rounded-md bg-well" aria-hidden="true">
      {face ? <img src={face} alt="" draggable={false} className="size-5 [image-rendering:pixelated]" data-testid={testId} /> : <User size={ICON.md} className="text-fg-subtle" />}
    </div>
  );
}

type Mode = { id: string; kind: 'rename'; name: string } | { id: string; kind: 'remove' };

export function SkinLibraryDialog({ open, onOpenChange }: { open: boolean; onOpenChange(open: boolean): void }) {
  const editor = useEditor();
  const [mode, setMode] = useState<Mode | null>(null);
  const skins = editor.skins;
  if (!skins) return null;
  const { library, renameSkin, removeSkin, importSkin } = skins;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setMode(null);
        onOpenChange(o);
      }}
    >
      <DialogContent className="w-[420px]" data-testid="skin-library">
        <DialogTitle>{editor.t('skin.manageTitle')}</DialogTitle>
        <DialogDescription>{editor.t('skin.manageHint')}</DialogDescription>
        <ul className="flex max-h-80 min-h-24 flex-col gap-0.5 overflow-y-auto" aria-label={editor.t('skin.groups.library')}>
          {library.length === 0 && <li className="py-8 text-center text-xs text-fg-muted">{editor.t('skin.empty')}</li>}
          {library.map((s) => {
            const active = mode?.id === s.id ? mode : null;
            return (
              <li key={s.id} className="group flex min-h-9 items-center gap-2 rounded-md px-1.5 py-1 hover:bg-control" data-testid="skin-library-row" data-skin={s.id}>
                <SkinFace value={{ source: 'user', id: s.id, model: 'wide' }} />
                {active?.kind === 'rename' ? (
                  <form
                    className="flex min-w-0 flex-1 items-center gap-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const name = active.name.trim();
                      if (name && name !== s.name) void renameSkin?.(s.id, name);
                      setMode(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key !== 'Escape') return;
                      // 只取消改名，不关对话框
                      e.stopPropagation();
                      setMode(null);
                    }}
                  >
                    <Input autoFocus value={active.name} maxLength={200} aria-label={editor.t('skin.renameField')} onChange={(e) => setMode({ ...active, name: e.currentTarget.value })} onFocus={(e) => e.currentTarget.select()} className="h-7 min-w-0 flex-1" data-testid="skin-rename-field" />
                    <Button size="sm" type="submit">
                      {editor.t('skin.renameOk')}
                    </Button>
                  </form>
                ) : active?.kind === 'remove' ? (
                  <>
                    <span className="min-w-0 flex-1 text-xs leading-snug text-fg-muted">{editor.t('skin.removeHint', { name: s.name })}</span>
                    <Button size="sm" variant="ghost" onClick={() => setMode(null)}>
                      {editor.t('skin.cancel')}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="text-danger"
                      autoFocus
                      onClick={() => {
                        void removeSkin?.(s.id);
                        setMode(null);
                      }}
                      data-testid="skin-remove-confirm"
                    >
                      {editor.t('skin.remove')}
                    </Button>
                  </>
                ) : (
                  <>
                    <span className="min-w-0 flex-1 truncate text-sm" title={s.name}>
                      {s.name}
                    </span>
                    {renameSkin && (
                      <Button size="icon-xs" variant="ghost" aria-label={editor.t('skin.renameOne', { name: s.name })} title={editor.t('skin.renameOne', { name: s.name })} onClick={() => setMode({ id: s.id, kind: 'rename', name: s.name })} data-testid="skin-rename">
                        <PencilSimple size={ICON.sm} />
                      </Button>
                    )}
                    {removeSkin && (
                      <Button size="icon-xs" variant="ghost" aria-label={editor.t('skin.removeOne', { name: s.name })} title={editor.t('skin.removeOne', { name: s.name })} onClick={() => setMode({ id: s.id, kind: 'remove' })} data-testid="skin-remove">
                        <Trash size={ICON.sm} />
                      </Button>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>
        {importSkin && (
          <Button size="sm" variant="secondary" className="self-start" onClick={() => void importSkin()} data-testid="skin-library-import">
            <Plus size={ICON.sm} />
            {editor.t('skin.import')}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}

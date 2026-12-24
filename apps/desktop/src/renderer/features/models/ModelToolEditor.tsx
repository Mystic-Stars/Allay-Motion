// 内嵌的建模组件占住工作区时，上面这一条和它的位置（docs/model-editor.md 第 6 节）。
// 组件是主进程里另一个隔离的视图，画在页面上面；这里只告诉它放在哪。有对话框时先藏起来，不然会盖住对话框
import { Button } from '@allay/ui/components/button';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { finishModelTool, leaveModelTool, useModelTool } from './modelTool';

/** 页面上有没有打开的对话框 */
function useDialogOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const look = () => setOpen(document.querySelector('[role="dialog"], [role="alertdialog"]') !== null);
    look();
    const observer = new MutationObserver(look);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return open;
}

export function ModelToolEditor() {
  const { t } = useTranslation();
  const name = useModelTool((s) => s.state?.name ?? '');
  const phase = useModelTool((s) => s.session?.phase);
  const error = useModelTool((s) => s.session?.error);
  const area = useRef<HTMLDivElement>(null);
  const dialog = useDialogOpen();
  const shown = phase !== 'loading' && phase !== undefined && !dialog;

  useEffect(() => {
    const el = area.current;
    const place = (bounds: Parameters<NonNullable<typeof window.allay.modelTool>['place']>[0]) => void window.allay.modelTool?.place(bounds).catch(() => undefined);
    if (!el || !shown) return place(null);
    const follow = () => {
      const { x, y, width, height } = el.getBoundingClientRect();
      place({ x, y, width, height });
    };
    follow();
    const observer = new ResizeObserver(follow);
    observer.observe(el);
    return () => observer.disconnect();
  }, [shown]);

  return (
    <main className="absolute inset-0 z-10 flex flex-col bg-background" aria-label={t('anim.modelTool.editing', { name })} data-testid="model-tool-editor" data-phase={phase}>
      <div className="flex h-10 shrink-0 items-center gap-2 px-3">
        <span className="shrink-0 text-sm font-medium">{t('anim.modelTool.editing', { name })}</span>
        <span role="alert" className="min-w-0 flex-1 truncate text-xs text-danger" title={error ?? undefined} data-testid="model-tool-editor-error">{error}</span>
        <Button variant="secondary" data-testid="model-tool-leave" disabled={phase === 'saving'} onClick={() => void leaveModelTool()}>{t('anim.modelTool.cancelEdit')}</Button>
        <Button data-testid="model-tool-done" disabled={phase !== 'ready'} onClick={() => void finishModelTool()}>{t('anim.modelTool.done')}</Button>
      </div>
      <div ref={area} className="flex min-h-0 flex-1 items-center justify-center text-sm text-fg-muted">
        {phase === 'loading' && <span role="status">{t('anim.modelTool.loading', { name })}</span>}
      </div>
    </main>
  );
}

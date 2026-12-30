import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { useEffect, useRef, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { create } from 'zustand';

// 一个简单的询问对话框（未保存的改动等）。askChoice 返回用户点的那一项，取消、Esc、关掉都是 null；askConfirm 是只有一项的写法。

export interface Choice<T extends string> {
  id: T;
  label: string;
  /** 缺省是强调色（推荐的那一项），打开时焦点落在它上面 */
  variant?: ComponentProps<typeof Button>['variant'];
  testId: string;
  /** 放在最左边，和“取消”“保存”隔开，免得点错 */
  aside?: boolean;
}

interface ChoiceRequest<T extends string = string> {
  title: string;
  body: string;
  choices: Choice<T>[];
  /** “取消”按钮的字；null 是不要这个按钮（仍然可以按 Esc 或右上角关掉） */
  cancel?: string | null;
  /** 请求来源已失效时只关闭该请求自己的确认框。 */
  signal?: AbortSignal;
}

const useConfirmStore = create<{ request: (ChoiceRequest & { resolve(id: string | null): void }) | null }>(() => ({ request: null }));
let mounted = 0;

/** 对话框弹不弹得出来（整个界面换成错误页时弹不出来） */
export const confirmReady = (): boolean => mounted > 0;

export function askChoice<T extends string>(opts: ChoiceRequest<T>): Promise<T | null> {
  if (opts.signal?.aborted) return Promise.resolve(null);
  return new Promise((resolve) => {
    useConfirmStore.getState().request?.resolve(null);
    const abort = () => {
      if (useConfirmStore.getState().request?.resolve === finish) answer(null);
    };
    const finish = (id: string | null) => {
      opts.signal?.removeEventListener('abort', abort);
      resolve(id as T | null);
    };
    opts.signal?.addEventListener('abort', abort, { once: true });
    useConfirmStore.setState({ request: { ...opts, resolve: finish } });
  });
}

export async function askConfirm(opts: { title: string; body: string; confirm: string }): Promise<boolean> {
  return (await askChoice({ ...opts, choices: [{ id: 'ok', label: opts.confirm, variant: 'destructive', testId: 'confirm-ok' }] })) === 'ok';
}

function answer(id: string | null) {
  const r = useConfirmStore.getState().request;
  useConfirmStore.setState({ request: null });
  r?.resolve(id);
}

export function ConfirmHost() {
  const { t } = useTranslation();
  const request = useConfirmStore((s) => s.request);
  const preferred = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    mounted++;
    return () => void mounted--;
  }, []);
  if (!request) return null;
  const hasPreferred = request.choices.some((c) => !c.variant);
  return (
    <Dialog open onOpenChange={(open) => !open && answer(null)}>
      <DialogContent closeLabel={t('common.close')} data-testid="confirm-dialog" {...(hasPreferred ? { initialFocus: preferred } : {})}>
        <DialogTitle>{request.title}</DialogTitle>
        <DialogDescription>{request.body}</DialogDescription>
        <DialogFooter className="flex-wrap">
          {request.choices.filter((c) => c.aside).map((c) => (
            <Button key={c.id} variant={c.variant} size="lg" className="mr-auto" data-testid={c.testId} onClick={() => answer(c.id)}>
              {c.label}
            </Button>
          ))}
          {request.cancel !== null && (
            <Button variant="secondary" size="lg" data-testid="confirm-cancel" onClick={() => answer(null)}>
              {request.cancel ?? t('common.cancel')}
            </Button>
          )}
          {request.choices.filter((c) => !c.aside).map((c) => (
            <Button key={c.id} ref={c.variant ? undefined : preferred} variant={c.variant} size="lg" data-testid={c.testId} onClick={() => answer(c.id)}>
              {c.label}
            </Button>
          ))}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

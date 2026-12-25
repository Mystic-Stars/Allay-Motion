// “动画代码”停靠面板（docs/animation-editor.md 6.11）：动画文档的原文，任何时候都能直接改，不需要开发模式。
// 编辑器由可选模块提供（CodeMirror）；模块被拆掉时用普通的文本框，功能不缺。停手片刻就生效；解析不过就标出错在哪，
// 预览保持最后一份合法的文档。撤销和界面上的操作是同一份历史。可视化编辑改了文档时，这里换上新的文本，光标留在原处。
import type { CodeViewDiagnostic, CodeViewHandle, CodeViewProvider } from '@allay/host-api';
import { Button } from '@allay/ui/components/button';
import { ICON } from '@allay/ui/lib/icons';
import { cn } from '@allay/ui/lib/utils';
import { AppWindow, WarningCircle, X } from '@phosphor-icons/react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useCodeView } from '../../app/codeViews';
import { trigger } from '../../app/registry';
import { useProjectStore } from '../../stores/projectStore';
import { CodeSync, endCodeBurst } from './codeText';
import { codeWindowAvailable } from './codeWindow';
import { plainCodeView } from './plainCodeView';
import { ScriptBake } from './ScriptBake';
import { ScriptPanel } from './ScriptPanel';
import { useAnimationUi } from './uiState';

type Issue = { message: string; path: string; line?: number; column?: number };
const NO_ISSUES: readonly Issue[] = [];

function toDiagnostics(issues: readonly Issue[]): CodeViewDiagnostic[] {
  return issues.map((i) => ({ severity: 'error', message: i.path ? `${i.path}: ${i.message}` : i.message, ...(i.line !== undefined ? { line: i.line } : {}), ...(i.column !== undefined ? { column: i.column } : {}) }));
}

const storeText = () => useProjectStore.getState().template?.animation?.text ?? '';

function CodeEditor({ provider, label, issues }: { provider: CodeViewProvider; label: string; issues: readonly Issue[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const handle = useRef<CodeViewHandle | null>(null);
  const sync = useRef<CodeSync | null>(null);
  useEffect(() => {
    if (!ref.current) return undefined;
    const s = new CodeSync(storeText(), (v) => handle.current?.setValue(v));
    const step = (id: 'undo' | 'redo') => {
      s.flush();
      endCodeBurst();
      trigger(id);
    };
    const h = provider(ref.current, {
      language: 'json',
      value: s.current,
      label,
      onChange: (v) => s.typed(v),
      onSave: () => s.flush(),
      onUndo: () => step('undo'),
      onRedo: () => step('redo'),
    });
    handle.current = h;
    sync.current = s;
    // 直接读工程：等渲染再同步的话，中间打的字会被旧文本盖掉
    const stop = useProjectStore.subscribe(() => s.pull(storeText()));
    return () => {
      stop();
      s.flush();
      h.dispose();
      handle.current = null;
      sync.current = null;
    };
  }, [provider, label]);
  useEffect(() => handle.current?.setDiagnostics(toDiagnostics(issues)), [issues, provider, label]);
  return <div ref={ref} className="min-h-0 flex-1 overflow-hidden" data-testid="anim-code-editor" onBlur={() => sync.current?.flush()} />;
}

const TABS = ['doc', 'script'] as const;

function Tabs() {
  const { t } = useTranslation();
  const tab = useAnimationUi((s) => s.codeTab);
  return (
    <div role="tablist" aria-label={t('anim.code.title')} className="flex shrink-0 items-center gap-0.5"
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const next = tab === 'doc' ? 'script' : 'doc';
        useAnimationUi.setState({ codeTab: next });
        e.currentTarget.querySelector<HTMLButtonElement>(`[data-tab="${next}"]`)?.focus();
      }}>
      {TABS.map((id) => (
        <button key={id} type="button" role="tab" aria-selected={id === tab} tabIndex={id === tab ? 0 : -1} title={t(`anim.code.tabHints.${id}`)} data-tab={id} data-testid={`anim-code-tab-${id}`}
          className={cn('h-6 rounded-md px-2.5 text-xs whitespace-nowrap transition-colors duration-(--dur-1)', id === tab ? 'bg-control-hi font-semibold text-foreground' : 'text-fg-muted hover:bg-control hover:text-foreground')}
          onClick={() => useAnimationUi.setState({ codeTab: id })}>
          {t(`anim.code.tabs.${id}`)}
        </button>
      ))}
    </div>
  );
}

export function AnimCodePanel() {
  const { t } = useTranslation();
  const script = useAnimationUi((s) => s.codeTab === 'script');
  const id = useProjectStore((s) => s.template?.ref.id);
  const issues = useProjectStore((s) => s.template?.animation?.issues ?? NO_ISSUES);
  const view = useCodeView();
  const label = t('anim.code.title');
  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="anim-code">
      <div className="flex h-panel-head shrink-0 items-center gap-2 pr-2 pl-3.5">
        <span className="shrink-0 text-[12.5px] font-semibold text-foreground">{label}</span>
        <Tabs />
        <span title={t('anim.code.hint')} className="min-w-0 truncate text-xs text-fg-subtle">{t('anim.code.hint')}</span>
        <span className="flex-1" />
        {script && <ScriptBake />}
        {codeWindowAvailable() && (
          <Button variant="ghost" size="icon-sm" className="text-fg-subtle" aria-label={t('anim.commands.openCodeWindow')} title={t('anim.commands.openCodeWindow')} data-testid="anim-code-window" onClick={() => trigger('animOpenCodeWindow')}>
            <AppWindow size={ICON.md - 1} />
          </Button>
        )}
        <Button variant="ghost" size="icon-sm" className="text-fg-subtle" aria-label={t('anim.code.close')} title={t('anim.code.close')} onClick={() => useAnimationUi.getState().setCodeOpen(false)}>
          <X size={ICON.md - 1} />
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-b-xl">
        {/* 编辑器还在加载时先空着，不闪一下文本框 */}
        {view !== undefined && (script ? <ScriptPanel key={id} provider={view ?? plainCodeView} /> : <CodeEditor key={id} provider={view ?? plainCodeView} label={label} issues={issues} />)}
      </div>
      {!script && issues.length > 0 && (
        <ul className="flex max-h-32 shrink-0 flex-col gap-1 overflow-y-auto border-t border-divider px-3.5 py-2 text-xs" data-testid="anim-code-issues" aria-live="polite">
          <li className="flex items-center gap-1.5 text-fg-muted">
            <WarningCircle size={ICON.sm} weight="fill" className="text-danger" />
            {t('anim.code.invalid')}
          </li>
          {issues.map((i, n) => (
            <li key={n} className="flex gap-2">
              {i.line !== undefined && <span className="num shrink-0 text-primary-text">{t('dev.position', { line: i.line, column: i.column ?? 1 })}</span>}
              <span className="min-w-0 break-words text-foreground">{i.path ? `${i.path}: ${i.message}` : i.message}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// 代码面板的“脚本”页（docs/animation-editor.md 15.7）：编辑器、出错的位置、log 的输出；空着时给几个例子。
// 停手片刻就生效；写错了预览接着用上一份能跑的。别人带来的脚本没同意之前只能看。
import type { CodeViewHandle, CodeViewProvider } from '@allay/host-api';
import { Button } from '@allay/ui/components/button';
import { ICON } from '@allay/ui/lib/icons';
import { WarningCircle } from '@phosphor-icons/react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { SCRIPT_EXAMPLES, scriptExample } from '../../../shared/animation/script-examples';
import { trigger } from '../../app/registry';
import { useProjectStore } from '../../stores/projectStore';
import { useScriptStatus } from '../preview/previewScript';
import { CodeSync, commitScript, endCodeBurst, SCRIPT_TARGET } from './codeText';
import { scriptNames } from './scriptNames';
import { useScriptConsent } from './scriptTrust';
import { useAnimationUi } from './uiState';

const storeCode = () => useProjectStore.getState().template?.animation?.doc.script?.code ?? '';

function ScriptEditor({ provider, language }: { provider: CodeViewProvider; language: string }) {
  const { t } = useTranslation();
  const label = t('anim.script.title');
  const ref = useRef<HTMLDivElement>(null);
  const handle = useRef<CodeViewHandle | null>(null);
  const sync = useRef<CodeSync | null>(null);
  const readOnly = useScriptConsent((s) => s.waiting !== null);
  const issue = useScriptStatus((s) => s.issue);
  useEffect(() => {
    if (!ref.current) return undefined;
    const s = new CodeSync(storeCode(), (v) => handle.current?.setValue(v), SCRIPT_TARGET);
    const step = (id: 'undo' | 'redo') => {
      s.flush();
      endCodeBurst();
      trigger(id);
    };
    const h = provider(ref.current, {
      language: 'javascript',
      value: s.current,
      label,
      names: scriptNames(language, () => useProjectStore.getState().template?.animation?.doc),
      onChange: (v) => s.typed(v),
      onSave: () => s.flush(),
      onUndo: () => step('undo'),
      onRedo: () => step('redo'),
    });
    handle.current = h;
    sync.current = s;
    const stop = useProjectStore.subscribe(() => s.pull(storeCode()));
    return () => {
      stop();
      s.flush();
      h.dispose();
      handle.current = null;
      sync.current = null;
    };
  }, [provider, label, language]);
  useEffect(() => handle.current?.setReadOnly(readOnly), [readOnly, provider, label, language]);
  useEffect(() => handle.current?.setDiagnostics(issue ? [{ severity: 'error', ...issue }] : []), [issue, provider, label, language]);
  return <div ref={ref} className="min-h-0 flex-1 overflow-hidden" data-testid="anim-script-editor" onBlur={() => sync.current?.flush()} />;
}

function Examples({ language }: { language: string }) {
  const { t } = useTranslation();
  const doc = useProjectStore((s) => s.template?.animation?.doc);
  const layer = useAnimationUi((s) => s.layer);
  if (!doc) return null;
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-divider px-3.5 pb-2 text-xs text-fg-subtle" data-testid="script-examples">
      <span className="mr-1">{t('anim.script.empty')}</span>
      {SCRIPT_EXAMPLES.map((kind) => {
        const code = scriptExample(kind, doc, language === 'en' ? 'en' : 'zh-CN', layer);
        const label = t(`anim.script.examples.${kind}`);
        return (
          <Button key={kind} variant="secondary" size="sm" disabled={code === null} title={code === null ? t(`anim.script.exampleNeeds.${kind}`) : label} data-testid={`script-example-${kind}`} onClick={() => code !== null && (endCodeBurst(), commitScript(code))}>
            {label}
          </Button>
        );
      })}
    </div>
  );
}

export function ScriptPanel({ provider }: { provider: CodeViewProvider }) {
  const { t, i18n } = useTranslation();
  const empty = useProjectStore((s) => !s.template?.animation?.doc.script);
  const issue = useScriptStatus((s) => s.issue);
  const logs = useScriptStatus((s) => s.report?.logs);
  return (
    <>
      {empty && <Examples language={i18n.language} />}
      <ScriptEditor provider={provider} language={i18n.language} />
      {issue && (
        <div className="flex max-h-24 shrink-0 gap-2 overflow-y-auto border-t border-divider px-3.5 py-2 text-xs" data-testid="anim-script-issue" aria-live="polite">
          <WarningCircle size={ICON.sm} weight="fill" className="mt-px shrink-0 text-danger" />
          {issue.line !== undefined && <span className="num shrink-0 text-primary-text">{t('dev.position', { line: issue.line, column: issue.column ?? 1 })}</span>}
          <span className="min-w-0 break-words text-foreground">{issue.message}</span>
        </div>
      )}
      {logs && logs.length > 0 && (
        <pre className="num max-h-24 shrink-0 overflow-auto border-t border-divider px-3.5 py-2 text-[11px] whitespace-pre-wrap text-fg-muted" aria-label={t('anim.script.log')} data-testid="anim-script-log">{logs.join('\n')}</pre>
      )}
    </>
  );
}

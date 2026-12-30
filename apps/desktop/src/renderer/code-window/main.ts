// 代码窗口的页面（docs/animation-editor.md 6.11）：动画文档的代码，和主窗口实时双向同步。
// 这个页面很小：不启动引擎、不注册核心功能。编辑器来自可选模块（经宿主接口 ui.registerCodeView 注册代码视图），
// 主程序不认识具体的模块——按目录发现、按设置的开关表加载，和主窗口同一个发现函数。
// 两个窗口之间的消息都经主进程转发：收 codeWindow.onDown，发 codeWindow.send（主进程只收这个页面的这一个通道和 app.info）。
// 文档的唯一主人是主窗口的工程状态：这里只显示文本、交回编辑；撤销、重做交给主窗口的历史。
import type { CodeViewHandle } from '@allay/host-api';
import i18next from 'i18next';
import '../app.css';
import { CodeWindowDownSchema, type CodeWindowDown } from '../../shared/code-window';
import { liveMarks, timeAtOffset } from '../../shared/animation/source-map';
import { parseAnimation, type AnimationDoc } from '../../shared/animation/schema';
import { resolveDoc, type ResolvedDoc } from '../../shared/animation/resolve';
import { applyThemeToDocument } from '../app/useThemeSync';
import { loadCodeView } from '../app/codeViewLoader';
import { compileScript } from '../../shared/animation/script';
import { scriptNames } from '../features/animation/scriptNames';
import { APPLY_MS, INVALID_MS } from '../features/animation/code-timing';
import { rejectLongInput } from '../features/animation/codeInput';
import { initI18n } from '../i18n';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

async function bootstrap(): Promise<void> {
  const root = document.getElementById('root')!;
  root.className = 'flex h-full flex-col bg-background p-1.5 text-sm text-foreground';
  const panel = el('section', 'flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl bg-surface-1');
  panel.dataset.testid = 'code-window';
  const head = el('div', 'app-drag flex h-panel-head shrink-0 items-center gap-2 pr-2 pl-3.5');
  const title = el('span', 'text-[12.5px] font-semibold');
  const name = el('span', 'min-w-0 truncate text-xs text-fg-subtle');
  const spacer = el('span', 'flex-1');
  const status = el('span', 'truncate text-xs text-fg-subtle');
  status.dataset.testid = 'code-window-status';
  const live = el('button', 'app-no-drag h-control rounded-md bg-control px-2.5 text-xs text-foreground hover:bg-control-hi aria-pressed:bg-primary-soft aria-pressed:text-primary-text');
  live.type = 'button';
  live.dataset.testid = 'code-window-live';
  live.setAttribute('aria-pressed', 'false');
  const tabs = el('div', 'app-no-drag flex shrink-0 items-center gap-0.5');
  tabs.setAttribute('role', 'tablist');
  const tabButtons = (['doc', 'script'] as const).map((id) => {
    const b = el('button', 'h-6 rounded-md px-2.5 text-xs whitespace-nowrap text-fg-muted hover:bg-control hover:text-foreground aria-selected:bg-control-hi aria-selected:font-semibold aria-selected:text-foreground');
    b.type = 'button';
    b.dataset.testid = `code-window-tab-${id}`;
    b.setAttribute('role', 'tab');
    b.addEventListener('click', () => showTab(id));
    tabs.append(b);
    return { id, b };
  });
  head.append(title, tabs, name, spacer, status, live);
  const body = el('div', 'min-h-0 flex-1 overflow-hidden');
  const scriptBody = el('div', 'hidden min-h-0 flex-1 overflow-hidden');
  scriptBody.dataset.testid = 'code-window-script';
  const issuesList = el('ul', 'hidden max-h-28 shrink-0 flex-col gap-1 overflow-y-auto border-t border-divider px-3.5 py-2 text-xs');
  issuesList.dataset.testid = 'code-window-issues';
  const limitAlert = el('p', 'hidden shrink-0 px-3.5 py-2 text-xs text-danger');
  limitAlert.dataset.testid = 'code-window-input-limit';
  limitAlert.setAttribute('role', 'alert');
  const liveLabel = el('div', 'hidden h-6 shrink-0 items-center truncate border-t border-divider px-3.5 text-[11px] text-primary-text num');
  liveLabel.dataset.testid = 'code-window-live-label';
  const logBox = el('pre', 'num hidden max-h-28 shrink-0 overflow-auto border-t border-divider px-3.5 py-2 text-[11px] whitespace-pre-wrap text-fg-muted');
  panel.append(head, body, scriptBody, limitAlert, liveLabel, issuesList, logBox);
  root.append(panel);

  let handle: CodeViewHandle | null = null;
  let revision = 0;
  let shown: string | null = null;
  let pending: ReturnType<typeof setTimeout> | null = null;
  let pendingText: string | null = null;
  let liveOn = false;
  /** 解析过参数（默认值）的文档：实时预览的映射按它算 */
  let doc: ResolvedDoc | null = null;
  /** 原样的文档（带参数绑定）：实时预览要标出绑定 */
  let rawDoc: AnimationDoc | null = null;
  let lastT = -1;
  let ready = false;

  const send = (m: Parameters<typeof window.allay.codeWindow.send>[0]) => void window.allay.codeWindow.send(m).catch((e: unknown) => console.warn('[code-window] send failed', e));
  let tab: 'doc' | 'script' = 'doc';
  let last: Extract<CodeWindowDown, { type: 'state' }> | null = null;
  // “脚本”页：和文档那一页一样防抖，各记各的
  let script: CodeViewHandle | null = null;
  let scriptShown = '';
  let scriptText: string | null = null;
  let scriptTimer: ReturnType<typeof setTimeout> | null = null;
  let alertTimer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = (target: typeof tab, text: string) => {
    const issue = rejectLongInput(target, text, () => {
      if (target === 'doc') handle?.setValue(shown ?? '');
      else script?.setValue(scriptShown);
    });
    clearTimeout(alertTimer);
    limitAlert.classList.toggle('hidden', !issue);
    if (!issue) return false;
    limitAlert.textContent = issue;
    alertTimer = setTimeout(() => limitAlert.classList.add('hidden'), 6000);
    return true;
  };
  const flushScript = () => {
    if (scriptTimer) clearTimeout(scriptTimer);
    scriptTimer = null;
    if (scriptText === null) return;
    send({ type: 'edit', target: 'script', text: scriptText, baseRevision: revision });
    scriptText = null;
  };
  const showTab = (next: typeof tab) => {
    tab = next;
    for (const { id, b } of tabButtons) b.setAttribute('aria-selected', String(id === tab));
    body.classList.toggle('hidden', tab !== 'doc');
    scriptBody.classList.toggle('hidden', tab !== 'script');
    live.classList.toggle('hidden', tab !== 'doc');
    if (tab !== 'doc') liveLabel.classList.replace('flex', 'hidden');
    if (last) showStatus(last);
  };
  const flush = () => {
    flushScript();
    if (pending) clearTimeout(pending);
    pending = null;
    if (pendingText !== null) {
      send({ type: 'edit', target: 'doc', text: pendingText, baseRevision: revision });
      pendingText = null;
    }
  };
  const reparse = (text: string) => {
    const r = parseAnimation(text);
    rawDoc = r.ok ? r.doc : null;
    doc = r.ok ? resolveDoc(r.doc) : null;
  };
  const relabel = () => {
    title.textContent = i18next.t('anim.code.title');
    live.textContent = i18next.t('anim.codeWindow.live');
    live.title = i18next.t('anim.codeWindow.liveHint');
    for (const { id, b } of tabButtons) {
      b.textContent = i18next.t(`anim.code.tabs.${id}`);
      b.title = i18next.t(`anim.code.tabHints.${id}`);
    }
  };
  const updateMarks = (t: number, reveal: boolean) => {
    if (!handle?.setMarks) return;
    if (!liveOn || !doc || shown === null || tab !== 'doc') {
      handle.setMarks([], false);
      liveLabel.classList.add('hidden');
      return;
    }
    const marks = liveMarks(doc, shown, t, undefined, rawDoc ?? undefined);
    handle.setMarks(marks, reveal);
    // 底部的说明：优先写关键帧区间，没有时写参数绑定
    const main = marks.find((m) => m.kind === 'segment' || m.kind === 'hold' || m.kind === 'edge') ?? marks.find((m) => m.kind === 'param');
    liveLabel.textContent = main ? main.label : '';
    liveLabel.classList.toggle('hidden', !main);
    liveLabel.classList.toggle('flex', !!main);
  };

  live.addEventListener('click', () => {
    liveOn = !liveOn;
    live.setAttribute('aria-pressed', String(liveOn));
    send({ type: 'live', on: liveOn });
    updateMarks(lastT < 0 ? 0 : lastT, true);
  });

  const onState = async (m: Extract<CodeWindowDown, { type: 'state' }>) => {
    applyThemeToDocument({ theme: m.theme, reducedMotion: m.reducedMotion ? 'on' : 'off' });
    if (!ready) {
      ready = true;
      await initI18n(m.language);
      document.documentElement.lang = m.language;
      relabel();
      const provider = await loadCodeView();
      if (!provider) {
        body.append(el('p', 'px-3.5 py-3 text-xs text-fg-subtle', i18next.t('anim.codeWindow.noEditor')));
      } else {
        handle = provider(body, {
          language: 'json',
          value: m.text ?? '',
          label: i18next.t('anim.code.title'),
          onChange: (v) => {
            if (tooLong('doc', v)) return;
            shown = v;
            pendingText = v;
            reparse(v);
            if (pending) clearTimeout(pending);
            // 写到一半、解析不过的多等一会儿再交，免得一边打字一边报错
            pending = setTimeout(flush, doc ? APPLY_MS : INVALID_MS);
          },
          onSave: () => flush(),
          onUndo: () => (flush(), send({ type: 'undo' })),
          onRedo: () => (flush(), send({ type: 'redo' })),
          onPick: (offset) => {
            if (!liveOn || !doc || shown === null) return;
            const t = timeAtOffset(doc, shown, offset);
            if (t !== null) send({ type: 'seek', t });
          },
        });
        shown = m.text ?? '';
        reparse(shown);
        scriptShown = m.script.code;
        script = provider(scriptBody, {
          language: 'javascript',
          value: scriptShown,
          label: i18next.t('anim.script.title'),
          names: scriptNames(m.language, () => rawDoc),
          onChange: (v) => {
            if (tooLong('script', v)) return;
            scriptShown = v;
            scriptText = v;
            if (scriptTimer) clearTimeout(scriptTimer);
            scriptTimer = setTimeout(flushScript, compileScript(v).ok ? APPLY_MS : INVALID_MS);
          },
          onSave: () => flush(),
          onUndo: () => (flush(), send({ type: 'undo' })),
          onRedo: () => (flush(), send({ type: 'redo' })),
        });
      }
    } else if (i18next.language !== m.language) {
      await i18next.changeLanguage(m.language);
      relabel();
    }
    revision = m.revision;
    document.title = m.title;
    name.textContent = m.title;
    // 正在打字（还没交回）的时候不拿主窗口的文本覆盖；交回之后主窗口会再推一份一样的
    if (pendingText === null && m.text !== null && m.text !== shown) {
      shown = m.text;
      reparse(m.text);
      handle?.setValue(m.text);
    }
    handle?.setReadOnly(m.text === null);
    if (scriptText === null && m.script.code !== scriptShown) {
      scriptShown = m.script.code;
      script?.setValue(scriptShown);
    }
    script?.setReadOnly(m.text === null || m.script.readOnly);
    script?.setDiagnostics(m.script.issue ? [{ severity: 'error', ...m.script.issue }] : []);
    last = m;
    showStatus(m);
    handle?.setDiagnostics(m.issues.map((i) => ({ severity: 'error' as const, message: i.path ? `${i.path}: ${i.message}` : i.message, ...(i.line !== undefined ? { line: i.line } : {}), ...(i.column !== undefined ? { column: i.column } : {}) })));
    updateMarks(lastT < 0 ? 0 : lastT, false);
  };
  /** 状态、问题清单和输出跟着看的那一页走 */
  function showStatus(m: Extract<CodeWindowDown, { type: 'state' }>): void {
    const issues = tab === 'doc' ? m.issues : m.script.issue ? [{ path: '', ...m.script.issue }] : [];
    status.textContent = m.text === null ? i18next.t('anim.codeWindow.noAnimation') : issues.length > 0 ? i18next.t('anim.codeWindow.invalid', { count: issues.length }) : i18next.t('anim.codeWindow.synced');
    status.style.color = issues.length > 0 ? 'var(--danger)' : '';
    panel.dataset.status = m.text === null ? 'none' : issues.length > 0 ? 'invalid' : 'synced';
    issuesList.replaceChildren(...issues.map((i) => el('li', 'text-foreground', `${i.line !== undefined ? `${i.line}:${i.column ?? 1}  ` : ''}${i.path ? `${i.path}: ` : ''}${i.message}`)));
    issuesList.classList.toggle('hidden', issues.length === 0);
    issuesList.classList.toggle('flex', issues.length > 0);
    logBox.textContent = m.script.logs.join('\n');
    logBox.classList.toggle('hidden', tab !== 'script' || m.script.logs.length === 0);
  }

  let chain = Promise.resolve();
  window.allay.codeWindow.onDown((raw) => {
    const parsed = CodeWindowDownSchema.safeParse(raw);
    if (!parsed.success) return;
    const m = parsed.data;
    if (m.type === 'state') chain = chain.then(() => onState(m)).catch((e: unknown) => console.error('[code-window] state failed', e));
    else {
      const jumped = Math.abs(m.t - lastT) > 1e-6;
      lastT = m.t;
      if (jumped) updateMarks(m.t, true);
    }
  });
  window.addEventListener('beforeunload', flush);
  showTab('doc');
  send({ type: 'ready' });
}

void bootstrap();

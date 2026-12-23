// 没有代码编辑器模块时的文本框：和模块提供的编辑器同一个接口，面板不用分两套写。
import type { CodeViewProvider } from '@allay/host-api';

export const plainCodeView: CodeViewProvider = (container, options) => {
  const area = document.createElement('textarea');
  area.setAttribute('aria-label', options.label);
  area.spellcheck = false;
  area.dataset.testid = 'anim-code-plain';
  area.className = 'block size-full resize-none bg-well p-3 font-mono text-xs leading-[1.55] text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring';
  area.value = options.value;
  let composing = false;
  let held: string | null = null;
  const setValue = (value: string) => {
    if (composing) {
      held = value;
      return;
    }
    if (value === area.value) return;
    // 光标前面的字没变就留在原处
    const { selectionStart, selectionEnd, scrollTop } = area;
    const same = area.value.slice(0, selectionEnd) === value.slice(0, selectionEnd);
    area.value = value;
    if (same) area.setSelectionRange(selectionStart, selectionEnd);
    area.scrollTop = scrollTop;
  };
  area.addEventListener('input', () => {
    if (!composing) options.onChange?.(area.value);
  });
  area.addEventListener('compositionstart', () => (composing = true));
  area.addEventListener('compositionend', () => {
    composing = false;
    const value = held;
    held = null;
    if (value !== null && value === area.value) return;
    options.onChange?.(area.value);
  });
  area.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing) return;
    const key = e.key.toLowerCase();
    const run = key === 's' ? () => options.onSave?.(area.value) : key === 'z' ? (e.shiftKey ? options.onRedo : options.onUndo) : key === 'y' ? options.onRedo : undefined;
    if (!run) return;
    e.preventDefault();
    run();
  });
  (container as HTMLElement).append(area);
  return {
    setValue,
    setReadOnly: (readOnly) => void (area.readOnly = readOnly),
    setDiagnostics: () => undefined,
    focus: () => area.focus(),
    dispose: () => area.remove(),
  };
};

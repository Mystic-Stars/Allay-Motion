// 打开别人的动画时，里面的脚本先不跑（docs/animation-editor.md 15.5）。内容认不认得由主进程记的哈希决定。
import { create } from 'zustand';
import { addTrusted, scriptCodeOf, scriptTrusted, useScriptTrust } from '../../engine-host/anim-script';
import { useProjectStore } from '../../stores/projectStore';
import { previewEngine } from '../preview/previewEngine';

/** 等着用户同意的那段脚本；没有时为 null */
export const useScriptConsent = create<{ waiting: string | null }>(() => ({ waiting: null }));

/** 在这台电脑上写的（面板、外部编辑器、本地连接）：直接认，存盘时主进程才记下 */
export function trustWritten(code: string): void {
  if (scriptTrusted(code)) return;
  addTrusted(code);
  void window.allay.animations.trustScript(code, false).catch(() => undefined);
}

/** 用户点了“运行脚本” */
export function allowScript(): void {
  const code = scriptCodeOf(useProjectStore.getState().template);
  if (code === null) return;
  addTrusted(code);
  void window.allay.animations.trustScript(code, true).catch(() => undefined);
}

async function check(code: string): Promise<void> {
  const known = await window.allay.animations.scriptTrusted(code).catch(() => false);
  if (known) return addTrusted(code);
  // 问的这会儿工程可能又换了
  if (!scriptTrusted(code) && scriptCodeOf(useProjectStore.getState().template) === code) useScriptConsent.setState({ waiting: code });
}

export function watchScripts(): () => void {
  const update = () => {
    const code = scriptCodeOf(useProjectStore.getState().template);
    if (code === null || scriptTrusted(code)) {
      if (useScriptConsent.getState().waiting !== null) useScriptConsent.setState({ waiting: null });
    } else if (useScriptConsent.getState().waiting !== code) void check(code);
  };
  const stops = [
    useProjectStore.subscribe((s, prev) => {
      if (s.template !== prev.template) update();
    }),
    useScriptTrust.subscribe(() => {
      update();
      previewEngine.viewChanged();
    }),
  ];
  update();
  return () => stops.forEach((stop) => stop());
}

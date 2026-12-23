// 代码视图的提供者（docs/code-editing-and-mcp-plan.md 3.3 的补充；docs/animation-editor.md 6.11）。
// 主程序里需要显示、编辑一段代码的地方（动画的代码视图）不自己做编辑器：可选模块（packages/optional/code-editor）
// 经宿主接口 ui.registerCodeView 注册一个提供者，这里记下它。主程序不认识具体的模块。
// 开发模式关着时模块没有启用，useCodeView 只为编辑器单独加载一次；模块被拆掉时没有提供者，用的地方退回文本框。
import type { CodeViewProvider } from '@allay/host-api';
import { useEffect } from 'react';
import { create } from 'zustand';
import { useUiStore } from '../stores/uiStore';
import { loadCodeView } from './codeViewLoader';

interface CodeViewState {
  provider: CodeViewProvider | null;
  /** 开发模式关着时单独加载的那一份；undefined 是还没加载完 */
  standalone: CodeViewProvider | null | undefined;
}

export const useCodeViews = create<CodeViewState>(() => ({ provider: null, standalone: undefined }));

/** 同一时间只认一个提供者；后注册的顶替前一个，注销时只撤自己 */
export function registerCodeViewProvider(provider: CodeViewProvider): () => void {
  useCodeViews.setState({ provider });
  return () => {
    if (useCodeViews.getState().provider === provider) useCodeViews.setState({ provider: null });
  };
}

let loading: string | null = null;

/** 当前的代码编辑器：undefined 是还在加载，null 是没有（用文本框） */
export function useCodeView(): CodeViewProvider | null | undefined {
  const switches = useUiStore((s) => s.settings.optionalModules);
  const key = JSON.stringify(switches);
  useEffect(() => {
    if (loading === key) return;
    loading = key;
    void loadCodeView(switches).then((standalone) => {
      if (loading === key) useCodeViews.setState({ standalone });
    });
  }, [key, switches]);
  return useCodeViews((s) => s.standalone ?? s.provider ?? s.standalone);
}

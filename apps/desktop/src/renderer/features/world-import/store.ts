// “从存档导入”对话框的开关：结构选择器打开它，拿到新结构的 ID；取消为 null
import { create } from 'zustand';

interface WorldImportState {
  open: boolean;
}

export const useWorldImport = create<WorldImportState>(() => ({ open: false }));

let settle: ((id: string | null) => void) | null = null;

export function openWorldImport(): Promise<string | null> {
  settle?.(null);
  useWorldImport.setState({ open: true });
  return new Promise((resolve) => {
    settle = resolve;
  });
}

export function finishWorldImport(id: string | null): void {
  useWorldImport.setState({ open: false });
  settle?.(id);
  settle = null;
}

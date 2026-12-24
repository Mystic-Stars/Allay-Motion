import { useEffect } from 'react';
import { shortcutFromEvent } from '../../../shared/shortcuts';
import { commandEnabled, getCommand, trigger } from '../../app/registry';
import { stepFrames } from './commands';
import { commandForShortcut, FALLBACK_SHORTCUTS } from './shortcutState';
import { modelToolOpen } from '../models/modelTool';
import { onboardingVisible, startPageVisible, tourVisible, useUiStore } from '../../stores/uiStore';

// 全局快捷键（6.7）：按各命令生效的快捷键匹配（默认值加设置里的自定义，6.11；核心命令和可选模块的命令一样），
// 执行一律经 dispatcher（trigger）。
// 焦点在文本输入框里时，单字母和空格快捷键不生效；已经被控件处理过的按键（defaultPrevented，
// 例如数字框和时间轴自己的方向键）不再处理。逐帧的左右方向键不是命令，在这里直接处理。

/** “新建”页盖着编辑器时还管用的快捷键：换工程的，和不碰工程的。其余的会改到看不见的工程 */
const START_PAGE_COMMANDS = new Set(['newPage', 'newProject', 'animNewComposition', 'openProject', 'searchTemplates', 'settings', 'palette']);

function isTextInput(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) return !['checkbox', 'radio', 'button', 'submit', 'range', 'color', 'file'].includes(el.type);
  return (el as HTMLElement).isContentEditable === true;
}

/** 空格会激活聚焦的按钮：这时不当成播放快捷键 */
function isActivatable(el: Element | null): boolean {
  if (!el) return false;
  return el.matches('button, a[href], [role="button"], [role="checkbox"], [role="switch"], [role="menuitem"], [role="option"], [role="tab"], [role="slider"], [role="radio"], input, select, summary');
}

/** 弹层或对话框开着时，单键快捷键不生效（它们有自己的键盘操作） */
function inOverlay(el: Element | null): boolean {
  return !!el?.closest('[role="dialog"], [role="menu"], [role="listbox"]:not([data-anim-layers]), [data-slot="popover-content"]');
}

export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      // 首次启动引导、新手引导开着时主界面的快捷键都不生效（6.10、6.14）：它们自己处理按键
      const ui = useUiStore.getState();
      if (onboardingVisible(ui) || tourVisible(ui) || modelToolOpen()) return;
      const start = startPageVisible(ui);
      const target = document.activeElement;
      const ctrl = e.ctrlKey || e.metaKey;
      if (!ctrl && !e.altKey) {
        // 单键：文本框里、弹层里不生效
        if (start || isTextInput(target) || inOverlay(target)) return;
        // Esc 和退格只在子合成里返回上一级，保留输入框、弹层和拖动自己的取消行为。
        if (!e.shiftKey && (e.key === 'Escape' || e.key === 'Backspace')) {
          const exit = getCommand('animExitComposition');
          if (exit && commandEnabled(exit)) {
            e.preventDefault();
            if (!e.repeat) trigger(exit.id);
            return;
          }
        }
        if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
          if (isActivatable(target) && target?.getAttribute('role') === 'slider') return;
          e.preventDefault();
          return stepFrames((e.code === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1));
        }
        if (e.code === 'Space' && isActivatable(target)) return;
      }
      const shortcut = shortcutFromEvent(e);
      if (!shortcut) return;
      const id = commandForShortcut(shortcut);
      const owner = id ? getCommand(id) : undefined;
      const cmd = owner && commandEnabled(owner) ? owner : getCommand(FALLBACK_SHORTCUTS[shortcut] ?? '');
      if (!cmd || !commandEnabled(cmd) || (start && !START_PAGE_COMMANDS.has(cmd.id))) return;
      e.preventDefault();
      trigger(cmd.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

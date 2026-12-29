import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { registerCommand } from '../../apps/desktop/src/renderer/app/registry';
import { CodeSync, pendingCode, SCRIPT_TARGET } from '../../apps/desktop/src/renderer/features/animation/codeText';
import { ANIMATION_COMMANDS } from '../../apps/desktop/src/renderer/features/animation/commands';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import * as notices from '../../apps/desktop/src/renderer/stores/noticeStore';
import { clearHistory, isDirty, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { MAX_ANIMATION_CHARS, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { MAX_SCRIPT_CHARS } from '../../apps/desktop/src/shared/animation/script';

const project = useProjectStore.getState;
const doc = newAnimationDoc('Draft');
const script = 'onFrame(() => {});';
const targets = [
  { tab: 'doc', limit: MAX_ANIMATION_CHARS, text: JSON.stringify({ ...doc, duration: 3 }) },
  { tab: 'script', limit: MAX_SCRIPT_CHARS, text: script },
] as const;

beforeAll(async () => {
  await initI18n('en');
  for (const cmd of ANIMATION_COMMANDS) if (cmd.id === 'animSetText' || cmd.id === 'animSetScript') registerCommand(cmd);
});

beforeEach(() => {
  vi.stubGlobal('window', { allay: { animations: { trustScript: vi.fn(async () => undefined) } } });
  vi.stubGlobal('requestAnimationFrame', vi.fn());
  vi.spyOn(notices, 'notify').mockImplementation(() => undefined);
  project().reset({ template: sourceFromDoc(draftRef(), doc), name: 'Draft', handle: null });
  clearHistory();
});

afterEach(() => {
  pendingCode()?.flush();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each(targets)('T-ANIM-5 $tab 刚输入就粘贴超限内容并保存，仍然交回上一次待解析的整份文本', async ({ tab, limit, text }) => {
  const show = vi.fn();
  const editor = new CodeSync(tab === 'doc' ? project().template!.animation!.text : '', show, tab === 'script' ? SCRIPT_TARGET : undefined);
  editor.typed(text);
  editor.typed('x'.repeat(limit + 1));
  expect(show).not.toHaveBeenCalled();
  // 立即保存会先执行这个步骤，不能让命令校验才发现超长、误清除上一次输入。
  editor.flush();
  const current = project().template!.animation!;
  expect(tab === 'doc' ? current.text : current.doc.script?.code).toBe(text);
  expect(isDirty(project())).toBe(true);
  expect(pendingCode()).toBeNull();
  await Promise.resolve();
  expect(show).toHaveBeenCalledWith(text);
  expect(notices.notify).toHaveBeenCalledWith('error', expect.stringContaining(String(limit)));
});

it.each(targets)('T-ANIM-5 $tab 整次拒绝超限修改，保留原稿且不记撤销，恰好达到上限时仍可编辑', async ({ tab, limit, text }) => {
  const before = project();
  const initial = tab === 'doc' ? before.template!.animation!.text : '';
  const show = vi.fn();
  const editor = new CodeSync(initial, show, tab === 'script' ? SCRIPT_TARGET : undefined);
  editor.typed(text.padEnd(limit + 1));
  expect(editor.current.length).toBe(initial.length);
  expect(pendingCode()).toBeNull();
  expect(show).not.toHaveBeenCalled();
  await Promise.resolve();
  expect(show).toHaveBeenCalledWith(initial);
  expect(project()).toBe(before);
  expect(useProjectStore.temporal.getState().pastStates).toHaveLength(0);
  editor.typed(text.padEnd(limit));
  expect(pendingCode()).toBe(editor);
  editor.flush();
  const current = project().template!.animation!;
  expect((tab === 'doc' ? current.text : current.doc.script?.code)?.length).toBe(limit);
  expect(notices.notify).toHaveBeenCalledOnce();
});

it('T-ANIM-5 超限前尚未写完的文本仍可修正，延迟回填不能覆盖随后的新输入', async () => {
  const show = vi.fn();
  const editor = new CodeSync(project().template!.animation!.text, show);
  const unfinished = '{ "duration":';
  editor.typed(unfinished);
  editor.typed('x'.repeat(MAX_ANIMATION_CHARS + 1));
  editor.flush();
  await Promise.resolve();
  expect(show).toHaveBeenLastCalledWith(unfinished);
  expect(project().template?.animation?.text).toBe(unfinished);
  expect(project().template?.animation?.issues.length).toBeGreaterThan(0);
  editor.typed('x'.repeat(MAX_ANIMATION_CHARS + 1));
  const fixed = JSON.stringify({ ...doc, duration: 5 });
  editor.typed(fixed);
  await Promise.resolve();
  expect(show).toHaveBeenLastCalledWith(fixed);
  editor.flush();
  expect(project().template?.animation?.doc.duration).toBe(5);
  expect(project().template?.animation?.issues).toEqual([]);
});

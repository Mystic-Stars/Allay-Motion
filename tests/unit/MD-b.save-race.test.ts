// 保存期间工程变了（docs/decisions.md 2026-12-22）：没写进文件的内容不能标成已保存，旧文件的句柄不能安到新工程上。
import { randomUUID } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { CodeSync } from '../../apps/desktop/src/renderer/features/animation/codeText';
import { draftRef, setAnimationText, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { confirmDiscard, projectData, saveProject } from '../../apps/desktop/src/renderer/features/project/actions';
import * as confirm from '../../apps/desktop/src/renderer/features/project/confirm';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import * as notices from '../../apps/desktop/src/renderer/stores/noticeStore';
import { isDirty, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';

const project = useProjectStore.getState;
const template = sourceFromDoc(draftRef(), newAnimationDoc('A'));
const handle = randomUUID();
let finish: (r: unknown) => void;
const pending = () => new Promise((resolve) => { finish = resolve; });
const api = { save: vi.fn(pending), saveAs: vi.fn(pending) };
const edit = () => project().setOutput({ ...project().output, width: project().output.width + 2 });

beforeAll(() => initI18n('en'));
beforeEach(() => {
  api.save.mockReset();
  api.saveAs.mockReset();
  vi.spyOn(notices, 'notify').mockImplementation(() => undefined);
  vi.stubGlobal('window', { allay: { project: api } });
  vi.stubGlobal('requestAnimationFrame', vi.fn());
  project().reset({ template, name: null, handle: null });
  edit();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([false, true])('没有变动时标成已保存、换上句柄（另存为 %s）', async (as) => {
  const saving = saveProject(as);
  finish({ ok: true, handle, name: 'a' });
  expect(await saving).toEqual({ handle, current: true });
  expect(project()).toMatchObject({ handle, name: 'a' });
  expect(isDirty(project())).toBe(false);
  expect(notices.notify).toHaveBeenCalledWith('info', 'Saved “a”.');
});

it('等待期间又改过：仍是未保存，句柄不换', async () => {
  const saving = saveProject();
  edit();
  finish({ ok: true, handle, name: 'a' });
  expect(await saving).toEqual({ handle, current: false });
  expect(project()).toMatchObject({ handle: null, name: null });
  expect(isDirty(project())).toBe(true);
  expect(notices.notify).toHaveBeenCalledWith('info', 'Saved an earlier version of “a”. Your latest changes are still unsaved.');
});

it('等待期间换了工程（连模板都一样）：新工程的名字、句柄和未保存标记都不动', async () => {
  const saving = saveProject();
  project().reset({ template, name: null, handle: null });
  edit();
  finish({ ok: true, handle, name: 'a' });
  expect(await saving).toMatchObject({ current: false });
  expect(project()).toMatchObject({ handle: null, name: null });
  expect(isDirty(project())).toBe(true);
  expect(notices.notify).not.toHaveBeenCalled();
});

it.each([false, true])('T-ARC-9 动画文本解析失败时不覆盖文件，也不把旧文档当作当前稿保存（另存为 %s）', async (as) => {
  project().markSaved('Original', handle);
  const text = '{ "broken":';
  expect(setAnimationText(text).length).toBeGreaterThan(0);
  const before = project();
  // 恢复和预览仍可使用合法文档，但用户手动保存不能把没写进文件的文本算成已保存。
  expect(projectData()?.animation).toEqual(template.animation!.doc);
  const saving = saveProject(as);
  expect(api.save).not.toHaveBeenCalled();
  expect(api.saveAs).not.toHaveBeenCalled();
  expect(await saving).toBeNull();
  expect(notices.notify).toHaveBeenCalledWith('error', expect.stringContaining('animation code'));
  expect(project()).toBe(before);
  expect(project().template?.animation?.text).toBe(text);
  expect(isDirty(project())).toBe(true);
});

it('T-ARC-9 上次保存后立即编辑，尚在等待解析的输入也要参与关窗确认', async () => {
  project().markSaved('Original', handle);
  const code = new CodeSync(template.animation!.text, () => undefined, { valid: () => false, commit: setAnimationText });
  const ask = vi.spyOn(confirm, 'askChoice').mockResolvedValue(null);
  code.typed('{');
  try {
    expect(await confirmDiscard()).toBe(false);
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({
      choices: expect.arrayContaining([expect.objectContaining({ id: 'discard' })]),
    }));
    expect(ask.mock.calls[0]![0].choices.some((c) => c.id === 'save')).toBe(false);
    expect(project().template?.animation?.text).toBe('{');
    expect(isDirty(project())).toBe(true);
    ask.mockResolvedValueOnce('discard');
    expect(await confirmDiscard()).toBe(true);
    expect(api.save).not.toHaveBeenCalled();
  } finally {
    code.flush();
  }
});

it('T-ARC-9 本地保存先提交最新输入，外部客户端不能替用户提交输入', async () => {
  const code = new CodeSync(template.animation!.text, () => undefined, { valid: () => true, commit: setAnimationText });
  const text = JSON.stringify({ ...template.animation!.doc, duration: 3 });
  code.typed(text);
  try {
    expect(await saveProject(true, handle)).toBeNull();
    expect(api.saveAs).not.toHaveBeenCalled();
    expect(project().template?.animation?.text).not.toBe(text);
    const saving = saveProject();
    expect(api.save).toHaveBeenCalledWith(null, expect.objectContaining({ animation: expect.objectContaining({ duration: 3 }) }), undefined);
    finish({ ok: true, handle, name: 'a' });
    expect(await saving).toEqual({ handle, current: true });
    expect(isDirty(project())).toBe(false);
  } finally {
    code.flush();
  }
});

it('T-ARC-9 重开同一动画的副本后，旧面板的延迟输入不能改到新工程', () => {
  const code = new CodeSync(template.animation!.text, () => undefined, { valid: () => false, commit: setAnimationText });
  code.typed('{');
  project().reset({ template, name: 'copy', handle: null });
  code.flush();
  expect(project().template).toBe(template);
  expect(isDirty(project())).toBe(false);
});

it('T-ARC-9 已经点了保存，写盘期间新输入尚未交回工程时也不能自动关窗', async () => {
  const code = new CodeSync(template.animation!.text, () => undefined, { valid: () => false, commit: setAnimationText });
  const saving = saveProject();
  code.typed('{');
  try {
    finish({ ok: true, handle, name: 'a' });
    expect(await saving).toEqual({ handle, current: false });
    expect(isDirty(project())).toBe(true);
    expect(notices.notify).toHaveBeenCalledWith('info', expect.stringContaining('still unsaved'));
  } finally {
    code.flush();
  }
});

it('T-ARC-9 关闭确认期间动画文本变成无效，选保存也不继续', async () => {
  vi.spyOn(confirm, 'askChoice').mockImplementation(async () => {
    setAnimationText('{');
    return 'save';
  });
  api.save.mockResolvedValueOnce({ ok: true, handle, name: 'a' });
  expect(await confirmDiscard()).toBe(false);
  expect(api.save).not.toHaveBeenCalled();
  expect(project().template?.animation?.text).toBe('{');
  expect(isDirty(project())).toBe(true);
});

it('取消和写不进去都返回 null，不动工程', async () => {
  for (const result of [{ canceled: true }, { ok: false, error: 'not-writable' }]) {
    const saving = saveProject(true, handle);
    finish(result);
    expect(await saving).toBeNull();
    expect(isDirty(project())).toBe(true);
  }
  expect(api.saveAs).toHaveBeenLastCalledWith(expect.anything(), handle);
});

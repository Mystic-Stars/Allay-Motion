// 保存期间工程变了（docs/decisions.md 2026-12-22）：没写进文件的内容不能标成已保存，旧文件的句柄不能安到新工程上。
import { randomUUID } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { saveProject } from '../../apps/desktop/src/renderer/features/project/actions';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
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
  vi.stubGlobal('window', { allay: { project: api } });
  project().reset({ template, name: null, handle: null });
  edit();
});
afterEach(() => vi.unstubAllGlobals());

it.each([false, true])('没有变动时标成已保存、换上句柄（另存为 %s）', async (as) => {
  const saving = saveProject(as);
  finish({ ok: true, handle, name: 'a' });
  expect(await saving).toEqual({ handle, current: true });
  expect(project()).toMatchObject({ handle, name: 'a' });
  expect(isDirty(project())).toBe(false);
});

it('等待期间又改过：仍是未保存，句柄不换', async () => {
  const saving = saveProject();
  edit();
  finish({ ok: true, handle, name: 'a' });
  expect(await saving).toEqual({ handle, current: false });
  expect(project()).toMatchObject({ handle: null, name: null });
  expect(isDirty(project())).toBe(true);
});

it('等待期间换了工程（连模板都一样）：新工程的名字、句柄和未保存标记都不动', async () => {
  const saving = saveProject();
  project().reset({ template, name: null, handle: null });
  edit();
  finish({ ok: true, handle, name: 'a' });
  expect(await saving).toMatchObject({ current: false });
  expect(project()).toMatchObject({ handle: null, name: null });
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

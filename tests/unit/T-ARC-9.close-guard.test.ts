import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CloseGuard } from '../../apps/desktop/src/main/close-guard';
import { confirmDiscard } from '../../apps/desktop/src/renderer/features/project/actions';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { hasUnsavedWork } from '../../apps/desktop/src/renderer/features/project/unsaved';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { DEFAULT_OUTPUT, hasOwnWork, redo, undo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import type { TemplateSource } from '../../apps/desktop/src/renderer/templates/catalog';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';

// T-ARC-9 关窗口不丢工作（docs/decisions.md“关窗口不丢工作”）

const choice = vi.hoisted(() => ({ next: null as string | null, asked: 0 }));
vi.mock('../../apps/desktop/src/renderer/features/project/confirm', () => ({
  askChoice: () => (choice.asked++, Promise.resolve(choice.next)),
  askConfirm: () => Promise.resolve(false),
  confirmReady: () => true,
}));

const log = { info() {}, warn() {}, error() {} } as unknown as ConstructorParameters<typeof CloseGuard>[0]['log'];

function guard(over: Partial<ConstructorParameters<typeof CloseGuard>[0]> = {}) {
  const ask = vi.fn(() => Promise.resolve(true));
  const askForce = vi.fn(() => Promise.resolve(false));
  const g = new CloseGuard({ ask, askForce, log, enabled: true, ...over });
  return { g, ask, askForce };
}

describe('T-ARC-9 主进程拦关闭', () => {
  it('没有没保存的改动：直接关，不问界面', async () => {
    const { g, ask } = guard();
    expect(g.mustAsk).toBe(false);
    expect(await g.request()).toBe('close');
    expect(ask).not.toHaveBeenCalled();
  });

  it('有改动：等用户的答案。取消后还能再问；同意后不再问，恢复文件不留', async () => {
    const { g } = guard();
    g.setUnsaved(true);
    const first = g.request();
    g.answer(false);
    expect(await first).toBe('stay');
    expect(g.mustAsk).toBe(true);
    const second = g.request();
    g.answer(true);
    expect(await second).toBe('close');
    expect(g.mustAsk).toBe(false);
    expect(g.keepRecovery).toBe(false);
  });

  it('连点关闭：同一个问题，每次都重新确认界面还活着', async () => {
    const { g, ask } = guard();
    g.setUnsaved(true);
    const a = g.request();
    const b = g.request();
    expect(b).toBe(a);
    expect(ask).toHaveBeenCalledTimes(2);
    g.answer(false);
    expect(await a).toBe('stay');
  });

  it('界面卡死：改用系统对话框；选等待就不关，选强制就关并留下恢复文件', async () => {
    const askForce = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const { g } = guard({ ask: () => Promise.resolve(false), askForce });
    g.setUnsaved(true);
    expect(await g.request()).toBe('stay');
    expect(await g.request()).toBe('force');
    expect(g.keepRecovery).toBe(true);
  });

  it('问的时候界面卡死：再点一次关闭也能强制关', async () => {
    const ask = vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false);
    const { g } = guard({ ask, askForce: () => Promise.resolve(true) });
    g.setUnsaved(true);
    const first = g.request();
    void g.request();
    expect(await first).toBe('force');
  });

  it('界面进程没了：不问、直接关，恢复文件留着；重新加载后从头算', async () => {
    const { g } = guard();
    g.setUnsaved(true);
    const asking = g.request();
    g.rendererGone();
    expect(await asking).toBe('close');
    expect(g.keepRecovery).toBe(true);
    const { g: h } = guard();
    h.setUnsaved(true);
    h.rendererGone();
    h.pageLoading();
    expect(h.keepRecovery).toBe(false);
    expect(h.mustAsk).toBe(false);
  });

  it('同意退出之后安装程序没启动起来：下次关还要问', async () => {
    const { g } = guard();
    g.setUnsaved(true);
    const r = g.request();
    g.answer(true);
    await r;
    g.reopen();
    expect(g.mustAsk).toBe(true);
  });
});

describe('T-ARC-9 什么算没保存', () => {
  const project = useProjectStore.getState;
  const template = { ref: { id: 'user.t', version: '1.0.0' }, params: [{ key: 'cols', type: 'integer', label: { zh: '列', en: 'Cols' }, default: 12, min: 1, max: 40 }] } as unknown as TemplateSource;
  const animation = sourceFromDoc(draftRef(), newAnimationDoc('A'));
  const save = vi.fn();
  beforeAll(() => initI18n('en'));
  beforeEach(() => {
    choice.next = null;
    choice.asked = 0;
    save.mockReset();
    vi.stubGlobal('window', { allay: { project: { save } } });
    project().reset({ template, name: null, handle: null });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('没存过、只换了模板：不算；改了参数或画布：算；改回默认：又不算', () => {
    project().setTemplate({ ...template });
    expect(hasUnsavedWork(project())).toBe(false);
    project().setParams({ cols: 20 });
    expect(hasUnsavedWork(project())).toBe(true);
    project().setParams({ cols: 12 });
    expect(hasUnsavedWork(project())).toBe(false);
    project().setOutput({ ...DEFAULT_OUTPUT, fps: 30 });
    expect(hasUnsavedWork(project())).toBe(true);
  });

  it('存过的工程换了模板、动画改了任何东西：都算', () => {
    project().reset({ template, name: 'a', handle: 'h' });
    project().setTemplate({ ...template });
    expect(hasUnsavedWork(project())).toBe(true);
    project().reset({ template: animation, name: null, handle: null });
    expect(hasUnsavedWork(project())).toBe(false);
    project().setOutput({ ...DEFAULT_OUTPUT, width: 1280 });
    expect(hasUnsavedWork(project())).toBe(true);
  });

  it('换模板替换掉没保存的内容：换过去之后、撤销回来、再重做都算；保存之后不算', () => {
    const other = { ...template, ref: { id: 'user.other', version: '1.0.0' } };
    project().setParams({ cols: 20 });
    project().setTemplate(other);
    expect(hasOwnWork(project())).toBe(false);
    expect(hasUnsavedWork(project())).toBe(true);
    undo();
    expect(project().params.cols).toBe(20);
    expect(hasUnsavedWork(project())).toBe(true);
    redo();
    expect(project().template!.ref.id).toBe('user.other');
    expect(hasUnsavedWork(project())).toBe(true);
    project().markSaved('a', 'h');
    expect(hasUnsavedWork(project())).toBe(false);
  });

  it('没存过的动画换成模板：算；转成模板之后没再改的：不算；又改过：算', () => {
    const start = () => {
      project().reset({ template: animation, name: null, handle: null });
      const doc = newAnimationDoc('B');
      project().setAnimationSource(sourceFromDoc(animation.ref, doc));
      return project().template!.animation!.text;
    };
    start();
    expect(hasUnsavedWork(project())).toBe(true);
    project().setTemplate(template);
    expect(hasUnsavedWork(project())).toBe(true);
    // 改名称这类会重新装载的编辑还是同一份动画
    project().markKept(start());
    expect(hasUnsavedWork(project())).toBe(false);
    project().setTemplate(sourceFromDoc(animation.ref, newAnimationDoc('C')));
    expect(project().leftWork).toBe(false);
    expect(hasUnsavedWork(project())).toBe(true);
    project().markKept(start());
    project().setTemplate(template);
    expect(hasUnsavedWork(project())).toBe(false);
  });

  it('只剩换掉的那份没保存：不给“保存”，取消不继续，丢弃才继续', async () => {
    project().setParams({ cols: 20 });
    project().setTemplate({ ...template, ref: { id: 'user.other', version: '1.0.0' } });
    choice.next = 'save';
    expect(await confirmDiscard()).toBe(false);
    choice.next = null;
    expect(await confirmDiscard()).toBe(false);
    choice.next = 'discard';
    expect(await confirmDiscard()).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });

  it('从恢复文件找回的：装上就算没保存', () => {
    project().reset({ template: animation, name: null, handle: null, unsaved: true });
    expect(hasUnsavedWork(project())).toBe(true);
  });

  it('三选一：没东西可丢不问；取消不继续；不保存继续；保存成功才继续', async () => {
    expect(await confirmDiscard()).toBe(true);
    expect(choice.asked).toBe(0);
    project().setParams({ cols: 20 });
    expect(await confirmDiscard()).toBe(false);
    choice.next = 'discard';
    expect(await confirmDiscard()).toBe(true);
    expect(save).not.toHaveBeenCalled();
    choice.next = 'save';
    save.mockResolvedValueOnce({ canceled: true });
    expect(await confirmDiscard()).toBe(false);
    save.mockResolvedValueOnce({ ok: false, error: 'not-writable' });
    expect(await confirmDiscard()).toBe(false);
    save.mockResolvedValueOnce({ ok: true, handle: 'h', name: 'a' });
    expect(await confirmDiscard()).toBe(true);
    expect(hasUnsavedWork(project())).toBe(false);
  });
});

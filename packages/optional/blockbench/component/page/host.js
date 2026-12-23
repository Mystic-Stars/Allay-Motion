// SPDX-License-Identifier: GPL-3.0-or-later
// 和宿主应用的全部往来：读一次模型、报告好了没有、交回结果。宿主只认这三个地址，不给别的能力。
const send = (path, body) => fetch(`/session/${path}`, { method: 'POST', body });

// 要联网的、和宿主的“完成”重复的、一次只编辑一个模型时没有意义的
const REMOVED = [
  'plugins_window', 'load_plugin', 'load_plugin_from_url', 'reload_plugins', 'edit_session', 'share_model', 'upload_sketchfab', 'open_from_link',
  'open_model', 'new_window', 'close_project', 'convert_project', 'export_over', 'save_project', 'save_project_as', 'save_project_incremental',
  'open_backup_folder', 'donate', 'tab_overview', 'export_asset_archive',
];
/** 文件菜单里的子菜单：新建、导出 */
const REMOVED_MENUS = ['new', 'export'];
/** 从宿主拿到的那一个。拖进来的别的工程会另开标签，不算 */
let opened = null;

window.modelHost = {
  /** 改过没有 */
  dirty: () => !opened.saved,
  /** 把现在的模型交给宿主 */
  async finish() {
    if (Project !== opened) opened.select();
    const model = Codecs.project.compile({ minify: true, compressed: false });
    const r = await send('result', typeof model === 'string' ? model : JSON.stringify(model));
    return r.ok;
  },
};

/** 宿主不许存文件。各处的“保存”“导出”最后都是点一个带 download 的链接：在那里说一声，不要没有反应 */
function refuseDownloads() {
  const zh = Language.code === 'zh';
  const refuse = () => Blockbench.showQuickMessage(zh ? '这里不能存成文件。改动会随“完成”带回动画' : 'Files cannot be saved here. Changes go back to the animation with Done', 3000);
  for (const method of ['click', 'dispatchEvent']) {
    const original = HTMLAnchorElement.prototype[method];
    HTMLAnchorElement.prototype[method] = function (...args) {
      if (this.hasAttribute('download')) return refuse();
      return original.apply(this, args);
    };
  }
}

async function start() {
  if (!globalThis.Blockbench?.setup_successful) throw new Error('setup failed');
  // 宿主自己问要不要丢掉改动
  window.onbeforeunload = null;
  window.open = () => null;
  for (const id of REMOVED) {
    BarItems[id]?.delete?.();
    for (const menu of Object.values(MenuBar.menus)) if (Array.isArray(menu.structure)) menu.structure = menu.structure.filter((item) => item !== id);
  }
  MenuBar.menus.file.structure = MenuBar.menus.file.structure.filter((item) => !REMOVED_MENUS.includes(item?.id));
  refuseDownloads();
  // 只有一个工程时不显示标签栏
  const tabs = () => document.body.classList.toggle('one-model', ModelProject.all.length < 2);
  for (const event of ['new_project', 'select_project', 'close_project']) Blockbench.on(event, tabs);
  const model = await (await fetch('/session/model')).json();
  // 宿主只画通用的部分；它不认识的格式按通用模型打开，不去弹“安装插件”
  if (model.meta && !Formats[model.meta.model_format]) model.meta.model_format = 'free';
  const name = new URLSearchParams(location.search).get('name') || 'model';
  Codecs.project.load(model, { path: `${name}.bbmodel`, name, no_file: true });
  if (!globalThis.Project) throw new Error('not loaded');
  opened = Project;
  tabs();
  Undo.history.empty();
  Undo.index = 0;
  Project.saved = true;
  await new Promise((done) => requestAnimationFrame(done));
}

start().then(() => send('ready', ''), (error) => send('failed', String(error?.message ?? error).slice(0, 300)));

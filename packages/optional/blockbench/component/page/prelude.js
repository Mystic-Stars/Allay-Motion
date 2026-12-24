// SPDX-License-Identifier: GPL-3.0-or-later
// 在 Blockbench 之前运行。render-table.js 已经给出 __bbTable：模板的渲染代码 → 预先编译好的函数。
(() => {
  const table = globalThis.__bbTable;
  delete globalThis.__bbTable;
  const missing = [];
  const codes = [];
  // 代替 Vue 里的 new Function(code)。表里没有的（构建时没走到的模板）用 blob: 脚本补上，补好之前先画空的
  globalThis.__bbRender = (code) => {
    const known = table.get(code);
    if (known) return known;
    codes.push(code);
    const waiting = new Set();
    let real = null;
    const id = missing.push((fn) => {
      real = fn;
      for (const vm of waiting) vm.$forceUpdate();
      waiting.clear();
    }) - 1;
    const url = URL.createObjectURL(new Blob([`__bbLoaded(${id},function(){${code}})`], { type: 'text/javascript' }));
    const script = document.createElement('script');
    script.src = url;
    script.onload = () => URL.revokeObjectURL(url);
    document.head.append(script);
    return function (...args) {
      if (real) return real.apply(this, args);
      waiting.add(this);
      return this._e();
    };
  };
  globalThis.__bbLoaded = (id, fn) => missing[id](fn);
  /** 表里没有的渲染代码；构建之后走查用 */
  globalThis.__bbMisses = () => codes;

  // 界面语言跟着宿主。其余设置是用户在这里自己改的，留着
  const lang = new URLSearchParams(location.search).get('lang');
  let settings = {};
  try {
    settings = JSON.parse(localStorage.getItem('settings')) ?? {};
  } catch {}
  localStorage.setItem('settings', JSON.stringify({ ...settings, language: { value: lang === 'zh' ? 'zh' : 'en' } }));
})();

# 内嵌版 Blockbench

这是 Blockbench（https://github.com/JannisX11/blockbench ，作者 JannisX11 和贡献者）的修改版，**不是官方发布**。整个组件按 GPL-3.0-or-later 发布，许可全文见 `LICENSE.MD`，对应的源码和构建脚本在同一处发布的 `*-source.zip` 里。

出处：标签和提交见 `component.json`。

## 改了什么

- 用官方的网页版构建（`node build.js --target=web`），没有桌面版的文件读写。
- Vue 运行时编译模板要执行动态代码，这里在构建时把模板编译好（`dist/render-table.js`），运行时查表。
- `index.html` 里的内联脚本和界面里的内联事件属性移到了单独的文件（`dist/inline-*.js`、`dist/handlers.js`）。
- 加了 `prelude.js`、`host.js`、`host.css`：语言跟随宿主，读入和交回一个 `.bbmodel`，去掉联网、多标签、打开和保存文件的入口。
- 去掉了起始页的图片，以及 `assets` 里和 Minecraft 有关的参考贴图。“显示”模式里的参考模型因此没有贴图。源码包里也去掉了这些图，完整的在官方仓库的同一个提交里。

## 怎么构建

```
node component/build.mjs --electron <electron 可执行文件> --out <输出文件夹>
```

需要 Node 20 以上、git 和网络（取源码和 npm 依赖，版本由 Blockbench 自己的 `package-lock.json` 固定）。已经有源码时加 `--source <文件夹>`。

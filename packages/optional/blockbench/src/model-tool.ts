// 内嵌的 Blockbench（docs/model-editor.md 第 6 节）。这里没有它的代码，也不引用 component/：
// 那边是单独的 GPL-3.0-or-later 组件，由用户点“下载”取到，不进安装包。
// 组件包发布之后把地址、大小和 SHA-256 填进来（component/build.mjs 会打印），功能才会在应用里出现。
import type { ModelTool } from '@allay/host-api';

const tool: ModelTool = {
  name: 'Blockbench',
  version: '5.2.4',
  publisher: 'JannisX11',
  license: 'GPL-3.0-or-later',
  homepage: 'https://github.com/JannisX11/blockbench',
  download: null,
};

export default tool;

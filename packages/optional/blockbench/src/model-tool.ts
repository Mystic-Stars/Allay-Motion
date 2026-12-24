// 内嵌的 Blockbench（docs/model-editor.md 第 6 节）。这里没有它的代码，也不引用 component/：
// 那边是单独的 GPL-3.0-or-later 组件，由用户点“下载”取到，不进安装包。
// 换新版本：先在 github.com/khiqwq/blockbench-embedded 发布组件包和源码包，再改这里的地址、大小和 SHA-256（component/build.mjs 会打印）。
import type { ModelTool } from '@allay/host-api';

const tool: ModelTool = {
  name: 'Blockbench',
  version: '5.2.4',
  publisher: 'JannisX11',
  license: 'GPL-3.0-or-later',
  homepage: 'https://github.com/JannisX11/blockbench',
  download: {
    url: 'https://github.com/khiqwq/blockbench-embedded/releases/download/v5.2.4-r1/blockbench-embedded-5.2.4-r1.zip',
    size: 3_628_652,
    sha256: 'beaa0d3929a060893fc0d0a7216d2349e32ff59fe1cda7897be966b85b278bdb',
  },
};

export default tool;

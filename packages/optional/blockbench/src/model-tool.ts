// 用 Blockbench 编辑模型（docs/model-editor.md 第 6 节）。Blockbench 是独立的软件（GPL-3.0-or-later），
// 这里没有它的代码，只写死去哪里取官方版、校验值和启动参数。升级时三样一起改，值取自官方 Release 的接口。
import type { ModelTool } from '@allay/host-api';

const VERSION = '5.2.4';

const tool: ModelTool = {
  name: 'Blockbench',
  version: VERSION,
  publisher: 'JannisX11',
  license: 'GPL-3.0-or-later',
  homepage: 'https://github.com/JannisX11/blockbench',
  downloads: {
    // 便携版：一个文件，不安装、不写注册表。macOS 的官方包要解压，先不做，那里用本机已装的
    win32: {
      url: `https://github.com/JannisX11/blockbench/releases/download/v${VERSION}/Blockbench_${VERSION}_portable.exe`,
      size: 105_336_904,
      sha256: '9cc9d6a0a1fdf0b6489cce543f370d26c67f1f4e6ae218e07d8624bdde7db4cd',
    },
  },
  // 打开的文件必须是最后一个参数。下载的这份用自己的数据目录，不碰用户自己装的那份的设置
  args: (file, profile) => (profile === null ? [file] : ['--userData', profile, file]),
};

export default tool;

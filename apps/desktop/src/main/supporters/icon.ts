import { app, nativeImage, type BrowserWindow, type NativeImage } from 'electron';
import type { SupporterIcon } from '../../shared/supporters';
import icons from '../../../../../packages/ui/src/brand/supporter-icons.json';

// 图案是仓库内的纯数据。整个路径不接受用户文件、网址或渲染进程提供的字节。
function renderIcon(icon: keyof typeof icons) {
  const art = icons[icon];
  const edge = 128;
  const pixels = Buffer.alloc(edge * edge * 4);
  for (let y = 0; y < edge; y++)
    for (let x = 0; x < edge; x++) {
      const index = art.rows[y >> 3]?.[x >> 3];
      const color = art.palette[Number(index)];
      if (color) pixels.writeUInt32LE(0xff000000 + parseInt(color.slice(1), 16), 4 * (y * edge + x));
    }
  return nativeImage.createFromBitmap(pixels, { width: edge, height: edge });
}

export function iconUpdater(getWindow: () => BrowserWindow | null, platform: NodeJS.Platform = process.platform) {
  // 0.7.0 在 macOS 上切换后可能原生崩溃，每次启动又会读到相同选择。
  // 在读取文件图标、创建位图之前退出。保留顶栏的 React 图标和用户设置。
  if (platform !== 'win32') return async (_icon: SupporterIcon) => {};
  let original: Promise<NativeImage> | undefined;
  let revision = 0;
  return async (icon: SupporterIcon) => {
    if (!original && icon === 'default') return;
    const current = ++revision;
    original ??= app.getFileIcon(process.execPath, { size: 'large' });
    const fallback = await original;
    const win = getWindow();
    if (!win || win.isDestroyed() || current !== revision) return;
    const image = icon === 'default' ? fallback : renderIcon(icon);
    if (!image.isEmpty()) win.setIcon(image);
  };
}

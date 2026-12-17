// 游戏的界面缩放（依据：游戏 26.1.2 代码，本机核对）：“自动”取最大的整数倍，使 宽 / 倍数 ≥ 320 且 高 / 倍数 ≥ 240（物理像素）。
// 第一人称的准星、快捷栏、创造模式物品栏都按它摆。

export function autoGuiScale(widthPx: number, heightPx: number): number {
  let scale = 1;
  while (scale < widthPx && scale < heightPx && widthPx / (scale + 1) >= 320 && heightPx / (scale + 1) >= 240) scale++;
  return scale;
}

/**
 * 视口的界面尺寸，和游戏一样取整：界面宽 = ⌈帧缓冲宽 / 倍数⌉（Window.java 设置缩放时，除不尽就加 1），高同理。
 * 界面都按这个整数尺寸摆（快捷栏 宽/2 − 91、物品栏 (宽 − 195)/2），所以不能用小数的“CSS 宽 / 一个界面像素”。
 * u 是一个界面像素的 CSS 尺寸。
 */
export function guiLayout(widthCss: number, heightCss: number, dpr: number): { scale: number; u: number; width: number; height: number } {
  const fbW = Math.round(widthCss * dpr);
  const fbH = Math.round(heightCss * dpr);
  const scale = autoGuiScale(fbW, fbH);
  return { scale, u: scale / dpr, width: Math.ceil(fbW / scale), height: Math.ceil(fbH / scale) };
}

// 试听、导入验收、时间轴波形、预览和导出读同一份缓冲。按资源栈的优先级先找 .ogg 再找 .wav。
import { soundNameToPaths } from '@allay/assets';
import { SoundBank } from './sound-bank';

export const soundBank = new SoundBank(async (file) => {
  for (const path of soundNameToPaths(file)) {
    const bytes = await window.allay.resources.read(path);
    if (bytes) return bytes;
  }
  return null;
});

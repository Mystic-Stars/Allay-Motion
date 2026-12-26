import { describe, expect, it, vi } from 'vitest';
import { iconUpdater } from '../../apps/desktop/src/main/supporters/icon';
import { defaultSettingsFile, migrateSettingsFile } from '../../apps/desktop/src/shared/settings';
import { SupporterIconSchema } from '../../apps/desktop/src/shared/supporters';
import icons from '../../packages/ui/src/brand/supporter-icons.json';

const native = vi.hoisted(() => ({
  getFileIcon: vi.fn(async () => ({ isEmpty: () => false })),
  createFromBitmap: vi.fn(() => ({ isEmpty: () => false })),
  setIcon: vi.fn(),
}));
vi.mock('electron', () => ({
  app: { getFileIcon: native.getFileIcon, dock: { setIcon: native.setIcon } },
  nativeImage: { createFromBitmap: native.createFromBitmap },
}));

describe('T-SUP-15 macOS 图标切换和重启', () => {
  it('图标目录与两端的 16×16 像素索引一致', () => {
    expect(Object.keys(icons).sort()).toEqual(SupporterIconSchema.options.filter((id) => id !== 'default').sort());
    for (const { palette, rows } of Object.values(icons)) {
      expect(palette.length).toBeLessThanOrEqual(10);
      expect(new Set(palette).size).toBe(palette.length);
      for (const color of palette) expect(color).toMatch(/^#[\da-f]{6}$/i);
      expect(rows).toHaveLength(16);
      for (const row of rows) {
        expect(row).toHaveLength(16);
        expect([...row].every((pixel) => pixel === '.' || (/^\d$/.test(pixel) && Number(pixel) < palette.length))).toBe(true);
      }
    }
  });

  it.each(SupporterIconSchema.options)('保留 %s 顶栏选择，启动和切换均不进入原生图标路径', async (icon) => {
    const file = defaultSettingsFile();
    const loaded = migrateSettingsFile({ ...file, ui: { ...file.ui, supporterIcon: icon } });
    expect(loaded?.ui.supporterIcon).toBe(icon);
    const getWindow = vi.fn(() => null);
    for (let launch = 0; launch < 2; launch++) {
      const apply = iconUpdater(getWindow, 'darwin');
      await apply(loaded!.ui.supporterIcon);
      await apply('default');
      await apply(icon);
    }
    expect(getWindow).not.toHaveBeenCalled();
    expect(native.getFileIcon).not.toHaveBeenCalled();
    expect(native.createFromBitmap).not.toHaveBeenCalled();
    expect(native.setIcon).not.toHaveBeenCalled();
  });
});

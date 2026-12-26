import { describe, expect, it } from 'vitest';
import { frameDigits, supporterBadges } from '../../apps/desktop/src/renderer/features/settings/supporterBadges';
import { IPC } from '../../apps/desktop/src/shared/ipc-channels';
import { IPC_ARGS } from '../../apps/desktop/src/shared/ipc-contract';
import { applyUiPatch, migrateSettingsFile, UiSettingsPatchSchema } from '../../apps/desktop/src/shared/settings';
import type { SupporterState } from '../../apps/desktop/src/shared/supporters';

const grants: SupporterState['grants'] = [
  { grantId: 'c835b746-5f96-45d6-968d-7b5ef6fde58a', roles: ['creator', 'supporter'], frame: 108 },
  { grantId: '74308598-a0ee-468c-84f2-e1ec82a8fb8e', roles: ['gift'] },
  { grantId: 'f61bb951-783d-483a-99bf-19cb48554f4d', roles: ['supporter'], frame: 27 },
];

describe('T-SUP-08 本机身份外观', () => {
  it('合并多份资格，排序去重，补发改变顺序后保留所选身份和帧号', () => {
    const choices = ['pro', 'supporter', 'creator', 'gift', 27, 108];
    expect(supporterBadges(grants, 'creator')).toEqual({ choices, selected: 'creator' });
    expect(supporterBadges([...grants].reverse(), 108)).toEqual({ choices, selected: 108 });
    expect(frameDigits(27)).toBe('0027');
    expect(frameDigits(12345)).toBe('12345');
  });

  it('手写设置不能增加资格，移除对应资格后退回 Pro，全部移除后没有徽章', () => {
    expect(supporterBadges(grants, 30).selected).toBe('pro');
    const gift = grants.slice(1, 2);
    expect(supporterBadges(gift, 'creator')).toEqual({ choices: ['pro', 'gift'], selected: 'pro' });
    expect(supporterBadges(gift, 27).selected).toBe('pro');
    expect(supporterBadges([], 'gift')).toEqual({ choices: [], selected: undefined });
  });

  it('旧版保留徽章开关和图标，坏字段单独回退，IPC 只接受已知样式或正整数帧号', () => {
    const file = { formatVersion: 1, ui: { supporterIcon: 'amber', supporterBadge: false } };
    const old = migrateSettingsFile(file)!.ui;
    expect(old).toMatchObject({ ...file.ui, supporterBadgeStyle: 'pro' });
    for (const supporterBadgeStyle of [0, -1, 1.1, '27', 'owner', {}, null]) {
      expect(UiSettingsPatchSchema.safeParse({ supporterBadgeStyle }).success).toBe(false);
      expect(migrateSettingsFile({ ...file, ui: { ...file.ui, supporterBadgeStyle } })?.ui).toEqual(old);
    }
    for (const supporterBadgeStyle of ['pro', 'supporter', 'creator', 'gift', 27]) {
      const patched = applyUiPatch(old, UiSettingsPatchSchema.parse({ supporterBadgeStyle }));
      expect(patched).toMatchObject({ ...file.ui, supporterBadgeStyle });
      expect(migrateSettingsFile({ ...file, ui: patched })?.ui).toEqual(patched);
    }
  });

  it('复制只认设备码和固定的三个官网入口，拒绝网址、查询串和额外参数', () => {
    const schema = IPC_ARGS[IPC.supporters.copy];
    for (const target of ['device', 'url', 'profile', 'creator']) expect(schema.safeParse([target]).success).toBe(true);
    for (const args of [['https://example.com'], ['profile?x=1'], ['creator', 'text'], ['#profile']]) expect(schema.safeParse(args).success).toBe(false);
  });
});

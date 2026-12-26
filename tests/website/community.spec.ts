import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron, expect, test as base, type Page } from '@playwright/test';
import type { z } from 'zod';
import { CommunityRequest, type CommunityReply, type Profile } from '../../apps/activation/src/community-schema';
import { ACTIVATION_API } from '../../apps/desktop/src/shared/supporter-links';
import { formatDeviceCode } from '../../apps/desktop/src/shared/supporters';

const site = 'http://localhost:4180';
const exe = createRequire(join(import.meta.dirname, '../../apps/desktop/package.json'))('electron') as string;
const key = 'AM-K1.' + 'A'.repeat(43);
const rows = [
  { frame: 1, name: 'SkyBlue', creator: true },
  { frame: 60, name: null, creator: false },
  { frame: 123, name: 'LongName'.repeat(5), creator: false },
];
type Query = z.infer<typeof CommunityRequest>;

const test = base.extend<{ portal: Page }>({
  portal: async ({ viewport }, use) => {
    const dir = mkdtempSync(join(tmpdir(), 'allay-community-'));
    const env: Record<string, string> = { ALLAY_SITE_USERDATA: dir, ALLAY_SITE_URL: site + '/activate/', ALLAY_SITE_WIDTH: String(viewport?.width ?? 1440) };
    for (const [name, value] of Object.entries(process.env)) {
      if (value !== undefined && !name.startsWith('ALLAY_SITE_') && !['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS'].includes(name)) env[name] = value;
    }
    try {
      const app = await electron.launch({ executablePath: exe, args: [join(import.meta.dirname, 'electron-main.mjs')], env });
      try {
        const page = await app.firstWindow();
        const errors: string[] = [];
        page.on('pageerror', (err) => errors.push(err.message));
        await expect(page.getByTestId('site-nav')).toBeVisible();
        // Electron 会在 Playwright 路由之前拦截外网。只把签发服务的请求转给本机模拟路由，保留原有拦截。
        await page.addInitScript((api) => {
          if (!localStorage.getItem('allay-site-language')) localStorage.setItem('allay-site-language', 'zh-CN');
          const send = window.fetch;
          window.fetch = (input, init) => {
            if (typeof input === 'string' && input.startsWith(api + '/api/')) {
              return send('/mock' + input.slice(api.length), init);
            }
            return send(input, init);
          };
        }, ACTIVATION_API);
        await use(page);
        expect(errors).toEqual([]);
        expect(await app.evaluate(() => (globalThis as unknown as { externalRequests: string[] }).externalRequests)).toEqual([]);
      } finally {
        await app.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  },
});

test.use({ viewport: { width: 390, height: 900 } });

async function open(page: Page, respond: (query: Query) => z.infer<typeof CommunityReply>, path = '/activate/') {
  const queries: Query[] = [];
  const activations: unknown[] = [];
  await page.route(site + '/mock/api/**', async (route) => {
    const request = route.request();
    expect(request.method()).toBe('POST');
    if (request.url() === site + '/mock/api/activate') {
      activations.push(request.postDataJSON());
      return route.fulfill({ json: { status: 'issued', code: 'AM-A1.mock', used: 1 } });
    }
    expect(request.url()).toBe(site + '/mock/api/community');
    const query = CommunityRequest.parse(request.postDataJSON());
    queries.push(query);
    await route.fulfill({ json: respond(query) });
  });
  await page.goto(site + path);
  await expect(page.getByTestId('site-nav')).toBeVisible();
  return { queries, activations };
}

async function expectFit(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

function cardPainted(canvas: HTMLCanvasElement) {
  const image = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height);
  if (!image) return false;
  const colors = new Uint32Array(image.data.buffer);
  return colors.some((color) => color !== 0 && color !== colors[0]);
}

async function expectPrivate(page: Page, value: string) {
  expect(await page.evaluate(() => [location.href, JSON.stringify(localStorage), JSON.stringify(sessionStorage)].join(' '))).not.toContain(value);
}

test('T-SUP-WEB-1 激活后进入个人中心，认领冲突后重新确认，下载身份卡并撤回署名', async ({ portal: page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const profile: Profile = { roles: ['supporter'], used: 1, name: null };
  const { queries, activations } = await open(page, (q) => {
    if (q.action === 'wall') return { status: 'ok', rows };
    if (q.action === 'save') {
      if (q.frame === 27) return { status: 'frame_taken' };
      profile.name = q.name;
      if (q.frame) profile.frame = q.frame;
    }
    return { status: 'ok', profile };
  });
  // 减少动效不能把钥匙插图本身的静态缩放和位置一起去掉。
  await expect(page.locator('.ac-art svg > g[transform]')).not.toHaveCSS('transform', 'none');
  const deviceCode = await formatDeviceCode('A'.repeat(43));
  await page.locator('#grant').fill(key);
  await page.locator('#device').fill(deviceCode);
  await page.getByTestId('activation-panel').locator('button[type=submit]').click();
  await expect(page.getByTestId('open-profile')).toBeVisible();
  expect(activations).toEqual([{ key, deviceCode, claim: false }]);
  expect(queries).toEqual([]);
  await page.getByTestId('open-profile').click();
  const card = page.getByTestId('identity-card');
  await expect(card).toHaveAccessibleName(/赞助者.*匿名/);
  expect(queries).toEqual([{ action: 'profile', key }]);
  await expect(page.locator('#publish-name')).not.toBeChecked();
  await page.locator('#publish-name').check();
  await page.locator('#credit-name').fill('Cloud');
  await page.locator('#frame-number').fill('27');
  const save = page.getByTestId('profile-save');
  await expect(save).toBeDisabled();
  await page.locator('#confirm-frame').check();
  await save.click();
  await expect(page.getByRole('alert')).toContainText('已有');
  await page.locator('form summary').click();
  const wall = page.getByTestId('frame-wall');
  await expect(wall.locator('[data-frame="1"]')).toBeDisabled();
  await wall.locator('[data-frame="28"]').click();
  await expect(page.locator('#frame-number')).toHaveValue('28');
  await expect(page.locator('#confirm-frame')).not.toBeChecked();
  await page.locator('#confirm-frame').check();
  await save.click();
  await expect(card).toHaveAccessibleName(/Cloud.*0028.*第一秒/);
  await expect.poll(() => card.evaluate(cardPainted)).toBe(true);
  await expect(page.getByRole('status')).toContainText('已保存');
  await expect(page.locator('#frame-number')).toHaveCount(0);
  await expectPrivate(page, key);
  await expectFit(page);

  // 截住下载链接，避免离屏窗口打开系统保存对话框。
  await page.evaluate(() => {
    HTMLAnchorElement.prototype.click = function () {
      document.body.append(this);
    };
  });
  await page.getByTestId('download-card').click();
  await expect(page.locator('a[download="identity-card.png"]')).toHaveAttribute('href', /^blob:/);
  await page.locator('#publish-name').uncheck();
  await save.click();
  await expect(card).toHaveAccessibleName(/匿名.*0028/);
  expect(queries.slice(1)).toEqual([
    { action: 'save', key, frame: 27, name: 'Cloud' },
    { action: 'wall' },
    { action: 'save', key, frame: 28, name: 'Cloud' },
    { action: 'save', key, name: null },
  ]);
  await page.getByTestId('profile-clear').click();
  await expect(page.locator('#profile-key')).toHaveValue('');
  await expect(card).toHaveCount(0);
});

test('T-SUP-WEB-2 新创作者先保存回执，提交后凭回执查进度，审核通过可领取身份卡', async ({ portal: page }) => {
  const id = '00000000-0000-4000-8000-000000000001';
  const { queries, activations } = await open(page, (q) => ({
    status: 'ok',
    profile: {
      roles: q.action === 'apply' ? [] : ['creator'],
      name: null, used: 0,
      application: { id, state: q.action === 'apply' ? 'pending' : 'approved', note: '' },
    },
  }));
  await page.getByTestId('tab-creator').click();
  await page.getByTestId('creator-new').click();
  const receipt = await page.locator('#receipt').inputValue();
  expect(receipt).toMatch(/^AM-K1\.[\w-]{43}$/);
  await expectPrivate(page, receipt);
  const profileUrl = 'https://space.bilibili.com/123456';
  const videoUrl = 'https://www.bilibili.com/video/BV1234567890';
  await page.locator('#profile-url').fill(profileUrl + '?from=share');
  await page.locator('#video-url').fill('https://www.douyin.com/video/123456');
  await expect(page.getByTestId('creator-apply')).toBeDisabled();
  await page.locator('#receipt-saved').check();
  await page.getByTestId('creator-apply').click();
  await expect(page.getByRole('alert')).toContainText('所选平台');
  expect(queries).toEqual([]);
  await page.locator('#video-url').fill(videoUrl + '?from=share');
  await page.getByTestId('creator-apply').click();
  const status = page.getByTestId('creator-status');
  await expect(status).toContainText('等待审核');
  await expect(status.locator('textarea')).toHaveValue(id);
  await expectFit(page);
  await page.getByTestId('profile-clear').click();
  await expect(page.locator('#receipt')).toHaveCount(0);
  await expect(page.locator('#profile-key')).toHaveValue('');
  await page.locator('#profile-key').fill(receipt);
  await page.getByTestId('profile-login').click();
  await expect(status).toContainText('已通过');
  await page.getByTestId('tab-profile').click();
  await expect(page.getByTestId('identity-card')).toHaveAccessibleName(/创作者/);
  await expect(page.locator('#frame-number')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('#profile-key')).toHaveValue('');
  expect(queries).toEqual([
    { action: 'apply', key: receipt, platform: 'bilibili', profileUrl, videoUrl },
    { action: 'profile', key: receipt },
  ]);
  expect(activations).toEqual([]);
});

test('T-SUP-WEB-3 首页按需加载鸣谢墙，窄屏键盘选帧、中英文切换及全名单搜索', async ({ portal: page }) => {
  const { queries } = await open(page, () => ({ status: 'ok', rows }), '/');
  const show = page.getByTestId('show-credits');
  await expect(show).toHaveAttribute('aria-expanded', 'false');
  expect(queries).toEqual([]);
  await show.click();
  const wall = page.getByTestId('frame-wall');
  await expect(wall.locator('button')).toHaveCount(60);
  await expect(wall.locator('[data-frame="60"]')).toHaveAccessibleName(/匿名赞助者/);
  await page.locator('a[href="./activate/#profile"]').click();
  await expect(page.locator('#profile-key')).toBeVisible();
  await page.getByTestId('tab-credits').click();
  await expect(wall.locator('button')).toHaveCount(60);
  await wall.locator('[data-frame="1"]').press('End');
  await expect(wall.locator('[data-frame="60"]')).toBeFocused();
  await expectFit(page);
  await page.getByTestId('toggle-language').click();
  await expect(page.getByTestId('tab-credits')).toHaveText('Credits');
  const list = page.getByTestId('credits-list').getByRole('listitem');
  await expect(list).toHaveCount(3);
  await expect(list.nth(1)).toContainText('Anonymous supporter');
  await expectFit(page);
  const search = page.locator('#credit-search');
  await search.fill('sky');
  await expect(list).toHaveCount(1);
  await expect(list).toContainText('Creator');
  await search.fill('123');
  await expect(list).toHaveCount(1);
  await expect(list).toContainText('LongName');
  await search.fill('missing');
  await expect(list).toHaveCount(0);
  await expect(page.getByText('No matching frames or names.')).toBeVisible();
  expect(queries).toEqual([{ action: 'wall' }, { action: 'wall' }]);
});

// T-ANIM-3D-9：三维场景从头到尾走一遍（docs/animation-editor.md 第 12 节）——在图层菜单里加场景、放一个应用里存的结构、
// 加点光源、镜头打关键帧、保存重开画面不变、导出透明 PNG 序列并回读。
// T-ANIM-3D-10：同一个场景的预览、导出、来回拖时间轴画面一致。
// 结构用自拼的方块，没有原版素材；产物在测试自己的临时目录里。
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { ROLES } from '../../apps/desktop/src/shared/animation/roles';
import { AnimationDocSchema } from '../../apps/desktop/src/shared/animation/schema';
import { decodeAllRgba } from '../export/ffmpeg';
import { archiveShot, launchApp, makeUserDataDir, removeUserDataDir, requirePinnedFfmpeg } from './helpers';

const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30_000 });
const hash = (page: Page, t: number) => page.evaluate((time) => window.__allayTest!.previewHash(time), t);
const seek = (page: Page, t: number) => page.evaluate((time) => window.__allayTest!.setTime(time), t);
async function dispatch(page: Page, id: string, input?: unknown): Promise<unknown> {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(`${id}: ${r.message}`);
  return r.output;
}
async function doc(page: Page) {
  const { text } = (await dispatch(page, 'animGet')) as { text: string };
  return AnimationDocSchema.parse(JSON.parse(text));
}

test('T-ANIM-3D-9 加场景、放结构、加灯、镜头关键帧、保存重开、导出', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const out = join(dir, 'exports');
  const file = join(dir, 'scene.allay');
  mkdirSync(out);
  const { app, page } = await launchApp(dir, { ALLAY_E2E_PROJECT_PATH: file, ALLAY_E2E_EXPORT_TARGET: out, ALLAY_FFMPEG: requirePinnedFfmpeg() });
  try {
    await ready(page);
    await dispatch(page, 'animNew', { blank: true, duration: 0.5, output: { width: 160, height: 96, fps: 24 } });
    // 一间 5 × 4 × 5 的小屋：地板加一圈墙
    const id = await page.evaluate(async () => {
      const [X, Y, Z] = [5, 4, 5];
      const blocks = new Uint16Array(X * Y * Z);
      for (let y = 0; y < Y; y++) for (let z = 0; z < Z; z++) for (let x = 0; x < X; x++) if (y === 0 || x === 0 || z === 0) blocks[(y * Z + z) * X + x] = y === 0 ? 1 : 2;
      const r = await window.allay.structures.save({ name: 'E2E room', size: [X, Y, Z], palette: ['minecraft:air', 'minecraft:stone', 'minecraft:oak_log[axis=x]'], blocks, order: null, dataVersion: null });
      if (!r.ok) throw new Error(r.error);
      return r.structure.id;
    });

    // 还没有场景：灯光加不了
    await page.getByTestId('anim-add-layer').click();
    await expect(page.getByTestId('anim-add-light-point')).toHaveAttribute('data-disabled');
    await page.getByTestId('anim-add-scene').click();
    await expect(page.getByTestId('anim-layer')).toHaveCount(3);
    await expect(page.getByTestId('anim-group-scene3d')).toBeChecked();

    // 放结构（选中着场景，直接进场景）
    await page.getByTestId('anim-add-layer').click();
    await page.getByTestId('anim-add-structure').click();
    await expect(page.getByTestId('anim-layer-structure')).toBeVisible();
    const structure = (await doc(page)).layers.find((l) => l.type === 'structure')!;
    await ready(page);
    const empty = await hash(page, 0);
    await dispatch(page, 'animUpdateLayer', { layer: structure.id, fields: { structure: id, size: 120 } });
    await expect(page.getByTestId('anim-layer-structure')).toContainText('E2E room');
    await ready(page);
    const placed = await hash(page, 0);
    expect(placed).not.toBe(empty);

    // 加灯：亮度打两个关键帧
    await page.getByTestId('anim-add-layer').click();
    await page.getByTestId('anim-add-light-point').click();
    await expect(page.getByTestId('anim-light-range')).toBeVisible();
    const lamp = (await doc(page)).layers.find((l) => l.type === 'light' && l.kind === 'point')!;
    expect(lamp.parent).toBe(structure.parent);
    await dispatch(page, 'animSetKeyframe', { layer: lamp.id, prop: 'intensity', t: 0, v: 0 });
    await dispatch(page, 'animSetKeyframe', { layer: lamp.id, prop: 'intensity', t: 0.5, v: 6 });
    await ready(page);
    expect(await hash(page, 0)).toBe(placed);
    expect(await hash(page, 0.4)).not.toBe(placed);

    // 镜头：换成透视，打两个关键帧
    await page.getByTestId('anim-back-to-doc').click();
    await page.getByTestId('anim-camera-type').getByText(/透视|Perspective/).click();
    await seek(page, 0);
    await page.getByTestId('anim-camera-start').click();
    const camera = (await doc(page)).camera;
    if (camera.type !== 'perspective' || !camera.motion) throw new Error('camera has no keyframe');
    const first = camera.motion.keys[0]!;
    await dispatch(page, 'animUpdateDoc', { camera: { ...camera, motion: { ...camera.motion, keys: [first, { ...first, t: 0.5, x: 300, y: 260, yaw: 12, pitch: -16 }] } } });
    await ready(page);
    const before = [await hash(page, 0), await hash(page, 0.25), await hash(page, 0.45)];
    expect(new Set(before).size).toBe(3);

    // 保存、换成别的工程、重开
    await dispatch(page, 'saveProject');
    await expect(page.getByTestId('project-name')).toHaveText('scene');
    const saved = await doc(page);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ animation: { formatVersion: 3 } });
    await dispatch(page, 'newProject');
    await expect(page.getByTestId('anim-timeline')).toHaveCount(0);
    await dispatch(page, 'openProject');
    await expect(page.getByTestId('anim-layer')).toHaveCount(5);
    await ready(page);
    expect(await doc(page)).toEqual(saved);
    expect([await hash(page, 0), await hash(page, 0.25), await hash(page, 0.45)]).toEqual(before);

    // 导出
    await page.getByTestId('topbar-export').click();
    const card = page.getByTestId('export-preset-png-sequence');
    await expect(card).toHaveAttribute('data-state', 'ok', { timeout: 30_000 });
    await card.click();
    await page.getByTestId('export-start').click();
    await expect(page.getByTestId('export-result')).toHaveAttribute('data-kind', 'done', { timeout: 60_000 });
    const seq = (await page.getByTestId('export-path').textContent())!;
    const files = readdirSync(seq).sort();
    expect(files).toHaveLength(13);
    const light: number[] = [];
    for (const i of [0, 11]) {
      await decodeAllRgba(join(seq, files[i]!), 160 * 96 * 4, (rgba) => {
        let ink = 0;
        let sum = 0;
        for (let k = 0; k < rgba.length; k += 4) {
          if (rgba[k + 3]! === 0) continue;
          ink++;
          sum += rgba[k]! + rgba[k + 1]! + rgba[k + 2]!;
        }
        // 有画面，也有透明的地方
        expect(ink).toBeGreaterThan(500);
        expect(ink).toBeLessThan(160 * 96);
        light.push(sum / ink);
      });
    }
    // 点光源亮起来了
    expect(light[1]!).toBeGreaterThan(light[0]!);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

interface Task {
  status: string;
  error?: unknown;
  result?: { path: string; frames: number };
}

test('T-ANIM-3D-10 预览与导出一致，连续两次导出逐字节一致，倒着拖、跳着拖和顺着放一致', async () => {
  test.setTimeout(180_000);
  const [W, H, FPS, FRAMES] = [640, 360, 24, 13];
  const dir = makeUserDataDir();
  const out = join(dir, 'exports');
  mkdirSync(out);
  // 预览按 100% 显示：画布和输出一样大，可以逐像素比
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ formatVersion: 1, ui: { onboardingCompleted: true, editor: { zoom: '100' } } }));
  const { app, page } = await launchApp(dir, { ALLAY_E2E_EXPORT_TARGET: out, ALLAY_FFMPEG: requirePinnedFfmpeg() });
  try {
    await ready(page);
    await dispatch(page, 'animNew', { blank: true, duration: 0.5, output: { width: W, height: H, fps: FPS } });
    const block = (id: string, x: number, props: Record<string, unknown> = {}) => ({ id, name: id, type: 'block', block: 'minecraft:stone', size: 200, parent: 's', props: { x, ...props } });
    const pose = { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, orbit: 0, fov: 40 };
    const text = JSON.stringify({
      ...(await doc(page)),
      camera: { type: 'perspective', fov: 40, motion: { curve: 'smooth', keys: [{ ...pose, t: 0, y: 200, pitch: -14, yaw: -8 }, { ...pose, t: 0.5, x: 200, y: 320, pitch: -18, yaw: 9 }] } },
      layers: [
        { id: 's', name: 'S', type: 'group', composite: true, scene3d: true, props: {} },
        block('ground', 0, { y: -900, scale: 6 }),
        block('a', -220, { rotY: { keys: [{ t: 0, v: 0 }, { t: 0.5, v: 80 }] } }),
        block('b', 200, { z: -200, opacity: 0.6 }),
        { id: 'p', name: 'P', type: 'player', skin: { source: 'default', model: 'wide' }, action: 'walk', size: 150, parent: 's', props: { y: -40, z: 120 } },
        { id: 'sky', name: 'sky', type: 'light', kind: 'ambient', parent: 's', props: { intensity: 0.4 } },
        { id: 'sun', name: 'sun', type: 'light', kind: 'directional', castShadow: true, parent: 's', props: { rotX: 35, rotZ: { keys: [{ t: 0, v: 20 }, { t: 0.5, v: 50 }] } } },
        { id: 'lamp', name: 'lamp', type: 'light', kind: 'point', color: '#FFA040', range: 900, parent: 's', props: { x: 100, y: 60, z: 260, intensity: { keys: [{ t: 0, v: 0 }, { t: 0.5, v: 4 }] } } },
        { id: 'title', name: 'title', type: 'text', text: 'SCENE', size: 12, props: { y: 380 } },
      ],
    });
    expect(await dispatch(page, 'animSetText', { text })).toMatchObject({ ok: true });
    await ready(page);
    const size = await page.evaluate(() => window.__allayTest!.previewStats(0.25));
    expect([size.width, size.height]).toEqual([W, H]);
    expect(size.maxAlpha).toBe(255);

    // 拖时间轴：设时间、等画好，再从屏幕上那块画布里读像素（不截图：界面的弹层会盖住画布，隐藏的窗口也不一定出图）
    const shown = () =>
      page.evaluate(() => {
        const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="preview-canvas"]')!;
        const copy = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d', { willReadFrequently: true })!;
        copy.drawImage(canvas, 0, 0);
        const px = copy.getImageData(0, 0, canvas.width, canvas.height).data;
        let h = 0x811c9dc5;
        for (let i = 0; i < px.length; i++) h = Math.imul(h ^ px[i]!, 0x01000193);
        return h >>> 0;
      });
    const drag = async (i: number) => {
      await seek(page, i / FPS);
      await page.evaluate((t) => window.__allayTest!.previewCacheHit(t), i / FPS);
    };
    const order = Array.from({ length: FRAMES }, (_, i) => i);
    // 先停在最后一帧，第 0 帧也就等得到变化
    await drag(FRAMES - 1);
    await expect.poll(async () => (await shown()) === (await shown())).toBe(true);
    const blank = await shown();
    const forward: { hash: string; shown: number }[] = [];
    for (const i of order) {
      await drag(i);
      // 每一帧都和上一帧不同：等画布换成新的一帧
      let now = 0;
      await expect.poll(async () => (now = await shown()) !== (forward[i - 1]?.shown ?? blank)).toBe(true);
      forward.push({ hash: await hash(page, i / FPS), shown: now });
    }
    expect(new Set(forward.map((f) => f.hash)).size).toBe(FRAMES);
    expect(new Set(forward.map((f) => f.shown)).size).toBe(FRAMES);
    for (const i of [...order].reverse().concat([7, 1, 11, 4, 12, 0, 6])) {
      await drag(i);
      await expect.poll(shown, { message: `拖回第 ${i} 帧，画布上的画面` }).toBe(forward[i]!.shown);
      expect(await hash(page, i / FPS), `拖回第 ${i} 帧，重新画一遍`).toBe(forward[i]!.hash);
    }

    // 导出两遍（含运动模糊的标准质量），再导一遍单子帧的草稿和预览比
    const run = async (quality: string, fileName: string) => {
      const { taskId } = (await dispatch(page, 'exportTask.start', { preset: 'png-sequence', quality, fileName })) as { taskId: string };
      const task = async () => (await dispatch(page, 'exportTask.get', { taskId })) as Task;
      await expect.poll(async () => (await task()).status, { timeout: 60_000 }).toMatch(/^(done|failed|canceled)$/);
      const t = await task();
      expect(t.status, JSON.stringify(t.error)).toBe('done');
      const files = readdirSync(t.result!.path).sort();
      expect(files).toHaveLength(FRAMES);
      const frames: Buffer[] = [];
      for (const f of files) await decodeAllRgba(join(t.result!.path, f), W * H * 4, (rgba) => void frames.push(Buffer.from(rgba)));
      return frames;
    };
    const first = await run('standard', 'one');
    const second = await run('standard', 'two');
    for (const i of order) expect(first[i]!.equals(second[i]!), `两次导出的第 ${i} 帧`).toBe(true);

    const draft = await run('draft', 'draft');
    const points: [number, number][] = [];
    for (let y = 5; y < H; y += 20) for (let x = 5; x < W; x += 20) points.push([x, y]);
    let drawn = 0;
    for (const i of [0, 6, 12]) {
      const preview = await page.evaluate(
        async ({ t, points, W, H }) => {
          const px: number[][] = [];
          for (const [x, y] of points) px.push(await window.__allayTest!.previewPixel(t, (x! + 0.5) / W, (y! + 0.5) / H));
          return px;
        },
        { t: i / FPS, points, W, H },
      );
      let worst = 0;
      points.forEach(([x, y], n) => {
        const o = (y * W + x) * 4;
        const alpha = draft[i]![o + 3]!;
        if (alpha > 0) drawn++;
        worst = Math.max(worst, Math.abs(alpha - preview[n]![3]!));
        // 预览读回的是预乘 alpha，导出的是直通 alpha
        for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(Math.round((draft[i]![o + c]! * alpha) / 255) - preview[n]![c]!));
      });
      expect(worst, `第 ${i} 帧预览与导出的最大差`).toBeLessThanOrEqual(1);
    }
    expect(drawn).toBeGreaterThan(points.length);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-ANIM-3D-11 布置灯光、画面开关、对焦目标、曝光关键帧；撤销、保存重开画面不变', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const file = join(dir, 'look.allay');
  const { app, page } = await launchApp(dir, { ALLAY_E2E_PROJECT_PATH: file });
  try {
    await ready(page);
    await dispatch(page, 'animNew', { blank: true, duration: 0.5, output: { width: 320, height: 180, fps: 24 } });
    const scene = (await dispatch(page, 'animAddScene', {})) as string;
    const box = (await dispatch(page, 'animAddLayer', { type: 'block', parent: scene })) as string;
    await dispatch(page, 'animUpdateLayer', { layer: box, fields: { name: 'Box', size: 300 } });
    await page.getByTestId('anim-layer').filter({ hasText: /三维场景|3D scene/i }).first().click();
    await ready(page);
    const plain = await hash(page, 0.9);
    await expect(page.getByTestId('anim-look')).not.toBeChecked();

    // 预设：四盏灯，画面处理打开
    await page.getByTestId('anim-scene-preset').click();
    await page.getByTestId('anim-scene-preset-sunset').click();
    await expect(page.getByTestId('anim-layer')).toHaveCount(6);
    await expect(page.getByTestId('anim-look')).toBeChecked();
    await ready(page);
    const sunset = await hash(page, 0);
    expect(sunset).not.toBe(plain);
    // 天空铺满画面
    expect((await page.evaluate(() => window.__allayTest!.previewPixel(0, 0.05, 0.05)))[3]).toBe(255);

    // 微粒的形状和拖长
    const group = async () => (await doc(page)).layers.find((l) => l.id === scene)!;
    const motes = async () => { const g = await group(); return g.type === 'group' ? g.look?.motes : undefined; };
    await page.getByTestId('anim-look-shape').getByText(/^(方块|Square)$/).click();
    await expect.poll(async () => (await motes())?.shape).toBe('square');
    await expect(page.getByTestId('anim-look-driftX')).toBeVisible();
    await expect(page.getByTestId('anim-look-stretch')).toBeVisible();
    await expect(page.getByTestId('anim-look-nearFade')).toBeVisible();

    // 对焦目标、关掉微粒
    await page.getByTestId('anim-look-target').getByText('Box').click();
    await page.getByTestId('anim-look-motes').click();
    await expect.poll(async () => { const g = await group(); return g.type === 'group' && [g.look?.focus?.target, g.look?.motes]; }).toEqual([box, undefined]);

    // 遮蔽、亮边、高光、太阳一侧的颜色：预设里是开的，逐个关掉，撤销一次回来一个
    const surface = async () => { const g = await group(); return g.type === 'group' ? [!!g.look?.ao, !!g.look?.edge, !!g.look?.shine, !!g.look?.sky?.glowColor] : []; };
    expect(await surface()).toEqual([true, true, true, true]);
    for (const k of ['ao', 'edge', 'shine', 'sunSide']) await page.getByTestId(`anim-look-${k}`).click();
    await expect.poll(surface).toEqual([false, false, false, false]);
    for (let i = 0; i < 4; i++) await dispatch(page, 'undo');
    await expect.poll(surface).toEqual([true, true, true, true]);

    // 曝光打两个关键帧：开头和结尾亮度不同
    await dispatch(page, 'animSetKeyframe', { layer: scene, prop: 'exposure', t: 0, v: 0 });
    await dispatch(page, 'animSetKeyframe', { layer: scene, prop: 'exposure', t: 0.5, v: -3 });
    await ready(page);
    const corner = (t: number) => page.evaluate((at) => window.__allayTest!.previewPixel(at, 0.05, 0.05), t);
    const [a, b] = [await corner(0), await corner(0.45)];
    expect(b[0]! + b[1]! + b[2]!).toBeLessThan((a[0]! + a[1]! + a[2]!) / 2);
    await archiveShot(page, test.info().outputPath('scene-look.png'));

    const before = [await hash(page, 0), await hash(page, 0.25), await hash(page, 0.45)];
    const saved = await doc(page);
    await dispatch(page, 'saveProject');
    await expect(page.getByTestId('project-name')).toHaveText('look');
    await dispatch(page, 'newProject');
    await expect(page.getByTestId('anim-timeline')).toHaveCount(0);
    await dispatch(page, 'openProject');
    await expect(page.getByTestId('anim-layer')).toHaveCount(6);
    await ready(page);
    expect(await doc(page)).toEqual(saved);
    expect([await hash(page, 0), await hash(page, 0.25), await hash(page, 0.45)]).toEqual(before);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

/** 存一块 5 × 2 × 5 的平台，返回结构的 id */
const saveTown = (page: Page) => page.evaluate(async () => {
  const [X, Y, Z] = [5, 2, 5];
  const blocks = new Uint16Array(X * Y * Z).fill(1);
  const r = await window.allay.structures.save({ name: 'E2E floor', size: [X, Y, Z], palette: ['minecraft:air', 'minecraft:stone'], blocks, order: null, dataVersion: null });
  if (!r.ok) throw new Error(r.error);
  return r.structure.id;
});

test('T-ANIM-3D-12 弯肘、手持物微调、镜头跟随、落地：界面操作、撤销，乱序逐字节一致', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const { app, page } = await launchApp(dir);
  try {
    await ready(page);
    const id = await saveTown(page);
    await dispatch(page, 'animNew', { blank: true, duration: 1, output: { width: 320, height: 180, fps: 24 } });
    const scene = (await dispatch(page, 'animAddScene', {})) as string;
    const town = (await dispatch(page, 'animAddLayer', { type: 'structure', parent: scene })) as string;
    await dispatch(page, 'animUpdateLayer', { layer: town, fields: { structure: id, size: 100 } });
    await dispatch(page, 'animSetPropValues', { layer: town, values: { y: -300 } });
    const hero = (await dispatch(page, 'animAddLayer', { type: 'player', parent: scene })) as string;
    await dispatch(page, 'animUpdateLayer', { layer: hero, fields: { size: 100, items: { mainHand: { id: 'minecraft:iron_sword' } } } });
    const layer = async () => (await doc(page)).layers.find((l) => l.id === hero)!;
    await ready(page);
    const plain = await hash(page, 0.9);

    // 落地：Y 变成站在结构表面上的值，一步撤销
    const y0 = (await layer()).props.y;
    await page.getByTestId('anim-role-ground').click();
    await expect.poll(async () => (await layer()).props.y).not.toEqual(y0);
    const y = (await layer()).props.y as number;
    // 平台底面在 −300、两格高，脚踩在 −100 上
    expect(y).toBeCloseTo(-100 + (ROLES.player.size[1] * 100) / 2, 1);
    await dispatch(page, 'undo');
    expect((await layer()).props.y).toEqual(y0);
    // 整段贴地：一路都是平的，只写一个数
    await page.getByTestId('anim-role-ground-path').click();
    await expect.poll(async () => (await layer()).props.y).toBe(y);

    // 弯肘：选右臂后出现，改成 90
    await page.getByTestId('anim-role-joint').click();
    await page.getByRole('option', { name: /右臂|Right arm/i }).click();
    await expect(page.getByTestId('anim-prop-rightElbow')).toBeVisible();
    await dispatch(page, 'animSetKeyframe', { layer: hero, prop: 'rightElbow', t: 0, v: 0 });
    await dispatch(page, 'animSetKeyframe', { layer: hero, prop: 'rightElbow', t: 1, v: 110 });
    // 微调：展开后有七条
    await expect(page.getByTestId('anim-prop-mainHandScale')).toHaveCount(0);
    await page.getByTestId('anim-role-mainHand-tune').click();
    await expect(page.getByTestId('anim-prop-mainHandScale')).toBeVisible();
    await dispatch(page, 'animSetKeyframe', { layer: hero, prop: 'mainHandScale', t: 0, v: 1 });
    await dispatch(page, 'animSetKeyframe', { layer: hero, prop: 'mainHandScale', t: 1, v: 1.6 });
    await ready(page);
    expect(await hash(page, 0.9)).not.toBe(plain);
    await archiveShot(page, test.info().outputPath('scene-pose.png'));

    // 镜头：打开跟随时键上的位置换算成相对目标的
    await dispatch(page, 'animUpdateDoc', { camera: { type: 'perspective', fov: 30, motion: { keys: [{ t: 0, x: 60, y: 40, z: 0, pitch: 0, yaw: 0, roll: 0, orbit: 0, fov: 30 }], target: hero } } });
    await ready(page);
    await page.getByTestId('anim-back-to-doc').click();
    await page.getByTestId('anim-camera-follow').click();
    await expect.poll(async () => { const c = (await doc(page)).camera; return c.type === 'perspective' && [c.motion?.follow, c.motion?.keys[0]?.y]; }).toEqual([true, expect.closeTo(40 - y, 1)]);
    await ready(page);
    const order = [await hash(page, 0), await hash(page, 0.5), await hash(page, 0.9)];
    expect([await hash(page, 0.9), await hash(page, 0), await hash(page, 0.5)]).toEqual([order[2], order[0], order[1]]);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-ANIM-112 场景里放文字：放进去变成立体字，厚度能改能撤销', async () => {
  test.setTimeout(90_000);
  const dir = makeUserDataDir();
  const { app, page } = await launchApp(dir);
  try {
    await ready(page);
    await dispatch(page, 'animNew', { blank: true, duration: 1, output: { width: 320, height: 180, fps: 24 } });
    const scene = (await dispatch(page, 'animAddScene', {})) as string;
    const id = (await dispatch(page, 'animAddLayer', { type: 'text', parent: scene })) as string;
    const text = async () => (await doc(page)).layers.find((l) => l.id === id)!;
    expect(await text()).toMatchObject({ type: 'text', parent: scene });
    await dispatch(page, 'animUpdateLayer', { layer: id, fields: { text: 'HI', size: 40 } });
    await dispatch(page, 'animSetPropValues', { layer: id, values: { rotY: 50 } });
    await page.getByTestId('anim-layer').filter({ hasText: /文字|Text/ }).first().click();
    await ready(page);
    const one = await hash(page, 0.5);
    await page.getByTestId('anim-text-depth').getByRole('textbox').fill('6');
    await page.keyboard.press('Enter');
    await expect.poll(async () => { const l = await text(); return l.type === 'text' && l.depth; }).toBe(6);
    await ready(page);
    expect(await hash(page, 0.5)).not.toBe(one);
    await dispatch(page, 'undo');
    await expect.poll(async () => { const l = await text(); return l.type === 'text' && l.depth; }).toBeUndefined();
    await ready(page);
    expect(await hash(page, 0.5)).toBe(one);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-ANIM-104 三维场景自己的镜头：打开、打关键帧、时间轴里挪动、关掉和撤销，保存的文档一致', async () => {
  test.setTimeout(90_000);
  const dir = makeUserDataDir();
  const { app, page } = await launchApp(dir);
  try {
    await ready(page);
    await dispatch(page, 'animNew', { blank: true, duration: 2, output: { width: 160, height: 96, fps: 30 } });
    await page.getByTestId('anim-add-layer').click();
    await page.getByTestId('anim-add-scene').click();
    const lens = async () => (await doc(page)).layers.flatMap((l) => (l.type === 'group' && l.camera ? [l.camera] : []))[0];
    await page.getByTestId('anim-scene-camera').click();
    expect(await lens()).toEqual({ type: 'perspective', fov: 30 });
    await expect(page.getByTestId('anim-camera-track')).toHaveCount(0);

    await page.getByTestId('anim-camera-start').click();
    await expect(page.getByTestId('anim-camera-track')).toHaveAttribute('data-scene', /.+/);
    await seek(page, 1);
    await page.locator('input[data-testid="anim-camera-yaw"], [data-testid="anim-camera-yaw"] input').first().fill('25');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await lens())?.motion?.keys.map((k) => [k.t, k.yaw])).toEqual([[0, 0], [1, 25]]);
    expect((await doc(page)).camera).toEqual({ type: 'ortho' });

    // 时间轴里用方向键挪一帧，场景仍然选中
    await page.getByTestId('anim-camera-point').nth(1).focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await lens())?.motion?.keys[1]?.t).toBeCloseTo(31 / 30, 6);
    await expect(page.getByTestId('anim-scene-camera')).toBeChecked();

    await page.getByTestId('anim-scene-camera').click();
    expect(await lens()).toBeUndefined();
    await dispatch(page, 'undo');
    await expect.poll(async () => (await lens())?.motion?.keys.length).toBe(2);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-ANIM-SHOTS 新增机位、独立预览、切镜、拖动、撤销和重开，导出范围无重复帧', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const file = join(dir, 'shots.allay');
  const { app, page } = await launchApp(dir, { ALLAY_E2E_PROJECT_PATH: file });
  try {
    await ready(page);
    await dispatch(page, 'animNew', { blank: true, duration: 2, output: { width: 320, height: 180, fps: 30 } });
    const scene = (await dispatch(page, 'animAddScene', {})) as string;
    const box = await dispatch(page, 'animAddLayer', { type: 'block', parent: scene });
    await dispatch(page, 'animSetKeyframe', { layer: box, prop: 'x', t: 0, v: -100 });
    await dispatch(page, 'animSetKeyframe', { layer: box, prop: 'x', t: 2, v: 100 });
    await page.getByTestId('anim-layer').filter({ hasText: /三维场景|3D scene/i }).first().click();
    await page.getByTestId('anim-scene-camera').click();
    const original = await doc(page);
    await seek(page, 1);
    await ready(page);
    const wide = await hash(page, 1);
    await page.getByTestId('anim-shot-toggle').click();
    await page.getByTestId('anim-shot-framing').click();
    await page.getByRole('option', { name: /^(全景|Wide shot)$/ }).click();
    await page.getByTestId('anim-shot-add').click();
    await expect(page.getByTestId('stage-view-note')).toBeVisible();
    await expect(page.getByTestId('anim-shot-card')).toHaveCount(1);
    await ready(page);
    const side = await hash(page, 1);
    expect(side).not.toBe(wide);
    await page.getByTestId('stage-view-note').getByRole('button').click();
    await expect.poll(() => hash(page, 1)).toBe(wide);
    await page.getByTestId('anim-shot-preview').click();
    await page.getByRole('option', { name: /^(机位|Camera) 2$/ }).click();
    await expect.poll(() => hash(page, 1)).toBe(side);
    await page.getByTestId('anim-shot-cut').click();
    await expect(page.getByTestId('stage-view-note')).toHaveCount(0);
    await expect(page.getByTestId('anim-shot-card').locator('canvas')).toHaveCount(2, { timeout: 30_000 });
    await expect(page.getByTestId('anim-shot-segment')).toHaveCount(2);
    const saved = await doc(page);
    expect(saved.layers.find((l) => l.id === box)).toEqual(original.layers.find((l) => l.id === box));
    const boundary = page.getByTestId('anim-shot-boundary');
    await boundary.scrollIntoViewIfNeeded();
    const r = (await boundary.boundingBox())!;
    const width = (await page.getByTestId('anim-ruler').boundingBox())!.width;
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width / 2 + width / 6, r.y + r.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => Number(await boundary.getAttribute('aria-valuenow'))).toBeCloseTo(40 / 30, 6);
    expect((await doc(page)).layers.find((l) => l.id === box)).toEqual(original.layers.find((l) => l.id === box));
    await ready(page);
    expect(await hash(page, 1)).toBe(wide);
    await dispatch(page, 'undo');
    expect(await doc(page)).toEqual(saved);
    await ready(page);
    expect(await hash(page, 1)).toBe(side);
    await boundary.press('ArrowRight');
    await expect.poll(async () => Number(await boundary.getAttribute('aria-valuenow'))).toBeCloseTo(31 / 30, 6);
    await dispatch(page, 'undo');
    await dispatch(page, 'saveProject');
    await expect(page.getByTestId('project-name')).toHaveText('shots');
    await dispatch(page, 'newProject');
    await dispatch(page, 'openProject');
    await ready(page);
    expect(await doc(page)).toEqual(saved);
    expect(await hash(page, 1)).toBe(side);
    await page.getByTestId('topbar-export').click();
    await page.getByTestId('export-range').click();
    await page.getByTestId('export-range-shot-0').click();
    await expect(page.getByTestId('export-range-hint')).toContainText('0–29');
    await page.getByTestId('export-range').click();
    await page.getByTestId('export-range-shot-1').click();
    await expect(page.getByTestId('export-range-hint')).toContainText('30–60');
    await expect(page.getByTestId('export-add-shots')).toBeVisible();
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-ANIM-SHOTS-EXPORT 分镜实际导出两份 PNG 序列，拼接后逐帧与全片一致，切点像素与预览相同', async () => {
  test.setTimeout(90_000);
  const dir = makeUserDataDir();
  const out = join(dir, 'exports');
  mkdirSync(out);
  const { app, page } = await launchApp(dir, { ALLAY_E2E_EXPORT_TARGET: out, ALLAY_FFMPEG: requirePinnedFfmpeg() });
  try {
    await ready(page);
    const output = { width: 192, height: 108, fps: 24 };
    await dispatch(page, 'animNew', { blank: true, duration: 0.25, output });
    const camera = { type: 'perspective', fov: 40 };
    const side = { ...camera, motion: { keys: [{ t: 0, x: 500, fov: 40 }] } };
    const shots = { main: 'A', cameras: [{ id: 'b', name: 'B', camera: side }], cuts: [{ t: 0, camera: 'main' }, { t: 3 / 24, camera: 'b' }] };
    const text = JSON.stringify({
      ...(await doc(page)),
      layers: [
        { id: 's', name: 'Scene', type: 'group', composite: true, scene3d: true, props: {}, camera, shots },
        { id: 'box', name: 'Box', type: 'block', parent: 's', block: 'minecraft:stone', size: 320, props: { x: { keys: [{ t: 0, v: -60 }, { t: 0.25, v: 60 }] } } },
      ],
    });
    expect(await dispatch(page, 'animSetText', { text })).toMatchObject({ ok: true });
    await ready(page);
    const alpha = (index: number) => page.evaluate(async (i) => (await window.__allayTest!.previewPixel(i / 24, 0.5, 0.5))[3], index);
    const expected = [await alpha(2), await alpha(3)];
    expect(expected).toEqual([255, 0]);
    await page.getByTestId('topbar-export').click();
    await page.getByTestId('export-preset-png-sequence').click();
    await page.getByTestId('export-quality-standard').click();
    await page.getByTestId('export-filename').fill('full');
    await page.getByTestId('export-queue-add').click();
    await page.getByTestId('export-add-shots').click();
    await expect(page.getByTestId('export-queue-item')).toHaveCount(3);
    await page.getByTestId('export-start').click();
    await expect(page.getByTestId('export-result')).toHaveAttribute('data-kind', 'done', { timeout: 40_000 });
    const files = (dir: string) => readdirSync(join(out, dir)).sort().map((file) => join(out, dir, file));
    const clips = readdirSync(out).filter((name) => name !== 'full').sort().map(files);
    const whole = files('full');
    expect(whole).toHaveLength(7);
    expect(clips.map((part) => part.length)).toEqual([3, 4]);
    for (const [i, file] of clips.flat().entries()) expect(readFileSync(file).equals(readFileSync(whole[i]!)), `第 ${i} 帧`).toBe(true);
    const center: number[] = [];
    for (const file of [clips[0]!.at(-1)!, clips[1]![0]!]) {
      await decodeAllRgba(file, output.width * output.height * 4, (rgba) => void center.push(rgba[(54 * 192 + 96) * 4 + 3]!));
    }
    expect(center).toEqual(expected);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-ANIM-FEET 踩实步伐：从结构的台阶上走过，两只脚各踩一级、Y 换成关键帧，一步撤销，乱序逐字节一致', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const { app, page } = await launchApp(dir);
  try {
    await ready(page);
    // 走向 +z：平地 3 格，抬高一格 3 格，再下来
    const id = await page.evaluate(async () => {
      const [X, Y, Z] = [3, 2, 9];
      const blocks = Uint16Array.from({ length: X * Y * Z }, (_, i) => (i < X * Z || Math.floor((i - X * Z) / X / 3) === 1 ? 1 : 0));
      const r = await window.allay.structures.save({ name: 'E2E steps', size: [X, Y, Z], palette: ['minecraft:air', 'minecraft:stone'], blocks, order: null, dataVersion: null });
      if (!r.ok) throw new Error(r.error);
      return r.structure.id;
    });
    await dispatch(page, 'animNew', { blank: true, duration: 3, output: { width: 320, height: 180, fps: 24 } });
    const scene = (await dispatch(page, 'animAddScene', {})) as string;
    const steps = (await dispatch(page, 'animAddLayer', { type: 'structure', parent: scene })) as string;
    await dispatch(page, 'animUpdateLayer', { layer: steps, fields: { structure: id, size: 100 } });
    await dispatch(page, 'animSetPropValues', { layer: steps, values: { y: 0 } });
    const low = 100 + (ROLES.player.size[1] * 100) / 2;
    const hero = (await dispatch(page, 'animAddLayer', { type: 'player', parent: scene })) as string;
    await dispatch(page, 'animUpdateLayer', { layer: hero, fields: { size: 100, action: 'walk', speed: 1.5 } });
    await dispatch(page, 'animSetPropValues', { layer: hero, values: { y: low } });
    await dispatch(page, 'animSetKeyframe', { layer: hero, prop: 'z', t: 0, v: -400 });
    await dispatch(page, 'animSetKeyframe', { layer: hero, prop: 'z', t: 3, v: 400 });
    const before = await doc(page);
    const layer = async () => (await doc(page)).layers.find((l) => l.id === hero)!;
    await page.getByTestId('anim-role-joint').click();
    await page.getByRole('option', { name: /右腿|Right leg/i }).click();
    await page.getByTestId('anim-limb-walk').click();
    await expect.poll(async () => typeof (await layer()).props.y).toBe('object');
    const values = ((await layer()).props.y as { keys: { v: number }[] }).keys.map((k) => k.v);
    expect(Math.min(...values)).toBeCloseTo(low, 0);
    expect(Math.max(...values)).toBeCloseTo(low + 100, 0);
    await ready(page);
    const frames = [0.5, 1.5, 2.5];
    const forward: string[] = [];
    for (const t of frames) forward.push(await hash(page, t));
    expect(new Set(forward).size).toBe(3);
    const back: string[] = [];
    for (const t of [...frames].reverse()) back.unshift(await hash(page, t));
    expect(back).toEqual(forward);
    await dispatch(page, 'undo');
    expect(await doc(page)).toEqual(before);
  } finally {
    await app.close().catch(() => undefined);
    removeUserDataDir(dir);
  }
});

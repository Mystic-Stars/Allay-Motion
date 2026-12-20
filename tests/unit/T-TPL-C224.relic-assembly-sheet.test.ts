// C224 珍藏制法单 allay.builtin.relic-assembly-sheet 的验收测试（docs/templates/relic-assembly-sheet.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测按参考片 104 量的事件帧、两组预设和纯函数性质。
// 任务卡原写的“剪影逐项上色、steps 2–4”与参考片不符，按计划以参考片为准，四条验收按参考片里的事件改写（见文档第 3 节）。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it, vi } from 'vitest';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { archAt } from '../../packages/templates/relic-assembly-sheet/src/arch';
import { backdrop } from '../../packages/templates/relic-assembly-sheet/src/backdrop';
import { lowerEdgeAt } from '../../packages/templates/relic-assembly-sheet/src/star-reveal';
import { headingAt } from '../../packages/templates/relic-assembly-sheet/src/heading-motion';
import { heading } from '../../packages/templates/relic-assembly-sheet/src/heading';
import { lighting } from '../../packages/templates/relic-assembly-sheet/src/lighting';
import { starLightAt } from '../../packages/templates/relic-assembly-sheet/src/clouds';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { frameAt, itemAt, relicPose, linkAt, PANEL, panelAt, SEG, SLOT_START, slotPopAt, STAR_ROWS, STARS, starBarAt, starFill } from '../../packages/templates/relic-assembly-sheet/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/relic-assembly-sheet/manifest.json', import.meta.url), 'utf8')));

async function drawing() {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const url = new URL('./three.module.js', pathToFileURL(resolve('three')));
  const THREE = (await import(url.href)) as SetupContext['THREE'];
  const rasterize = vi.fn(() => ({ width: 3, height: 5, data: new Uint8Array(15).fill(1) }));
  const create = vi.fn(() => ({ object: new THREE.Group(), width: 44, height: 78, setOpacity: vi.fn() }));
  const ctx = { THREE, scene: new THREE.Group(), stage: { width: 1920, height: 1080, pixelScale: 1 }, text: { rasterize, create } } as unknown as SetupContext;
  return { ctx, rasterize, create };
}

it('T-TPL-C224-11 云纹固定，反光随框和星条移动，重放同一时刻恢复光源位置', async () => {
  const { ctx } = await drawing();
  const lights = lighting(ctx, 1, '#3E1607');
  const { uCloud, uLayout, uBar, uFrame, uRelic, uTint } = lights.uniforms;
  const { width, height, data } = uCloud.value.image;
  if (!(data instanceof Uint8Array)) throw new Error('云纹缺少像素');
  expect([width, height]).toEqual([160, 90]);
  expect([uLayout.value.x, uLayout.value.y]).toEqual([1 / 3, 1 / 3]);
  expect([uTint.value.x, uTint.value.y, uTint.value.z]).toEqual([62, 22, 7]);
  const value = (x: number, y: number) => data[4 * (Math.floor(y / 4) * width + Math.floor(x / 4))]! / 3;
  expect(value(74, 186)).toBeGreaterThan(55);
  expect(value(340, 154)).toBeGreaterThan(value(330, 130) + 14);
  expect(value(406, 330)).toBeGreaterThan(value(466, 330) + 17);
  expect(value(622, 342)).toBeLessThan(10);
  const before = data.slice();
  const sample = (f: number) => {
    const item = itemAt(f);
    lights.update(f, item.x - 31, item.y - 7, starBarAt(f).x, frameAt(f).corners, item.scale);
    return [uFrame, uBar, uRelic].map(({ value: p }) => [p.x, p.y, p.z]);
  };
  const stable = sample(200);
  expect(uBar.value.x + 320).toBeCloseTo(194.83, 1);
  expect(uBar.value.z).toBe(1);
  expect(sample(35)).not.toEqual(stable);
  expect(uBar.value.z).toBe(0);
  expect(starLightAt(65).power).toBeLessThan(starLightAt(76).power);
  expect(sample(200)).toEqual(stable);
  expect(data).toEqual(before);
  const release = vi.spyOn(uCloud.value, 'dispose');
  lights.dispose();
  expect(release).toHaveBeenCalledOnce();
});

it('T-TPL-C224-12 金字按十个起笔点依次显露，末字渐慢，停留段仍有各自的摆动', () => {
  // 分开检查暗笔画和清晰字面。前一帧的最后一个子帧仍不可见，起笔帧的第一个子帧已有墨迹。
  for (const [i, [first, clear, height]] of ([
    [40,43,26], [42,44,21], [44,46,29], [45,47,25], [47,48,20],
    [48,49,16], [51,53,21], [53,56,26], [54,58,22], [57,61,24],
  ] as const).entries()) {
    const at = (f: number) => headingAt(f, i, 10, false);
    expect(at(first - .78125).alpha).toBe(0);
    expect(at(first - .21875).alpha).toBeGreaterThan(0);
    expect(at(first).alpha).toBeLessThan(.05);
    expect(at(clear - 1).alpha).toBeLessThan(at(clear).alpha);
    expect(at(clear).alpha).toBeGreaterThan(.05);
    expect(at(clear).scale * 78.8).toBeCloseTo(height, 4);
  }
  // 金字的红通道为满值，按原尺寸取笔画内部的红色，扣除底色后与线性混合的结果对照。
  for (const [f, i, opacity] of [[40,0,.016], [41,0,.039], [42,0,.059], [43,0,.129], [47,1,.539],
    [48,2,.497], [50,5,.149], [54,5,.598], [62,7,.633], [70,9,.641], [80,9,.887]] as const) {
    expect(Math.abs(headingAt(f, i, 10, false).alpha - opacity), `f${f} #${i}`).toBeLessThan(.03);
  }
  for (const [i, first] of [24, 24, 25, 27, 29, 33].entries()) {
    expect(headingAt(first - .78125, i, 6, true).alpha).toBe(0);
    expect(headingAt(first - .21875, i, 6, true).alpha).toBeGreaterThan(0);
  }
  for (const [f, i, height] of [[43,0,26],[44,0,34.6],[46,0,56],[50,0,76.4],[62,6,65.8],
    [70,9,54.7],[80,9,71],[95,9,77.4],[100,9,78.2],[106,9,78.8]] as const) {
    expect(Math.abs(78.8 * headingAt(f, i, 10, false).scale - height), `f${f} #${i}`).toBeLessThan(.5);
  }
  expect(headingAt(150, 6, 10, false).x - headingAt(57, 6, 10, false).x).toBeCloseTo(9.9, 1);
  expect(headingAt(80, 6, 10, false).angle).toBeGreaterThan(0);
  expect(headingAt(150, 6, 10, false).angle).toBeLessThan(0);
  for (const count of [1, 2, 6, 10, 40]) for (const small of [true, false]) {
    for (let i = 0; i < count; i++) {
      expect(headingAt(106, i, count, small).scale).toBe(1);
      expect(headingAt(100, i, count, small).alpha).toBe(1);
    }
    for (let f = small ? 23 : 39; f <= (small ? 38 : 61); f += .25) {
      const visible = Array.from({ length: count }, (_, i) => headingAt(f, i, count, small).alpha > 0);
      expect(visible.lastIndexOf(true) + 1).toBe(visible.filter(Boolean).length);
    }
  }
});

it('T-TPL-C224-13 标题保留字腔和浅色斜面，选字体及混排时整行交回宿主', async () => {
  const { ctx, rasterize } = await drawing();
  const font = { family: 'embedded:default' };
  const line = heading(ctx, 'CUSTOM TEXT', font, false, '#FFC23A');
  expect(rasterize).not.toHaveBeenCalled();
  expect(line.root.children).toHaveLength(10);
  line.update(39);
  expect(line.root.children.every(c => !c.visible)).toBe(true);
  const first = line.root.children[0];
  if (!(first instanceof ctx.THREE.Mesh) || !(first.material instanceof ctx.THREE.ShaderMaterial)) throw new Error('缺少首字');
  let previous = 0;
  for (const f of [40, 41, 42, 43]) {
    line.update(f);
    expect(line.root.children.filter(c => c.visible)).toHaveLength(f < 42 ? 1 : 2);
    const alpha = Number(first.material.uniforms.opacity!.value);
    expect(alpha).toBeGreaterThan(previous);
    previous = alpha;
  }
  line.update(200);
  const before = line.root.children.map(c => c.position.clone());
  const o = line.root.children[4];
  if (!(o instanceof ctx.THREE.Mesh) || !(o.material instanceof ctx.THREE.ShaderMaterial)) throw new Error('缺少标题网格');
  const shape: unknown = o.material.uniforms.shape!.value;
  if (!(shape instanceof ctx.THREE.DataTexture)) throw new Error('缺少斜面贴图');
  const { width, height, data } = shape.image;
  if (!(data instanceof Uint8Array)) throw new Error('缺少字面像素');
  expect([width, height]).toEqual([28, 40]);
  const sample = (x: number, channel: number) => data[(width * 20 + x) * 4 + channel]!;
  expect(sample(0, 0)).toBeGreaterThan(sample(5, 0));
  expect(sample(5, 3)).toBe(255);
  expect(sample(14, 3)).toBe(0);
  expect(sample(18, 3)).toBe(255);
  // 沿笔画法线量亮暗交界，不能用阈值切掉浅色横笔的两端。
  expect(sample(1, 0)).toBeGreaterThan(sample(1, 1));
  expect(sample(0, 1)).toBeGreaterThan(sample(1, 1));
  // O 的两条直边受光相同，但右上与左下的拐角比另两个拐角亮。
  const white = (x: number, y: number) => data[(width * y + x) * 4 + 1]!;
  expect(white(1, 20)).toBe(white(26, 20));
  expect(white(26, 1)).toBeGreaterThan(white(1, 1));
  expect(white(1, 38)).toBe(white(26, 1));
  expect(white(26, 38)).toBe(white(1, 1));
  for (const [i, w] of [[3, 53.42], [6, 53.42], [9, 53.31]] as const) {
    const t = line.root.children[i];
    if (!(t instanceof ctx.THREE.Mesh) || !(t.geometry instanceof ctx.THREE.PlaneGeometry)) throw new Error('缺少横笔');
    expect(Math.abs(t.geometry.parameters.width * t.scale.x - w)).toBeLessThan(.15);
  }
  const cross = line.root.children[8];
  if (!(cross instanceof ctx.THREE.Mesh) || !(cross.material instanceof ctx.THREE.ShaderMaterial)) throw new Error('缺少交叉笔画');
  const map: unknown = cross.material.uniforms.shape!.value;
  if (!(map instanceof ctx.THREE.DataTexture) || !(map.image.data instanceof Uint8Array)) throw new Error('缺少交叉笔画像素');
  // X 右侧腰口只断一格，第六行已重新连上。
  expect(map.image.data[(18 * 28 + 25) * 4 + 3]).toBe(0);
  expect(map.image.data[(22 * 28 + 25) * 4 + 3]).toBe(255);
  line.update(62);
  line.update(200);
  expect(line.root.children.map(c => c.position)).toEqual(before);
  const release = vi.spyOn(shape, 'dispose');
  line.dispose();
  expect(release).toHaveBeenCalledOnce();
  heading(ctx, 'R星', font, true, '#FFFFFF').dispose();
  heading(ctx, 'RELICS', { family: 'minecraft:default' }, true, '#FFFFFF').dispose();
  heading(ctx, '', font, false, '#FFC23A').dispose();
  expect(rasterize).toHaveBeenCalledTimes(8);
});

it('T-TPL-C224-14 弧面两翼分别跟踪入退场，快门内换锚点没有跳变', () => {
  const edge = (f: number, x: number) => {
    const a = archAt(f);
    return (a.apex + 540 + a.sag(3 * (x + .5) - 960)) / 3;
  };
  // 原片棋盘亮度的 55% 处插值，避开物品和白字所挡住的上沿。
  for (const [f, x, y] of [
    [4,320,351.8],[8,100,345.9],[9,560,354.9],[10,60,321],[10,580,343.2],
    [11,40,312.7],[11,600,335.7],[12,40,281.3],[12,620,334],[13,0,307.8],[13,639,335.5],
    [19,639,195],[32,320,3.2],[35,0,64],[35,639,65.7],[62,639,.6],[336,639,1],
    [351,0,79.6],[351,639,81.9],[360,40,276.9],[360,600,290.4],[361,560,312.2],[364,320,346.6],
  ] as const) expect(Math.abs(edge(f, x) - y), `f${f} x${x}`).toBeLessThanOrEqual(1);
  for (const [f, left, right] of [
    [4,237,410],[5,190,450],[6,152,481],[7,120,509],[8,92,536],[9,65,562],
    [10,41,586],[11,20,607],[12,0,627],[13,0,639],[360,0,630],[361,43,584],
    [362,94,533],[363,147,485],[364,218,429],
  ] as const) {
    const xs = Array.from({ length: 640 }, (_, x) => x).filter(x => edge(f, x) < 359.5);
    expect(Math.abs(xs[0]! - left), `f${f} 左`).toBeLessThanOrEqual(1);
    expect(Math.abs(xs.at(-1)! - right), `f${f} 右`).toBeLessThanOrEqual(1);
  }
  for (const x of [0, 320, 639]) {
    for (const f of [31, 32, 351, 352]) expect(Math.abs(edge(f - 1e-6, x) - edge(f + 1e-6, x))).toBeLessThan(.001);
    for (const f of [63, 200, 335]) for (const dt of [-.21875, .21875]) expect(edge(f + dt, x)).toBeLessThan(0);
  }
});

it('T-TPL-C224-15 底板和裁切共用弧面参数，冷色底保留蓝调，空槽关闭暖光', async () => {
  const { ctx } = await drawing();
  const layer = backdrop(ctx, 1, '#1E1430');
  const [sheet, clip] = ctx.scene.children;
  if (!(sheet instanceof ctx.THREE.Mesh) || !(clip instanceof ctx.THREE.Mesh)
    || !(sheet.material instanceof ctx.THREE.ShaderMaterial) || !(clip.material instanceof ctx.THREE.ShaderMaterial)) throw new Error('缺少弧面');
  const u = sheet.material.uniforms;
  expect(clip.material.colorWrite).toBe(false);
  expect(clip.material.depthWrite).toBe(true);
  for (const key of ['uRadius', 'uOrigin', 'uPower', 'uSlope', 'uAA', 'uEdge']) expect(u[key]).toBe(clip.material.uniforms[key]);
  const sample = (f: number) => layer.update(f, f > 0, 0, 0, 0, 1, 0);
  for (const f of [62, 63 - .21875, 200, 335 + .21875, 336, 10]) {
    sample(f);
    expect(u.uEdge!.value).toBe(f <= 62 || f >= 336 ? 1 : 0);
  }
  const a = archAt(10);
  expect(u.uOrigin!.value).toEqual(new ctx.THREE.Vector2(a.center, a.apex));
  expect(u.uSlope!.value).toEqual(new ctx.THREE.Vector3(a.tilt, a.cubic, a.quintic));
  expect(u.uTint!.value).toEqual(new ctx.THREE.Vector3(30, 20, 48));
  expect(u.uRelic!.value).toMatchObject({ z: 0 });
  sample(0);
  expect([sheet.visible, clip.visible]).toEqual([false, false]);
  sample(10);
  expect(u.uOrigin!.value).toEqual(new ctx.THREE.Vector2(a.center, a.apex));
  const release = vi.spyOn(sheet.geometry, 'dispose');
  layer.dispose();
  expect(release).toHaveBeenCalledOnce();
});

it('T-TPL-C224-16 下框右沿按独立的横截面推进，字面旋转时字心留在实测轨迹上', async () => {
  for (const [f, edge] of [[70,13],[71,44],[72,48],[75,86],[76,89],[77,111],[82,119]] as const) {
    expect(lowerEdgeAt(f)).toBe(edge);
  }
  for (let f = 68; f < 84; f += .125) expect(lowerEdgeAt(f + .125)).toBeGreaterThanOrEqual(lowerEdgeAt(f));
  const { ctx } = await drawing();
  const line = heading(ctx, 'CUSTOM TEXT', { family: 'embedded:default' }, false, '#FFC23A');
  for (const [f, i, x, y, angle] of [
    [200,0,643,203.5,.1], [150,6,1082.4,203,1.7], [200,8,1204.7,207.1,-2.2], [200,9,1271.7,203.9,-1.6],
    [125,1,701.5,205.8,-1.1], [150,7,1141.8,205,-1.1], [310,2,768,201.5,-.8], [335,8,1208.8,205,-.4],
  ] as const) {
    line.update(f);
    const glyph = line.root.children[i]!;
    const offset = 38 / 2;
    const p = headingAt(f, i, 10, false);
    expect(960 + glyph.position.x - offset * Math.sin(glyph.rotation.z)).toBeCloseTo(p.cx + p.x, 4);
    expect(204 - glyph.position.y - offset * Math.cos(glyph.rotation.z)).toBeCloseTo(p.cy + p.y, 4);
    expect(Math.abs(p.cx + p.x - x)).toBeLessThan(.25);
    expect(Math.abs(p.cy + p.y - y)).toBeLessThan(.25);
    expect(Math.abs(-glyph.rotation.z * 180 / Math.PI - angle)).toBeLessThan(.2);
  }
  line.dispose();
});

it('T-TPL-C224-17 字面长大时背层落差固定，平面从笔画顶端覆盖到投影底端', async () => {
  const { ctx } = await drawing();
  for (const [small, text, back, shadow, samples] of [
    [false, 'CUSTOM TEXT', 23, 38, [[40,6], [43,26], [200,78.8]]],
    [true, 'RELICS', 15, 25, [[24,22], [200,52]]],
  ] as const) {
    const line = heading(ctx, text, { family: 'embedded:default' }, small, '#FFFFFF');
    const glyph = line.root.children[0];
    if (!(glyph instanceof ctx.THREE.Mesh) || !(glyph.material instanceof ctx.THREE.ShaderMaterial)
      || !(glyph.geometry instanceof ctx.THREE.PlaneGeometry)) throw new Error('缺少首字平面');
    const uv = glyph.geometry.getAttribute('uv');
    const pos = glyph.geometry.getAttribute('position');
    const uniforms = glyph.material.uniforms;
    for (const [f, h] of samples) {
      line.update(f);
      expect(uniforms.faceHeight!.value).toBeCloseTo(h, 4);
      expect(uniforms.depthOffset!.value).toBe(back);
      expect(uniforms.shadowOffset!.value).toBe(shadow);
      for (let j = 0; j < pos.count; j++) {
        const y = shadow / 2 - pos.getY(j) * glyph.scale.y;
        expect(y).toBeCloseTo(uv.getY(j) === 1 ? -h / 2 : h / 2 + shadow, 4);
      }
    }
    line.dispose();
  }
});

it('T-TPL-C224-20 小标题按白色笔画量宽高，灰色背层与末字延迟独立', async () => {
  const { ctx } = await drawing();
  const line = heading(ctx, 'RELICS', { family: 'embedded:default' }, true, '#FFFFFF');
  for (const [f, i, h] of [[28,0,50], [30,1,48], [32,2,43], [38,3,46], [40,4,39], [50,5,42], [60,5,50], [70,5,52]] as const) {
    expect(headingAt(f, i, 6, true).scale * 52).toBeCloseTo(h, 4);
  }
  line.update(150);
  expect(line.root.children).toHaveLength(6);
  for (const [i, glyph] of line.root.children.entries()) {
    if (!(glyph instanceof ctx.THREE.Mesh) || !(glyph.material instanceof ctx.THREE.ShaderMaterial)
      || !(glyph.geometry instanceof ctx.THREE.PlaneGeometry)) throw new Error('缺少白字平面');
    expect(glyph.geometry.parameters.width * glyph.scale.x).toBe(i < 3 ? 30 : 35);
    const side: unknown = glyph.material.uniforms.side!.value;
    if (!(side instanceof ctx.THREE.Color)) throw new Error('缺少白字背层颜色');
    expect(side.getHexString()).toBe('696665');
  }
  line.dispose();
});

it('T-TPL-C224-19 改选描边、下划线、斜体或字体阴影时保留宿主样式及独立背层', async () => {
  for (const style of [{ outline: '#DC963F' }, { underline: true }, { italic: true }, { shadow: true }]) {
    const { ctx, rasterize, create } = await drawing();
    const font = { family: 'embedded:default', ...style };
    const line = heading(ctx, 'C', font, false, '#FFC23A');
    expect(rasterize).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledTimes(3);
    expect(create).toHaveBeenNthCalledWith(1, expect.objectContaining({ font, color: '#FFC23A' }));
    const layer = (i: number) => {
      const result = create.mock.results[i]!;
      if (result.type !== 'return') throw new Error('缺少宿主文字');
      return result.value;
    };
    const front = layer(0), back = layer(1), shadow = layer(2);
    line.update(43);
    expect(front.setOpacity).toHaveBeenLastCalledWith(headingAt(43, 0, 1, false).alpha);
    expect(front.object.scale.y).toBeCloseTo(26 / 78.8);
    expect(back.object.position.y).toBe(-23);
    expect(shadow.object.position.y).toBe(-38);
    line.update(200);
    expect(front.setOpacity).toHaveBeenLastCalledWith(1);
    expect(shadow.setOpacity).toHaveBeenLastCalledWith(.39);
    expect(back.object.position.y).toBe(-23);
    line.dispose();
  }
});

/** 背景在 x 处的上沿（画面中心为原点，y 向下） */
const topAt = (f: number, x: number) => {
  const a = archAt(f);
  return a.apex + a.sag(x);
};

it('T-TPL-C224-1 物品在背景升起后才冒头；九格在面板到位后按参考片的先后放入', () => {
  expect(itemAt(9).scale).toBe(0);
  expect(itemAt(10).scale).toBeGreaterThan(0);
  // 物品冒头时弧顶已经在它下面（物品是从弧里长出来的）
  expect(topAt(10, 0)).toBeLessThan(itemAt(10).y + 20);
  expect(itemAt(50).scale).toBeCloseTo(1.077, 3);
  expect(itemAt(200).scale).toBe(1);
  // 面板第 32 帧出现，第 42 帧仍在渐显，最早的格第 55 帧
  expect(panelAt(31).visible).toBe(false);
  expect(panelAt(42).opacity).toBeCloseTo(.332, 2);
  expect(panelAt(100).opacity).toBe(1);
  expect(Math.min(...SLOT_START)).toBe(55);
  for (const s of SLOT_START) {
    expect(slotPopAt(s - 1, s - 1, s)).toBe(0);
    expect(slotPopAt(s + 6, s + 6, s)).toBeCloseTo(1.12, 2);
    expect(slotPopAt(s + 30, s + 30, s)).toBe(1);
  }
});

it('T-TPL-C224-2 星级按半颗取整，只画 0–5；框和连线在停留段补齐', () => {
  expect([0, 1, 2, 3, 4].map((i) => starFill(3.5, i))).toEqual([1, 1, 1, 0.5, 0]);
  expect([0, 1, 2, 3, 4].map((i) => starFill(9, i))).toEqual([1, 1, 1, 1, 1]);
  expect([0, 1, 2, 3, 4].map((i) => starFill(-2, i))).toEqual([0, 0, 0, 0, 0]);
  expect([0, 1, 2, 3, 4].map((i) => starFill(1.3, i))).toEqual([1, 0.5, 0, 0, 0]);
  const done = SEG.inEnd;
  expect(frameAt(done)).toEqual({ top: 1, left: 1, corners: 1, bottom: 1, right: .91 });
  expect(linkAt(done)).toBe(.68);
  expect(frameAt(90).right).toBe(1);
  expect(linkAt(100)).toBe(1);
  expect(starBarAt(done).front).toBeLessThan(2 * STARS.pitch);
  expect(starBarAt(100).front).toBeGreaterThan(STARS.w / 2);
  // 第十个可见字进入停留段后还在长大。
  expect(headingAt(done, 9, 10, false).scale).toBeLessThan(1);
  expect(headingAt(94, 9, 10, false).scale).toBeLessThan(1);
  expect(headingAt(95, 9, 10, false).scale).toBeLessThan(1);
  expect(headingAt(105, 9, 10, false).scale).toBeLessThan(1);
  expect(headingAt(106, 9, 10, false).scale).toBe(1);
  expect(headingAt(39, 0, 10, false).alpha).toBe(0);
});

it('T-TPL-C224-7 星条先露出第一颗右尖，横向揭开后右端仍在渐显', () => {
  expect(STAR_ROWS).toEqual([...STAR_ROWS].reverse());
  expect(STAR_ROWS.length).toBe(13);
  expect(STAR_ROWS.slice(0, 7).map(w => Math.round(w * STARS.size / STAR_ROWS.length))).toEqual([4, 11, 18, 18, 33, 41, 48]);
  expect(STARS.h - 2 * STARS.edge).toBe(62);
  expect(starBarAt(61).opening).toBe(0);
  expect(starBarAt(62).opening).toBeGreaterThan(0);
  for (const [f, i] of [[65, 1], [67, 2], [71, 3]] as const) {
    const left = STARS.inset + (i - 2) * STARS.pitch - STARS.size / 2;
    expect(starBarAt(f - 1).front).toBeLessThan(left);
    expect(starBarAt(f).front).toBeGreaterThan(left);
  }
  // 第五颗先露出孤立的左尖，连续前沿还没追上来。
  expect(starBarAt(75 + .21875).tip).toBe(0);
  expect(starBarAt(76 - .21875).tip).toBeGreaterThan(0);
  expect(starBarAt(76).front).toBeLessThan(STARS.inset + 2 * STARS.pitch - STARS.size / 2);
  expect(starBarAt(70).front).toBeGreaterThan(STARS.size / 2);
  expect(starBarAt(90).fade).toBeLessThan(1);
  expect(starBarAt(100).fade).toBe(1);
  for (let f = 59; f < 100; f += .25) {
    const a = starBarAt(f), b = starBarAt(f + .25);
    expect(b.front).toBeGreaterThanOrEqual(a.front);
    expect(b.fade).toBeGreaterThanOrEqual(a.fade);
  }
});

it('T-TPL-C224-9 底板左沿独立缓出，停稳后五颗星的中心和投影对齐', () => {
  for (const [frame, left] of [[64, 476], [65, 473], [67, 468], [70, 462], [76, 454], [80, 450], [86, 446], [90, 444], [100, 443], [335, 443]] as const) {
    expect(960 + starBarAt(frame).x - STARS.w / 2, `f${frame}`).toBeCloseTo(left, 1);
  }
  const center = 960 + starBarAt(200).x + STARS.inset;
  expect([-2, -1, 0, 1, 2].map(i => center + i * STARS.pitch)).toEqual([485, 544.5, 604, 663.5, 723]);
  expect(960 + starBarAt(200).x + STARS.w / 2 + STARS.shadow).toBe(780);
  for (let f = 60; f <= 100; f += .25) {
    expect(starBarAt(f).x).toBeLessThanOrEqual(starBarAt(f - .25).x);
    expect(starBarAt(f).tip).toBeGreaterThanOrEqual(starBarAt(f - .25).tip);
  }
});

it('T-TPL-C224-10 第五颗左尖先于星心揭开，第四颗与第五颗下方的缺口依次收拢', () => {
  for (const [frame, edge] of [[76, 104], [77, 108], [78, 112], [80, 115], [82, 119], [84, 121], [86, 125]] as const) {
    const bar = starBarAt(frame);
    expect(Math.abs(99 + bar.tip - edge), `f${frame}`).toBeLessThanOrEqual(1);
  }
  for (const [frame, edge] of [[76, 80], [80, 89], [82, 92], [84, 94], [90, 102], [96, 113]] as const) {
    expect(Math.abs(starBarAt(frame).upper - edge), `f${frame}`).toBeLessThanOrEqual(2);
  }
  expect(starBarAt(83).notch).toBeGreaterThan(0);
  expect(starBarAt(84).notch).toBe(0);
  expect(starBarAt(99).lastHole).toBeGreaterThan(0);
  expect(starBarAt(100).lastHole).toBe(0);
  for (let f = 72; f <= 100; f += .125) {
    const a = starBarAt(f), b = starBarAt(f + .125);
    expect(b.upper).toBeGreaterThanOrEqual(a.upper);
    expect(b.notch).toBeLessThanOrEqual(a.notch);
    expect(b.lastHole).toBeLessThanOrEqual(a.lastHole);
  }
});

it('T-TPL-C224-3 两组预设：标准演示和下界合金五星，第二组实际换了物品和星级', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, netherite] = manifest.presets!.map((p) => applyPreset(manifest.params!, p, { locale }));
    expect(standard!.result).toBe('minecraft:golden_axe');
    expect(standard!.stars).toBe(3.5);
    expect(standard!.title).toBe(locale === 'en' ? 'CUSTOM TEXT' : '自定义文字');
    expect(standard!.subtitle).toBe(locale === 'en' ? 'RELICS' : '珍藏品');
    expect(netherite!.result).toBe('minecraft:netherite_axe');
    expect(netherite!.stars).toBe(5);
    expect(netherite!.slot5).toBe(standard!.slot5);
    for (const p of [standard!, netherite!]) {
      const saved = { ...p, motionBlur: false };
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(saved)), { locale })).toEqual(saved);
    }
  }
});

it('T-TPL-C224-4 事件前、当、后一帧可复现，乱序回取结果一样；背景整段铺满、收起时从两边往下退', () => {
  const events = [4, 10, 24, 32, 40, 42, 43, ...SLOT_START, 62, 95, SEG.outStart, 351, 360];
  const snap = (f: number) => JSON.stringify([topAt(f, 0), topAt(f, 900), itemAt(f), panelAt(f), frameAt(f), starBarAt(f), SLOT_START.map((s) => slotPopAt(f, f, s)), headingAt(f, 4, 10, false), headingAt(f, 9, 10, false)]);
  const frames = events.flatMap((e) => [e - 1, e, e + 1]);
  const forward = frames.map(snap);
  expect([...frames].reverse().map(snap).reverse()).toEqual(forward);
  // 进入前画面里没有背景，停留时整幅铺满（上沿在画面上边之上）
  expect(topAt(2, 0)).toBeGreaterThan(540);
  for (const f of [70, 200, 335]) for (const x of [-960, 0, 960]) expect(topAt(f, x)).toBeLessThanOrEqual(-540);
  // 收起：两边先往下退，最后弧顶也退出画面
  expect(topAt(345, 960)).toBeGreaterThan(-540);
  expect(topAt(366, 0)).toBeGreaterThan(540);
  for (let f = 336; f < 366; f++) expect(topAt(f + 1, 0)).toBeGreaterThanOrEqual(topAt(f, 0));
});

it('T-TPL-C224-5 九格白边与灰底各自渐显，停留时槽距和外沿对齐', () => {
  const green = (a: number) => Math.round(255 * (1.055 * a ** (1 / 2.4) - .055));
  expect(panelAt(31.21875, 31).visible).toBe(false);
  expect(panelAt(31.78125, 32).visible).toBe(true);
  expect(panelAt(31).opacity).toBe(0);
  for (const [f, white, gray] of [[32, 34, 25], [42, 122, 82], [50, 175, 100], [60, 212, 117], [100, 255, 138]] as const) {
    const p = panelAt(f);
    expect(green(p.highlight)).toBe(white);
    expect(green(p.opacity * .25415)).toBe(gray);
  }
  const p = panelAt(200);
  expect((960 + p.x - PANEL.w / 2) / 3).toBeCloseTo(386.67, 1);
  expect((540 + p.y - PANEL.h / 2) / 3).toBe(149.5);
  expect((540 + p.y - PANEL.pitch * 1.5) / 3).toBe(159.5);
  expect((540 + p.y + PANEL.pitch * 1.5) / 3).toBe(269.5);
  expect(PANEL.bevel / 3).toBe(4);
  for (const [f, g] of [[42, 99], [50, 116], [60, 119], [100, 135]] as const) {
    expect(green(panelAt(f).bottom * .24228)).toBe(g);
  }
});

it('T-TPL-C224-6 展示框从右上角逆时针画，底边先于右边完成', () => {
  expect(frameAt(32).top).toBe(1);
  expect(frameAt(32).corners).toBeGreaterThan(0);
  expect(frameAt(38).left).toBeCloseTo(.54);
  expect(frameAt(42).left).toBe(1);
  expect(Math.round(frameAt(50).bottom * 158)).toBe(128);
  expect(frameAt(50).right).toBe(0);
  expect(frameAt(54).bottom).toBe(1);
  expect(frameAt(58).right).toBeCloseTo(.32);
  expect(frameAt(70).right).toBeCloseTo(.74);
  for (let f = 20; f < 100; f++) {
    for (const side of ['top', 'left', 'bottom', 'right'] as const) {
      expect(frameAt(f + 1)[side]).toBeGreaterThanOrEqual(frameAt(f)[side]);
    }
    expect(linkAt(f + 1)).toBeGreaterThanOrEqual(linkAt(f));
  }
});

it('T-TPL-C224-21 保留 383 帧及弧面、星条原取样点，格盘在停留后段独立抬起', () => {
  const p = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  expect(Math.round(win.duration * 60) + 1).toBe(383);
  for (let f = 1; f <= 381; f++) expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 10);
  expect(archAt(3).apex / 3 + 180).toBeCloseTo(361.4, 4);
  for (const f of [365, 366, 367, 381, 382]) expect(topAt(f, 0)).toBeGreaterThan(540);
  expect(panelAt(260).y - panelAt(200).y).toBeCloseTo(-2.75);
  expect(panelAt(280).x - panelAt(200).x).toBeCloseTo(-3.5);
  expect(panelAt(335).y).toBe(panelAt(200).y);
  expect(relicPose(225).dx - relicPose(270).dx).toBe(18);
  expect(itemAt(225)).toEqual(itemAt(270));
});

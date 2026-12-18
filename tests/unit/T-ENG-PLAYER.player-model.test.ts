// 玩家模型（主控 2026-12-08 的 F3，引擎的公共能力）：皮肤布局的贴图坐标、部件的枢轴和尺寸、姿势、背包里跟着鼠标转、站着时手臂摆动。
// 依据：游戏 26.1.2 的皮肤布局和渲染规则（本机核对），期望值按规则另写。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { boxFaces, createPlayerModel, DEFAULT_SKIN_TEXTURE, followMouse, idleArms, loadSkin, normalizeSkin, playerParts, uiEntityMatrix, userSkinTexture } from '../../packages/engine/src/player-model';
import type { SetupContext } from '../../packages/template-sdk/src/index';

// three 是引擎包的依赖、不在仓库根目录：从引擎包解析（同 T-ITEM-GUI），和引擎代码用同一份模块
const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];

const face = (b: Parameters<typeof boxFaces>[0], i: number) => boxFaces(b)[i]!;
const uvBox = (uv: [number, number][]) => {
  const us = uv.map((p) => p[0]);
  const vs = uv.map((p) => p[1]);
  return [Math.min(...us), Math.min(...vs), Math.max(...us), Math.max(...vs)];
};

describe('皮肤布局', () => {
  it('头的六个面：顶 (8,0)、底 (16,0)、右 (0,8)、前 (8,8)、左 (16,8)、后 (24,8)，各 8 × 8', () => {
    const head = playerParts(false).head.boxes[0]!;
    expect(uvBox(face(head, 0).uv)).toEqual([8, 0, 16, 8]);
    expect(uvBox(face(head, 1).uv)).toEqual([16, 0, 24, 8]);
    expect(uvBox(face(head, 2).uv)).toEqual([0, 8, 8, 16]);
    expect(uvBox(face(head, 3).uv)).toEqual([8, 8, 16, 16]);
    expect(uvBox(face(head, 4).uv)).toEqual([16, 8, 24, 16]);
    expect(uvBox(face(head, 5).uv)).toEqual([24, 8, 32, 16]);
    // 前面（模型空间朝 −z）：贴图左边对着 x 小的那边……贴图的四个角按 (u1,v0) (u0,v0) (u0,v1) (u1,v1) 对四个顶点
    const front = face(head, 3);
    expect(front.normal).toEqual([0, 0, -1]);
    expect(front.corners[0]).toEqual([4, -8, -4]);
    expect(front.uv[0]).toEqual([16, 8]);
  });
  it('外套外扩：帽子 0.5、其余 0.25；细手臂 3 像素宽；左手臂和左腿用 1.8 起的新布局', () => {
    const p = playerParts(true);
    expect(p.head.boxes[1]).toMatchObject({ uv: [32, 0], grow: 0.5 });
    expect(p.body.boxes[1]).toMatchObject({ uv: [16, 32], grow: 0.25 });
    expect(p.rightArm).toMatchObject({ pivot: [-5, 2, 0], boxes: [{ uv: [40, 16], from: [-2, -2, -2], size: [3, 12, 4] }, { uv: [40, 32] }] });
    expect(p.leftArm).toMatchObject({ pivot: [5, 2, 0], boxes: [{ uv: [32, 48], size: [3, 12, 4] }, { uv: [48, 48] }] });
    expect(playerParts(false).rightArm.boxes[0]).toMatchObject({ from: [-3, -2, -2], size: [4, 12, 4] });
    expect(p.leftLeg).toMatchObject({ pivot: [1.9, 12, 0], boxes: [{ uv: [16, 48] }, { uv: [0, 48] }] });
    const grown = face(p.head.boxes[1]!, 3).corners[0]!;
    expect(grown).toEqual([4.5, -8.5, -4.5]);
  });
});

describe('整个人', () => {
  const tex = new THREE.DataTexture(new Uint8Array(64 * 64 * 4), 64, 64);
  it('脚底在原点、头顶约 1.875 格高（32 像素 × 0.9375 / 16），身体朝向 0 时脸朝 +z', () => {
    const m = createPlayerModel(tex);
    m.setPose({});
    m.object.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(m.object);
    expect(box.min.y).toBeCloseTo(-0.25 * 0.9375 / 16 + 0.001 * 0.9375, 3);
    expect(box.max.y).toBeCloseTo((32 + 0.5) * 0.9375 / 16 + 0.001 * 0.9375, 3);
    // 头的前面（模型空间 −z）转到世界里朝 +z
    const n = new THREE.Vector3(0, 0, -1).applyMatrix3(new THREE.Matrix3().setFromMatrix4(m.parts.head.matrixWorld)).normalize();
    expect(n.z).toBeCloseTo(1, 6);
    m.setPose({ bodyYaw: 90 });
    m.object.updateMatrixWorld(true);
    const n2 = new THREE.Vector3(0, 0, -1).applyMatrix3(new THREE.Matrix3().setFromMatrix4(m.parts.head.matrixWorld)).normalize();
    // 游戏的 yaw 90 朝西（−x）
    expect(n2.x).toBeCloseTo(-1, 6);
    m.dispose();
  });
  it('部件按 Z、Y、X 的顺序转；头的转动叠在 parts.head 上', () => {
    const m = createPlayerModel(tex);
    m.setPose({ headYaw: 30, headPitch: 10, parts: { rightArm: { x: -90 } } });
    expect(m.parts.head.rotation.order).toBe('ZYX');
    expect(THREE.MathUtils.radToDeg(m.parts.head.rotation.y)).toBeCloseTo(30, 9);
    expect(THREE.MathUtils.radToDeg(m.parts.head.rotation.x)).toBeCloseTo(10, 9);
    expect(THREE.MathUtils.radToDeg(m.parts.rightArm.rotation.x)).toBeCloseTo(-90, 9);
    m.dispose();
  });
});

describe('背包里', () => {
  it('跟着鼠标：atan(偏移 / 40) × 20 度；鼠标在中心时正对着', () => {
    const box = { x0: 0, y0: 0, x1: 49, y1: 70 };
    const c = followMouse(box, 24.5, 35);
    expect(c.bodyYaw).toBe(180);
    for (const k of ['headYaw', 'headPitch', 'tilt'] as const) expect(Math.abs(c[k])).toBe(0);
    const f = followMouse(box, 24.5 - 40, 35 + 40);
    expect(f.headYaw).toBeCloseTo(Math.atan(1) * 20, 9);
    expect(f.bodyYaw).toBeCloseTo(180 + Math.atan(1) * 20, 9);
    expect(f.headPitch).toBeCloseTo(Math.atan(1) * 20, 9);
    expect(f.tilt).toBeCloseTo(-Math.atan(1) * 20, 9);
  });
  it('界面矩阵：原点在画布中心往下 (实体高 / 2 + 0.0625) × s，缩放 (s, s, −s) 后绕 z 半圈', () => {
    const m = uiEntityMatrix(100, 200, 90, 1.8, 0.0625, 0);
    const o = new THREE.Vector3(0, 0, 0).applyMatrix4(m);
    expect(o.x).toBeCloseTo(50, 6);
    expect(o.y).toBeCloseTo(100 + 90 * 0.9625, 6);
    // 实体的 +y（往上）在画布里朝上（y 变小）
    const up = new THREE.Vector3(0, 1, 0).applyMatrix4(m);
    expect(up.y).toBeLessThan(o.y);
  });
  it('站着时手臂摆动：z = cos(age × 0.09) × 0.05 + 0.05，x = sin(age × 0.067) × 0.05（弧度），左右相反', () => {
    const a = idleArms(10);
    expect(THREE.MathUtils.degToRad(a.rightArm.z!)).toBeCloseTo(Math.cos(0.9) * 0.05 + 0.05, 9);
    expect(THREE.MathUtils.degToRad(a.rightArm.x!)).toBeCloseTo(Math.sin(0.67) * 0.05, 9);
    expect(a.leftArm.z).toBeCloseTo(-a.rightArm.z!, 9);
  });
});

describe('皮肤', () => {
  const px = (img: Uint8Array, x: number, y: number) => [...img.subarray((y * 64 + x) * 4, (y * 64 + x) * 4 + 4)];
  it('旧版 64 × 32：左腿、左手臂照右边镜像补上（外侧和内侧对调），身体本体不透明', () => {
    const src = new Uint8Array(64 * 32 * 4);
    const put = (x: number, y: number, v: number) => src.set([v, 0, 0, 255], (y * 64 + x) * 4);
    put(0, 20, 1); // 右腿外侧最左一列
    put(4, 20, 2); // 右腿前面最左一列
    put(7, 20, 3); // 右腿前面最右一列
    put(44, 16, 4); // 右臂顶面最左
    src[(5 * 64 + 5) * 4 + 3] = 0; // 头本体的一个透明像素
    const out = normalizeSkin(64, 32, src)!;
    expect(out).toHaveLength(64 * 64 * 4);
    // 左腿起点 (16, 48)：内侧在 (24, 52)，镜像后最右一列
    expect(px(out, 27, 52)).toEqual([1, 0, 0, 255]);
    expect(px(out, 23, 52)).toEqual([2, 0, 0, 255]);
    expect(px(out, 20, 52)).toEqual([3, 0, 0, 255]);
    // 左臂起点 (32, 48)：顶面 (36, 48) 镜像
    expect(px(out, 39, 48)).toEqual([4, 0, 0, 255]);
    expect(px(out, 5, 5)[3]).toBe(255);
  });
  it('旧版帽子那块一个透明像素都没有时整块当透明；有透明的就照原样', () => {
    const opaque = new Uint8Array(64 * 32 * 4).fill(255);
    expect(px(normalizeSkin(64, 32, opaque)!, 40, 8)[3]).toBe(0);
    const holed = opaque.slice();
    holed[(1 * 64 + 33) * 4 + 3] = 0;
    expect(px(normalizeSkin(64, 32, holed)!, 40, 8)[3]).toBe(255);
    // 新版皮肤的帽子不动
    expect(px(normalizeSkin(64, 64, new Uint8Array(64 * 64 * 4).fill(255))!, 40, 8)[3]).toBe(255);
  });
  it('尺寸不对的不认', () => {
    expect(normalizeSkin(32, 32, new Uint8Array(32 * 32 * 4))).toBeNull();
    expect(normalizeSkin(64, 48, new Uint8Array(64 * 48 * 4))).toBeNull();
  });

  const fakeResources = (have: string[]) => {
    const asked: string[] = [];
    return {
      asked,
      async texture(id: string, _warn: (m: string) => void, optional: boolean) {
        asked.push(id);
        return have.includes(id) || !optional ? new THREE.Texture() : null;
      },
    };
  };
  const ID = 'a'.repeat(64);
  it('用户皮肤：从皮肤库取；不在了退回同一种手臂的默认皮肤并警告；细手臂跟着皮肤的 model', async () => {
    const warns: string[] = [];
    const ok = fakeResources([userSkinTexture(ID)]);
    expect(await loadSkin(ok, { source: 'user', id: ID, model: 'slim' }, undefined, false, (m) => warns.push(m))).toMatchObject({ slim: true });
    expect(ok.asked).toEqual([`skin:${ID}`]);
    expect(warns).toEqual([]);
    const gone = fakeResources([DEFAULT_SKIN_TEXTURE.slim]);
    expect(await loadSkin(gone, { source: 'user', id: ID, model: 'slim' }, undefined, true, (m) => warns.push(m))).toMatchObject({ slim: true });
    expect(gone.asked).toEqual([`skin:${ID}`, DEFAULT_SKIN_TEXTURE.slim]);
    expect(warns).toHaveLength(1);
  });
  it('默认皮肤和 null：粗手臂 steve；opts.slim 能改；可选且取不到时为 null', async () => {
    const r = fakeResources([]);
    expect(await loadSkin(r, null, undefined, true, () => undefined)).toBeNull();
    expect(r.asked).toEqual([DEFAULT_SKIN_TEXTURE.wide]);
    const d = fakeResources([DEFAULT_SKIN_TEXTURE.slim]);
    expect(await loadSkin(d, { source: 'default', model: 'wide' }, true, true, () => undefined)).toMatchObject({ slim: true });
    expect(d.asked).toEqual([DEFAULT_SKIN_TEXTURE.slim]);
  });
});

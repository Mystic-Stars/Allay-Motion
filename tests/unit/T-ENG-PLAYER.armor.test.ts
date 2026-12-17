// 玩家的盔甲层（F3 的扩展）：每个槽位挂在哪些部件、外扩多少、贴图位置和路径，皮革的染色和花纹层，取不到贴图时跳过。
// 期望值按公开的盔甲贴图布局另写（游戏 26.1.2 本机核对）。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { armorBoxes, armorTexture, attachArmor, ELYTRA_TEXTURE, elytraWings, normalizePiece, poseElytra, srgb } from '../../packages/engine/src/player-armor';
import { createPlayerHandle, createPlayerModel, CROUCH } from '../../packages/engine/src/player-model';
import type { SetupContext } from '../../packages/template-sdk/src/index';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];

const summary = (slot: Parameters<typeof armorBoxes>[0]) =>
  Object.fromEntries(Object.entries(armorBoxes(slot)).map(([k, bs]) => [k, bs.map((b) => [b.uv[0], b.uv[1], [...b.from], [...b.size], b.grow ?? 0, b.mirror ?? false])]));

describe('盔甲的长方体', () => {
  it('头盔：头 (0,0) 外扩 1、帽子层 (32,0) 外扩 1.5', () => {
    expect(summary('head')).toEqual({ head: [[0, 0, [-4, -8, -4], [8, 8, 8], 1, false], [32, 0, [-4, -8, -4], [8, 8, 8], 1.5, false]] });
  });
  it('胸甲：身体 (16,16)、两臂 (40,16) 4 宽（左臂镜像），外扩 1', () => {
    expect(summary('chest')).toEqual({
      body: [[16, 16, [-4, 0, -2], [8, 12, 4], 1, false]],
      rightArm: [[40, 16, [-3, -2, -2], [4, 12, 4], 1, false]],
      leftArm: [[40, 16, [-1, -2, -2], [4, 12, 4], 1, true]],
    });
  });
  it('护腿：身体外扩 0.5，两腿 (0,16) 外扩 0.4；靴子：两腿外扩 0.9', () => {
    expect(summary('legs')).toEqual({
      body: [[16, 16, [-4, 0, -2], [8, 12, 4], 0.5, false]],
      rightLeg: [[0, 16, [-2, 0, -2], [4, 12, 4], 0.4, false]],
      leftLeg: [[0, 16, [-2, 0, -2], [4, 12, 4], 0.4, true]],
    });
    expect(summary('feet')).toEqual({
      rightLeg: [[0, 16, [-2, 0, -2], [4, 12, 4], 0.9, false]],
      leftLeg: [[0, 16, [-2, 0, -2], [4, 12, 4], 0.9, true]],
    });
  });
  it('贴图路径：护腿用 humanoid_leggings，皮革的花纹层 _overlay', () => {
    expect(armorTexture('head', 'iron')).toBe('minecraft:entity/equipment/humanoid/iron');
    expect(armorTexture('legs', 'diamond')).toBe('minecraft:entity/equipment/humanoid_leggings/diamond');
    expect(armorTexture('chest', 'leather', true)).toBe('minecraft:entity/equipment/humanoid/leather_overlay');
  });
  it('槽位的写法：材质名或 { material, color }；染色只对皮革，默认 #A06540', () => {
    expect(normalizePiece('gold')).toEqual({ material: 'gold', color: '#A06540', enchanted: false });
    expect(normalizePiece({ material: 'leather', color: '#3355ff' })).toEqual({ material: 'leather', color: '#3355ff', enchanted: false });
    expect(normalizePiece({ material: 'leather', color: 'red' })).toEqual({ material: 'leather', color: '#A06540', enchanted: false });
    expect(normalizePiece({ material: 'iron', enchanted: true })).toEqual({ material: 'iron', color: '#A06540', enchanted: true });
    expect(normalizePiece(null)).toBeNull();
    expect(srgb('#A06540')).toEqual([160 / 255, 101 / 255, 64 / 255]);
  });
});

describe('挂到玩家上', () => {
  const tex = () => new THREE.DataTexture(new Uint8Array(4 * 64 * 32), 64, 32);
  const meshes = (g: InstanceType<typeof THREE.Group>) => g.children.filter((c) => c.name.startsWith('armor:'));
  it('T-ENG-PLAYER-C150-1 单独展示四件装备时不读取皮肤，枢轴和穿在身上时一致', async () => {
    const asked: string[] = [];
    const resources = { texture: async (id: string) => {
      asked.push(id);
      return id.includes('/player/') ? new THREE.DataTexture(new Uint8Array(64 * 64 * 4), 64, 64) : tex();
    } };
    const warn = (message: string) => { throw new Error(message); };
    const pose = { bodyYaw: 27, parts: { rightArm: { x: 38 } } };
    for (const [slot, count] of [['head', 1], ['chest', 3], ['legs', 3], ['feet', 2]] as const) {
      const armor = { [slot]: 'iron' as const };
      asked.length = 0;
      const solo = (await createPlayerHandle(resources, null, { hideBody: true, armor, pose, optional: true }, warn))!;
      expect(asked).toEqual([`minecraft:entity/equipment/${slot === 'legs' ? 'humanoid_leggings' : 'humanoid'}/iron`]);
      const worn = (await createPlayerHandle(resources, null, { armor, pose }, warn))!;
      expect(asked).toContain('minecraft:entity/player/wide/steve');
      function matrices(root: InstanceType<typeof THREE.Group>, bodies: number) {
        root.updateMatrixWorld(true);
        const result: number[][] = [];
        let bodyCount = 0;
        root.traverseVisible((obj) => {
          if (obj.type !== 'Mesh') return;
          if (obj.name === `armor:${slot}`) result.push(obj.matrixWorld.toArray());
          else bodyCount++;
        });
        expect(bodyCount).toBe(bodies);
        expect(result).toHaveLength(count);
        return result;
      }
      const initial = matrices(solo.object, 0);
      expect(initial).toEqual(matrices(worn.object, 6));
      solo.setPose({ crouch: true });
      expect(matrices(solo.object, 0)).not.toEqual(initial);
      solo.setPose(pose);
      expect(matrices(solo.object, 0)).toEqual(initial);
    }
  });
  it('T-ENG-PLAYER-C150-2 缺装备时只警告并留空，不回退到皮肤或物品栏图标', async () => {
    const warnings: string[] = [];
    const handle = await createPlayerHandle({ texture: async () => null }, null,
      { hideBody: true, optional: true, armor: { head: 'iron' } }, (message) => warnings.push(message));
    expect(warnings).toEqual(['armor texture missing: minecraft:entity/equipment/humanoid/iron']);
    expect(handle).not.toBeNull();
    handle!.object.traverse((node) => expect(node.type).not.toBe('Mesh'));
  });
  it('一整套皮革：每件两层（染色的底层 + 花纹），花纹后画；染色在 sRGB 里', async () => {
    const asked: string[] = [];
    const model = createPlayerModel(new THREE.DataTexture(new Uint8Array(4 * 64 * 64), 64, 64));
    await attachArmor({ texture: async (id) => (asked.push(id), tex()) }, model.parts, { head: { material: 'leather', color: '#ff0000' }, chest: 'leather', legs: 'leather', feet: 'leather' }, () => undefined);
    expect(asked).toContain('minecraft:entity/equipment/humanoid_leggings/leather_overlay');
    const head = meshes(model.parts.head);
    expect(head.map((m) => m.renderOrder)).toEqual([1, 2]);
    const tint = ((head[0] as InstanceType<typeof THREE.Mesh>).material as InstanceType<typeof THREE.ShaderMaterial>).uniforms.tint!.value as InstanceType<typeof THREE.Vector3>;
    expect(tint.toArray()).toEqual([1, 0, 0]);
    // 身体上有胸甲和护腿两件，各两层
    expect(meshes(model.parts.body)).toHaveLength(4);
    expect(meshes(model.parts.rightLeg)).toHaveLength(4);
  });
  it('贴图取不到：跳过这一件并记警告；海龟壳只能当头盔', async () => {
    const warnings: string[] = [];
    const model = createPlayerModel(new THREE.DataTexture(new Uint8Array(4 * 64 * 64), 64, 64));
    await attachArmor({ texture: async (id) => (id.includes('iron') ? null : tex()) }, model.parts, { head: 'iron', chest: 'turtle_scute', feet: 'diamond' }, (m) => warnings.push(m));
    expect(meshes(model.parts.head)).toHaveLength(0);
    expect(meshes(model.parts.body)).toHaveLength(0);
    expect(meshes(model.parts.leftLeg)).toHaveLength(1);
    expect(warnings.some((w) => w.includes('iron'))).toBe(true);
    expect(warnings.some((w) => w.includes('turtle'))).toBe(true);
  });
});

describe('鞘翅（ElytraModel、WingsLayer、ElytraAnimationState）', () => {
  const tex = () => new THREE.DataTexture(new Uint8Array(4 * 64 * 32), 64, 32);
  const deg = (r: number) => (r * 180) / Math.PI;
  it('张开程度：0 收拢（x 15°、z −15°），1 平飞（x 20°、z −90°），中间线性；右翅 z 取反；超出范围夹到 0–1', () => {
    const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(deg(v)).toBeCloseTo(b[i]!, 5));
    near(elytraWings(0).left, [15, 0, -15]);
    near(elytraWings(0).right, [15, 0, 15]);
    near(elytraWings(1).left, [20, 0, -90]);
    near(elytraWings(0.5).left, [17.5, 0, -52.5]);
    near(elytraWings(2).left, [20, 0, -90]);
    near(elytraWings(Number.NaN).left, [15, 0, -15]);
  });

  it('穿在胸部：两只翅膀挂在模型根上（不跟身体转）、往背后挪 2 像素、枢轴 (±5, 0, 0)；10×20×2 外扩 1；不画胸甲', async () => {
    const asked: string[] = [];
    const model = createPlayerModel(new THREE.DataTexture(new Uint8Array(4 * 64 * 64), 64, 64));
    const undress = await attachArmor({ texture: async (id) => (asked.push(id), tex()) }, model.parts, { chest: 'elytra' }, () => undefined);
    expect(asked).toEqual([ELYTRA_TEXTURE]);
    expect(model.parts.body.children.filter((c) => c.name.startsWith('armor:'))).toHaveLength(0);
    const root = model.parts.body.parent!.getObjectByName('elytra')!;
    expect(root.position.toArray()).toEqual([0, 0, 2]);
    const left = root.getObjectByName('elytra:left')!;
    const right = root.getObjectByName('elytra:right')!;
    expect(left.position.toArray()).toEqual([5, 0, 0]);
    expect(right.position.toArray()).toEqual([-5, 0, 0]);
    expect(left.rotation.order).toBe('ZYX');
    expect(deg(left.rotation.z)).toBeCloseTo(-15, 5);
    // 左翅的长方体 x −11–1、y −1–21、z −1–3（外扩 1）
    const geom = (left.children[0] as InstanceType<typeof THREE.Mesh>).geometry;
    geom.computeBoundingBox();
    expect(geom.boundingBox!.min.toArray()).toEqual([-11, -1, -1]);
    expect(geom.boundingBox!.max.toArray()).toEqual([1, 21, 3]);
    poseElytra(model.parts, 1);
    expect(deg(right.rotation.z)).toBeCloseTo(90, 5);
    undress();
    expect(model.parts.body.parent!.getObjectByName('elytra')).toBeUndefined();
  });

  it('鞘翅只能穿在胸部；贴图取不到时跳过并记警告', async () => {
    const warnings: string[] = [];
    const model = createPlayerModel(new THREE.DataTexture(new Uint8Array(4 * 64 * 64), 64, 64));
    await attachArmor({ texture: async () => tex() }, model.parts, { head: 'elytra' }, (m) => warnings.push(m));
    expect(warnings.some((w) => w.includes('elytra'))).toBe(true);
    await attachArmor({ texture: async () => null }, model.parts, { chest: 'elytra' }, (m) => warnings.push(m));
    expect(model.parts.body.parent!.getObjectByName('elytra')).toBeUndefined();
    expect(warnings.some((w) => w.includes(ELYTRA_TEXTURE))).toBe(true);
    expect(normalizePiece({ material: 'elytra', enchanted: true })).toEqual({ material: 'elytra', color: '#A06540', enchanted: true });
  });
});

describe('蹲下（HumanoidModel 的 isCrouching、AvatarRenderer 的下移、鞘翅蹲下的样子）', () => {
  const tex = (w: number, h: number) => new THREE.DataTexture(new Uint8Array(4 * w * h), w, h);
  it('身体前倾 0.5、两臂加 0.4，腿往后 4，头下来 4.2、身体和手臂 3.2；整个人矮 2/16 格；站起来全回原样', () => {
    const model = createPlayerModel(tex(64, 64));
    model.object.updateMatrixWorld(true);
    const headStand = model.parts.head.getWorldPosition(new THREE.Vector3());
    model.setPose({ crouch: true, parts: { rightArm: { x: 10 } } });
    const p = model.parts;
    expect(p.body.rotation.x).toBeCloseTo(0.5, 6);
    expect(p.rightArm.rotation.x).toBeCloseTo((10 * Math.PI) / 180 + 0.4, 6);
    expect(p.leftArm.rotation.x).toBeCloseTo(0.4, 6);
    expect(p.rightLeg.position.toArray()).toEqual([-1.9, 12, 4]);
    expect(p.head.position.toArray()).toEqual([0, 4.2, 0]);
    expect(p.body.position.y).toBeCloseTo(3.2, 6);
    expect(p.leftArm.position.toArray().map((v) => +v.toFixed(6))).toEqual([5, 5.2, 0]);
    model.object.updateMatrixWorld(true);
    // 头的枢轴：模型里下来 4.2 像素（× 0.9375 / 16 格），再整个下移 2/16 格
    const headCrouch = p.head.getWorldPosition(new THREE.Vector3());
    expect(headStand.y - headCrouch.y).toBeCloseTo((4.2 * 0.9375) / 16 + CROUCH.drop, 6);
    model.setPose({});
    model.object.updateMatrixWorld(true);
    expect(p.head.getWorldPosition(new THREE.Vector3()).y).toBeCloseTo(headStand.y, 6);
    expect(p.rightLeg.position.toArray()).toEqual([-1.9, 12, 0]);
    expect(p.body.rotation.x).toBe(0);
  });

  it('穿鞘翅蹲下：翅膀 x 40°、y ±5°、z ∓45°，往下 3 像素，elytraSpread 不起作用；站起来按 elytraSpread', async () => {
    const handle = (await createPlayerHandle({ texture: async (id: string) => (id.includes('wings') ? tex(64, 32) : tex(64, 64)) }, null, { armor: { chest: 'elytra' } }, () => undefined))!;
    const left = handle.object.getObjectByName('elytra:left')!;
    const right = handle.object.getObjectByName('elytra:right')!;
    handle.setPose({ crouch: true, elytraSpread: 1 });
    const deg = (r: number) => (r * 180) / Math.PI;
    expect(deg(left.rotation.x)).toBeCloseTo(40, 4);
    expect(deg(left.rotation.y)).toBeCloseTo(5, 4);
    expect(deg(left.rotation.z)).toBeCloseTo(-45, 4);
    expect(deg(right.rotation.y)).toBeCloseTo(-5, 4);
    expect(deg(right.rotation.z)).toBeCloseTo(45, 4);
    expect(left.position.y).toBe(3);
    handle.setPose({ elytraSpread: 1 });
    expect(deg(left.rotation.z)).toBeCloseTo(-90, 4);
    expect(left.position.y).toBe(0);
  });
});


// C103 纸片浮光 allay.builtin.foil-drift（docs/templates/foil-drift.md）。
// 三件物品（默认金胸甲、金护腿、金头盔；盔甲画成穿在身上的立体模型，胸甲照参考片的样子搭）先后弹出来排成一排，
// 停着时一上一下地浮动、像波一样从左往右传过去；每件受光、略微俯视，背后一圈物品自己颜色的柔和光晕（剪影做高斯模糊），
// 地上一块柔和的影子（物品越高影子越淡越窄）。最后先后缩没。轨迹和光晕按参考片量（见 layout.ts）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { lerpKeys, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { itemMap } from '../../_lib/src/split-item';
import { armorFaces, armorOf, armorTextureId, buildArmor } from './armor';
import { blurGrid, haloTexture, rasterFaces, texturePixels, type HaloFace } from './halo';
import { ARMOR_VIEW, HALO, ITEMS, LIGHT, SEG, SHADOW, VIEW, itemScale } from './layout';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;
type Material = InstanceType<SetupContext['THREE']['MeshBasicMaterial']>;

const DEFAULT_ITEMS = ['minecraft:golden_chestplate', 'minecraft:golden_leggings', 'minecraft:golden_helmet'] as const;

/** 影子贴图：横向的柔和椭圆（中心实、往外按高斯淡出），alpha 存在 A 通道 */
const SHADOW_TEX = 64;

interface Entry {
  i: number;
  group: Object3D;
  model: Object3D;
  shadow: Object3D;
  shadowMat: Material;
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, scene, stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.608), num(params.hold, 2.175), num(params.outDuration, 0.325));
    const k = (stage.height / 1080) * num(params.scale, 1);
    const own: { dispose(): void }[] = [];

    // 透视相机：z = 0 平面正好填满画面，物品立在 z = 0 上
    ctx.setCamera(ctx.createStageCamera({ fov: VIEW.fov }));
    scene.add(new THREE.AmbientLight(0xffffff, LIGHT.ambient));
    const lamp = new THREE.PointLight(0xffffff, LIGHT.intensity, 0, 0);
    lamp.position.set(LIGHT.x * k, LIGHT.y * k, LIGHT.z * k);
    scene.add(lamp);

    // 物品换成受光的材质（保留贴图、顶点色里的侧壁明暗）
    const lit = (o: Object3D) => {
      o.traverse((c) => {
        if (!(c instanceof THREE.Mesh)) return;
        const old = c.material;
        if (!(old instanceof THREE.MeshBasicMaterial)) return;
        if (!c.geometry.getAttribute('normal')) c.geometry.computeVertexNormals();
        const mat = new THREE.MeshLambertMaterial({ map: old.map, vertexColors: old.vertexColors, alphaTest: old.alphaTest, transparent: old.transparent, side: old.side });
        own.push(mat);
        c.material = mat;
      });
    };

    const quad = new THREE.PlaneGeometry(1, 1);
    own.push(quad);
    const shData = new Uint8Array(SHADOW_TEX * SHADOW_TEX * 4);
    for (let y = 0; y < SHADOW_TEX; y++) {
      for (let x = 0; x < SHADOW_TEX; x++) {
        const u = ((x + 0.5) / SHADOW_TEX - 0.5) * 2;
        const v = ((y + 0.5) / SHADOW_TEX - 0.5) * 2;
        const d = Math.max(0, Math.hypot(u, v) - 0.45) / 0.55;
        const o = (y * SHADOW_TEX + x) * 4;
        shData[o] = shData[o + 1] = shData[o + 2] = 0;
        shData[o + 3] = Math.round(255 * Math.exp(-4 * d * d) * (d < 1 ? 1 : 0));
      }
    }
    const shTex = new THREE.DataTexture(shData, SHADOW_TEX, SHADOW_TEX, THREE.RGBAFormat);
    shTex.magFilter = THREE.LinearFilter;
    shTex.minFilter = THREE.LinearFilter;
    shTex.needsUpdate = true;
    own.push(shTex);

    const glowOn = params.glow !== false;
    const entries: Entry[] = [];
    for (let i = 0; i < ITEMS.length; i++) {
      const spec = ITEMS[i]!;
      const id = str(params[`item${i + 1}`], DEFAULT_ITEMS[i]!).trim();
      if (id === '') continue;
      const handle = await ctx.resources.item(id);

      // 影子：贴地不动，越高越淡越窄
      const shadowMat = new THREE.MeshBasicMaterial({ map: shTex, color: 0x000000, transparent: true, depthWrite: false });
      own.push(shadowMat);
      const shadow = new THREE.Mesh(quad, shadowMat);
      shadow.position.set((spec.x - 960) * k, (540 - SHADOW.y) * k, -60 * k);
      shadow.renderOrder = -2;
      scene.add(shadow);

      const group = new THREE.Group();
      scene.add(group);
      // 盔甲按穿在身上的立体模型画（参考片就是这样）；别的物品是带厚度的立体物品模型
      const armor = armorOf(id);
      const armorTex = armor ? await ctx.resources.texture(armorTextureId(armor.slot, armor.material), { optional: true }) : null;
      let model: Object3D;
      // 光晕的剪影：模型朝镜头的面（模型单位）、一个模型单位多少参考片像素、模型原点相对物品中心挪了多少、贴图像素
      let haloSrc: { faces: HaloFace[]; unit: number; shift: number; px: ReturnType<typeof texturePixels> } | null = null;
      if (armor && armorTex) {
        const view = ARMOR_VIEW[armor.slot];
        const inner = buildArmor(ctx, armor.slot, armorTex, armor.material === 'leather' ? '#A06540' : null, own);
        inner.position.y = view.shift;
        model = new THREE.Group();
        model.add(inner);
        model.scale.setScalar(view.unit * k);
        haloSrc = { faces: armorFaces(armor.slot), unit: view.unit, shift: view.shift, px: texturePixels(armorTex) };
      } else {
        model = handle.single({ view: 'model' });
        lit(model);
        model.scale.set(spec.size * k, spec.size * k, spec.size * k * VIEW.thickness);
        const map = itemMap(ctx, handle);
        const px = texturePixels(map);
        if (px) {
          const face: HaloFace = { corners: [[-0.5, 0.5, 0], [0.5, 0.5, 0], [0.5, -0.5, 0], [-0.5, -0.5, 0]], uv: [[0, 0], [px.w, 0], [px.w, px.h], [0, px.h]], normal: [0, 0, 1] };
          haloSrc = { faces: [face], unit: spec.size, shift: 0, px };
        }
      }
      model.rotation.set(VIEW.pitch, 0, 0);
      group.add(model);
      // 光晕：模型正面剪影（贴图的颜色）做高斯模糊的一张贴图，垫在模型后面（模型不左右转，剪影不变，setup 里算一次）；
      // 先画光晕、再画模型（两者都在透明队列里，按 renderOrder 排）
      if (glowOn && haloSrc?.px) {
        const grid = blurGrid(rasterFaces(haloSrc.faces, VIEW.pitch, haloSrc.unit, haloSrc.px, HALO.cell, HALO.margin), HALO.sigma / HALO.cell);
        const tex = haloTexture(ctx, grid, HALO.gain);
        const hm = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
        own.push(tex, hm);
        const halo = new THREE.Mesh(quad, hm);
        halo.scale.set(grid.W * grid.cell * k, grid.H * grid.cell * k, 1);
        // 模型原点按俯仰转过后的位置：剪影是按模型原点画的（inner 往上挪了 shift 个模型单位）
        halo.position.set(0, haloSrc.shift * haloSrc.unit * Math.cos(VIEW.pitch) * k, -80 * k);
        halo.renderOrder = -1;
        group.add(halo);
      }
      model.traverse((c) => {
        if (!(c instanceof THREE.Mesh)) return;
        if (c.material instanceof THREE.Material) c.material.transparent = true;
        c.renderOrder = 1;
      });

      entries.push({ i, group, model, shadow, shadowMat });
    }

    if (typeof params.sound === 'string') {
      for (const e of entries) ctx.audio.cue(params.sound, timeAtRef(ITEMS[e.i]!.popAt, win, SEG), { gain: num(params.volume, 0.4) });
    }

    const [low, high] = [SHADOW.opacityLow, SHADOW.opacityHigh];
    const bobRange = (keys: readonly (readonly [number, number])[]) => {
      const v = keys.map((p) => p[1]);
      return [Math.min(...v), Math.max(...v)] as const;
    };
    const ranges = ITEMS.map((it) => bobRange(it.bob));

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const on = t > win.in.start && t < win.out.end;
        const f = on ? refFrameAt(t, win, SEG) : Number.NaN;
        for (const e of entries) {
          const spec = ITEMS[e.i]!;
          const s = on ? itemScale(e.i, f, lerpKeys) : 0;
          const visible = s > 0;
          e.group.visible = visible;
          e.shadow.visible = visible;
          if (!visible) continue;
          const dy = lerpKeys(spec.bob, f);
          e.group.position.set((spec.x - 960) * k, (540 - spec.y - dy) * k, 0);
          e.group.scale.setScalar(s);
          // 影子：dy 越小（越高）越淡越窄；跟着物品一起弹出、缩没
          const [lo, hi] = ranges[e.i]!;
          const h = hi > lo ? (dy - lo) / (hi - lo) : 1;
          e.shadowMat.opacity = high + (low - high) * h;
          const w = SHADOW.width * (1 + SHADOW.narrowPerPx * dy) * s;
          e.shadow.scale.set(w * k, SHADOW.height * s * k, 1);
        }
      },
      dispose() {
        for (const o of own) o.dispose();
      },
    };
  },
};

export default template;

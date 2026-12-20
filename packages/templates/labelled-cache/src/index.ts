// C253 带签物堆 allay.builtin.labelled-cache（docs/templates/labelled-cache.md）。
// 四件物品先后冒出来叠成一堆（整堆放大再回落），每件后面有一圈柔和的投影、高光处有光晕；堆下面垂下一道细线、
// 一边弹字一边横着变宽成半透明黑牌子，字一个个从牌子下沿里升上来（下沿以下不画）；最后整堆连牌子往下压扁收没。
// 轨迹按参考片量（见 layout.ts）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { clipGlyph, type ClipGlyph } from '../../_lib/src/clip-glyph';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { lerpKeys, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { softSilhouette } from '../../_lib/src/soft-silhouette';
import { softRectTexture } from '../../_lib/src/soft-texture';
import { itemMap } from '../../_lib/src/split-item';
import { overlayWindows } from '../../_lib/src/timing';
import {
  CENTER,
  EXIT_BOTTOM,
  EXIT_DX,
  FRONT_DROP,
  FACE_GAIN,
  lastPlate,
  EXIT_SX,
  EXIT_SY,
  GLOW,
  GLYPH_FADE,
  GLYPH_RISE,
  GROUP_DX,
  GROUP_DY,
  GROUP_S,
  LIGHT,
  ITEMS,
  ITEM_SIZE,
  PLATE,
  POP_SX,
  PLATE_H,
  PLATE_SCREEN_W,
  SEG,
  SHADOW,
  SHINE,
  VIEW,
  glyphTiming,
  YAW_IN,
  TEXT,
  TEXT_S,
} from './layout';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;

/** 牌子上最多几个字 */
const MAX_GLYPHS = 12;

interface PileEntry {
  i: number;
  /** 物品的受光材质（扫光时调 emissiveIntensity） */
  mats: { emissiveIntensity: number }[];
  item: Object3D;
  /** 立体模型（弹出时朝镜头转回来，yaw 随时间变） */
  model: Object3D;
  shadow: Object3D | null;
  glow: Object3D | null;
  /** 剪影比物品大出的比例 */
  shadowScale: number;
  glowScale: number;
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, scene, stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 104 / 60), num(params.hold, 0.9), num(params.outDuration, 21 / 60));
    const k = Math.min(stage.height / 1080, stage.width / 640) * num(params.scale, 1);
    const own: { dispose(): void }[] = [];

    // 层次：squash（收起时按牌子下沿压扁）→ root（整堆绕 CENTER 缩放）→ 投影、物品、光晕、牌子、字
    const bottom0 = EXIT_BOTTOM[0]![1];
    const squash = new THREE.Group();
    squash.position.set((CENTER.x - 960) * k, (540 - bottom0) * k, 0);
    scene.add(squash);
    const root = new THREE.Group();
    root.position.set(0, (bottom0 - CENTER.y) * k, 0);
    squash.add(root);
    const rel = (x: number, y: number): [number, number] => [(x - CENTER.x) * k, (CENTER.y - y) * k];

    // 透视相机：z = 0 平面正好填满画面（牌子和字在 z ≈ 0，位置和正交时一样）；物品放在后面，按深度把位置、大小放回去
    const camera = ctx.createStageCamera({ fov: VIEW.fov });
    ctx.setCamera(camera);
    const D = camera.position.z;
    const depthFix = (z: number) => (D - z) / D;

    // 光照：物品换成受光的材质（保留侧壁的明暗），左上前方一盏点光（正面上亮下暗）加环境光
    const litModel = (o: Object3D): InstanceType<typeof THREE.MeshLambertMaterial>[] => {
      const list: InstanceType<typeof THREE.MeshLambertMaterial>[] = [];
      o.traverse((c) => {
        if (!(c instanceof THREE.Mesh)) return;
        const old = c.material;
        if (!(old instanceof THREE.MeshBasicMaterial)) return;
        if (!c.geometry.getAttribute('normal')) c.geometry.computeVertexNormals();
        const mat = new THREE.MeshLambertMaterial({ map: old.map, vertexColors: old.vertexColors, alphaTest: old.alphaTest, transparent: old.transparent, side: old.side, emissive: 0xffffff, emissiveIntensity: 0 });
        // 保留原模型对逐面明暗的处理，旋转时同一面的色值仍是常量。
        mat.onBeforeCompile = old.onBeforeCompile;
        mat.customProgramCacheKey = old.customProgramCacheKey.bind(old);
        own.push(mat);
        list.push(mat);
        c.material = mat;
      });
      return list;
    };
    const ambient = new THREE.AmbientLight(0xffffff, LIGHT.ambient);
    scene.add(ambient);
    const lamp = new THREE.PointLight(0xffffff, LIGHT.intensity, 0, 0);
    lamp.position.set(LIGHT.x * k, LIGHT.y * k, LIGHT.z * k);
    scene.add(lamp);

    const quad = new THREE.PlaneGeometry(1, 1);
    own.push(quad);
    const pile: PileEntry[] = [];
    for (let i = 0; i < ITEMS.length; i++) {
      const spec = ITEMS[i]!;
      const id = str(params[`item${i + 1}`], 'minecraft:diamond').trim();
      if (id === '') continue;
      const handle = await ctx.resources.item(id);
      const [x, y] = rel(spec.x, spec.y);
      // 物品：原版的立体物品模型（每个像素带 1/16 厚的侧壁），先绕视线转 tilt，再朝镜头斜一点，露出右边和下边的侧壁
      const z = VIEW.itemZ - (ITEMS.length - 1 - spec.z) * VIEW.layer;
      const fix = depthFix(z);
      const item = new THREE.Group();
      item.position.set(x * fix, y * fix, z);
      item.rotation.z = (-spec.tilt * Math.PI) / 180;
      const model = handle.single({ view: 'model' });
      model.rotation.set(VIEW.pitch, spec.yaw, 0, 'YXZ');
      // 加厚（参考片的侧壁比原版的 1/16 厚），并照参考片量的宽高比拉一点
      model.scale.set(VIEW.stretchX, VIEW.stretchY, VIEW.thickness);
      const mats = litModel(model);
      // 只补偿默认钻石在不同入射角下的明暗，不重染用户替换的物品。
      if (id === 'minecraft:diamond') {
        for (const m of mats) m.color.multiplyScalar(FACE_GAIN[i]!);
      }
      item.add(model);
      root.add(item);
      // 投影和光晕：从物品贴图模糊出来（方块这类取不到平面贴图的不画）
      const map = itemMap(ctx, handle);
      const sil = map ? softSilhouette(ctx, map, SHADOW.radius * 2, SHADOW.radius) : null;
      const bright = map ? softSilhouette(ctx, map, GLOW.radius * 2, GLOW.radius, 'bright', GLOW.threshold) : null;
      let shadow: Object3D | null = null;
      let glow: Object3D | null = null;
      if (sil) {
        const mat = new THREE.MeshBasicMaterial({ map: sil.texture, color: 0x000000, transparent: true, opacity: SHADOW.opacity, depthWrite: false });
        own.push(sil.texture, mat);
        shadow = new THREE.Mesh(quad, mat);
        const sz = VIEW.shadowZ + spec.z;
        const sf = depthFix(sz);
        shadow.position.set((x + SHADOW.dx * k) * sf, (y - SHADOW.dy * k) * sf, sz);
        shadow.rotation.z = item.rotation.z;
        shadow.userData.fix = sf;
        root.add(shadow);
      }
      if (bright) {
        const mat = new THREE.MeshBasicMaterial({ map: bright.texture, color: 0xffffff, transparent: true, opacity: GLOW.opacity, depthWrite: false, blending: THREE.AdditiveBlending });
        own.push(bright.texture, mat);
        glow = new THREE.Mesh(quad, mat);
        const gz = z + VIEW.layer * 0.45;
        const gf = depthFix(gz);
        glow.position.set(x * gf, y * gf, gz);
        glow.rotation.z = item.rotation.z;
        glow.userData.fix = gf;
        glow.renderOrder = 1;
        root.add(glow);
      }
      item.userData.fix = fix;
      pile.push({ i, mats, item, model, shadow, glow, shadowScale: sil?.scale ?? 1, glowScale: bright?.scale ?? 1 });
    }

    // 牌子：边长 1 的方片，按宽高缩放；从上沿往下垂；盖在物品前面
    // 参考片的牌子边缘是虚的（约 8 像素的过渡）：一张 PLATE.edgeTexels 见方的小贴图，最外一圈透明，线性采样出过渡
    const ew = PLATE.edgeTexels[0];
    const eh = PLATE.edgeTexels[1];
    const plateData = new Uint8Array(ew * eh * 4);
    for (let y = 0; y < eh; y++) {
      for (let x = 0; x < ew; x++) {
        const k = (y * ew + x) * 4;
        plateData[k] = plateData[k + 1] = plateData[k + 2] = 255;
        plateData[k + 3] = x === 0 || y === 0 || x === ew - 1 || y === eh - 1 ? 0 : 255;
      }
    }
    const plateTex = new THREE.DataTexture(plateData, ew, eh, THREE.RGBAFormat);
    plateTex.magFilter = THREE.LinearFilter;
    plateTex.minFilter = THREE.LinearFilter;
    plateTex.needsUpdate = true;
    const plateMat = new THREE.MeshBasicMaterial({ map: plateTex, color: '#000000', transparent: true, opacity: num(params.plateOpacity, PLATE.opacity), depthWrite: false });
    own.push(plateTex, plateMat);
    const plate = new THREE.Mesh(quad, plateMat);
    root.add(plate);
    // 主体压平后黑牌仍在向右收缩，共用原材质和边缘纹理。
    const remnant = new THREE.Mesh(quad, plateMat);
    scene.add(remnant);
    // 扫光扫到牌子左边：左边留下一道柔和的白边
    const glintTex = softRectTexture(ctx, 0.15);
    const glintMat = new THREE.MeshBasicMaterial({ map: glintTex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    own.push(glintTex, glintMat);
    const glint = new THREE.Mesh(quad, glintMat);
    root.add(glint);
    const [plateX, plateY] = rel(PLATE.x, PLATE.y);
    const plateTop = plateY + (PLATE.height * k) / 2;
    const plateBottom = new THREE.Vector3();

    // 字：一个字一个，按前缀的宽度排开（和整段一起排时的位置一样）；从牌子下沿里升上来
    const font = fontOf(params.font);
    const label = [...str(params.label, '250k')].slice(0, MAX_GLYPHS);
    const size = TEXT.px * k;
    const top = str(params.textColor, TEXT.top);
    const bottom = str(params.textColorBottom, TEXT.bottom);
    const widthOf = (s: string) => (s === '' ? 0 : ctx.text.create({ text: s, size, align: 'left', font }).width);
    const textBox = new THREE.Group();
    const [tx, ty] = rel(TEXT.x, TEXT.y);
    textBox.position.set(tx, ty, 10);
    root.add(textBox);
    const total = widthOf(label.join(''));
    const glyphs: { g: ClipGlyph; holder: Object3D }[] = [];
    for (let i = 0; i < label.length; i++) {
      if (label[i] === ' ') continue;
      const before = widthOf(label.slice(0, i).join(''));
      const after = widthOf(label.slice(0, i + 1).join(''));
      const g = clipGlyph(ctx, { text: label[i]!, size, font, top, bottom, edgeLight: TEXT.edgeLight, bevel: true, shadow: font.shadow ? { color: TEXT.shadow, offset: 1 } : null });
      own.push(g);
      const holder = new THREE.Group();
      holder.position.set(-total / 2 + (before + after) / 2, 0, 0);
      holder.add(g.object);
      textBox.add(holder);
      glyphs.push({ g, holder });
      holder.userData.index = i;
    }

    if (typeof params.sound === 'string') {
      for (const it of ITEMS) ctx.audio.cue(params.sound, timeAtRef(it.s[0]![0], win, SEG), { gain: num(params.volume, 0.4) });
    }

    // 大小按深度放回去（userData.fix），透视下看起来和放在 z = 0 时一样大
    const show = (o: Object3D | null, s: number) => {
      if (!o) return;
      o.visible = s > 0;
      o.scale.setScalar(Math.max(s, 1e-6) * ((o.userData.fix as number | undefined) ?? 1));
    };

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const f = refFrameAt(t, win, SEG);
        const active = Math.min(t, win.duration - t) * stage.fps > .5;
        remnant.visible = active && f >= 176 - 1e-7 && f < 179;
        squash.visible = active && !remnant.visible;
        if (remnant.visible) {
          const end = lastPlate(f);
          remnant.position.set((end.x - 320) * 3 * k, (180 - 234 + end.height / 2) * 3 * k, 0);
          remnant.scale.set(end.width * 3.1 * k, end.height * 3.35 * k, 1);
        }
        if (!squash.visible) return;
        for (const e of pile) {
          const s = ITEM_SIZE * k * lerpKeys(ITEMS[e.i]!.s, f);
          show(e.item, s);
          if (e.i === 3) {
            const y = (CENTER.y - ITEMS[e.i]!.y - 3 * lerpKeys(FRONT_DROP, f)) * k;
            for (const obj of [e.item, e.shadow, e.glow]) {
              if (obj) obj.position.y = y * depthFix(obj.position.z);
            }
          }
          // 弹出时先正对镜头（看着更宽），再转到停留时的斜角
          e.model.rotation.set(VIEW.pitch, ITEMS[e.i]!.yaw * lerpKeys(YAW_IN, f), 0, 'YXZ');
          // 弹出时横向撑开（压扁拉伸），再回到停留时的宽高比
          e.model.scale.x = VIEW.stretchX * lerpKeys(POP_SX, f);
          show(e.shadow, s * e.shadowScale * SHADOW.grow);
          // 剪影是平的贴图：按模型的横竖拉伸和俯仰压扁，和画出来的物品对齐
          if (e.shadow) {
            e.shadow.scale.x *= VIEW.stretchX;
            e.shadow.scale.y *= VIEW.stretchY * Math.cos(VIEW.pitch);
          }
          show(e.glow, s * e.glowScale);
          // 扫光：一道高光从右往左扫过，每颗按自己的时刻亮一下
          const shine = SHINE.amount * lerpKeys(SHINE.pulse, f - (SHINE.peaks[e.i] ?? -1e9));
          for (const m of e.mats) m.emissiveIntensity = shine;
        }
        const gs = lerpKeys(GROUP_S, f);
        root.scale.set(gs, gs, 1);
        // 停留后缩回，最后几帧的非对称位移由外层单独控制
        root.position.set(lerpKeys(GROUP_DX, f) * k, (bottom0 - CENTER.y - lerpKeys(GROUP_DY, f)) * k, 0);
        const h = lerpKeys(PLATE_H, f);
        const w = lerpKeys(PLATE_SCREEN_W, f) / gs;
        plate.visible = h > 0 && w > 0;
        if (plate.visible) {
          plate.scale.set(w * k * 1.02, h * PLATE.height * k * 1.04, 1);
          plate.position.set(plateX, plateTop - (h * PLATE.height * k) / 2, 8);
        }
        const ga = lerpKeys(SHINE.plateGlint, f);
        glint.visible = plate.visible && ga > 0;
        if (glint.visible) {
          glintMat.opacity = ga * SHINE.plateOpacity;
          glint.scale.set(SHINE.plateWidth * k, h * PLATE.height * k, 1);
          glint.position.set(plateX - (w * k) / 2 + (SHINE.plateWidth * k) / 4, plate.position.y, 8.5);
        }
        textBox.scale.setScalar(lerpKeys(TEXT_S, f));
        const sy = lerpKeys(EXIT_SY, f);
        squash.visible = sy > 0;
        squash.scale.set(lerpKeys(EXIT_SX, f), Math.max(sy, 1e-6), 1);
        squash.position.x = (CENTER.x - 960 + 3 * lerpKeys(EXIT_DX, f)) * k;
        squash.position.y = (540 - lerpKeys(EXIT_BOTTOM, f)) * k;
        // 字的裁切线：牌子下沿的世界坐标（牌子还没垂下来时整个字都不画）
        squash.updateMatrixWorld(true);
        plateBottom.set(0, -0.5, 0);
        plate.localToWorld(plateBottom);
        const clipY = plate.visible ? plateBottom.y : 1e9;
        for (const { g, holder } of glyphs) {
          const gt = glyphTiming(holder.userData.index as number);
          const local = (f - gt.start) / gt.frames;
          const a = lerpKeys(GLYPH_FADE, local);
          holder.visible = a > 0;
          if (!holder.visible) continue;
          holder.position.y = lerpKeys(GLYPH_RISE, local) * g.height;
          g.setOpacity(a);
          g.setClipY(clipY);
        }
      },
      dispose() {
        scene.remove(squash, remnant, lamp, ambient);
        for (const o of own) o.dispose();
      },
    };
  },
};

export default template;

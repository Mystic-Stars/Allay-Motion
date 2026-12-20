// C148 换图记次 allay.builtin.picture-tally（docs/templates/picture-tally.md）。
// 一块平面方块贴图从画面下边斜着升上来、摆正停在中心，再反向歪着落下去；贴图约每 8 帧换一张、七张轮流，
// 右下的数量一直往上数。节奏按参考片 127 的帧号逐帧量（见 layout.ts）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { sampleCues } from '../../_lib/src/cues';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { softRectTexture } from '../../_lib/src/soft-texture';
import { overlayWindows } from '../../_lib/src/timing';
import { appearAt, COUNT_ANCHOR, FACE, FONT_PX, poseAt, swapAt } from './layout';

const DEG = Math.PI / 180;
const MAX_IMAGES = 7;
const DEFAULT_IMAGES = [
  'minecraft:block/oak_log',
  'minecraft:block/mossy_stone_bricks',
  'minecraft:block/netherrack',
  'minecraft:block/dirt',
  'minecraft:block/cobblestone',
  'minecraft:block/grass_block_side',
  'minecraft:block/stone_bricks',
];
/** 数量最多几位 */
const MAX_DIGITS = 4;
const GLYPHS = '0123456789';
/** 投影：比贴图四边各大出 96 像素的柔和黑影 */
const SHADOW_SPREAD = 96;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 86 / 60), num(params.hold, 0.1), num(params.outDuration, 91 / 60));
    const k = (stage.height / 1080) * num(params.scale, 1);
    const from = Math.max(0, Math.round(num(params.from, 5)));
    const to = Math.max(0, Math.round(num(params.to, 59)));
    const count = Math.min(MAX_IMAGES, Math.max(1, Math.round(num(params.images, MAX_IMAGES))));

    const root = new THREE.Group();
    scene.add(root);
    const own: { dispose(): void }[] = [];

    // 投影
    const shadowTex = softRectTexture(ctx, FACE / (FACE + 2 * SHADOW_SPREAD));
    own.push(shadowTex);
    const shadowGeo = new THREE.PlaneGeometry(FACE + 2 * SHADOW_SPREAD, FACE + 2 * SHADOW_SPREAD);
    const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, color: 0x000000, transparent: true, opacity: 0.72 * num(params.shadow, 0.3), depthWrite: false });
    own.push(shadowGeo, shadowMat);
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.position.z = -2;
    root.add(shadow);

    // 贴图：每张一块平面，按当前序号只显示一块；缺贴图的那张退回灰色
    const faceGeo = new THREE.PlaneGeometry(FACE, FACE);
    own.push(faceGeo);
    const shine = { value: -1 };
    const faces: InstanceType<typeof THREE.Mesh>[] = [];
    for (let i = 0; i < count; i++) {
      const id = str(params[`image${i + 1}`], DEFAULT_IMAGES[i] ?? DEFAULT_IMAGES[0]!);
      const tex = id.trim() === '' ? null : await ctx.resources.texture(id, { optional: true });
      const mat = new THREE.MeshBasicMaterial(tex ? { map: tex, transparent: true, alphaTest: 0.1 } : { color: 0x8b8b8b });
      // 扫光在图片自身坐标内计算，保留资源栈动画的 UV 变换和用户图片的透明度。
      if (tex) {
        mat.onBeforeCompile = (shader) => {
          shader.uniforms.uShine = shine;
          shader.vertexShader = 'varying vec2 tallyUv;\n' + shader.vertexShader.replace(
            '#include <uv_vertex>', '#include <uv_vertex>\n tallyUv = uv;',
          );
          shader.fragmentShader = 'varying vec2 tallyUv; uniform float uShine;\n' + shader.fragmentShader.replace(
            '#include <map_fragment>', `#include <map_fragment>
              float d = (tallyUv.x + 0.72 * tallyUv.y - uShine) / 0.124;
              float beam = exp(-0.5 * d * d);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), beam * (0.087 + 0.55 * diffuseColor.g));
            `,
          );
        };
      }
      own.push(mat);
      const mesh = new THREE.Mesh(faceGeo, mat);
      mesh.visible = false;
      root.add(mesh);
      faces.push(mesh);
    }

    // 数量：每位预先建好 0–9，按读数取用；整串右对齐到 COUNT_ANCHOR
    const font = fontOf(params.font);
    const label = new THREE.Group();
    label.position.z = 2;
    root.add(label);
    const digits: TextObject[][] = [];
    for (let i = 0; i < MAX_DIGITS; i++) {
      const row: TextObject[] = [];
      for (const g of GLYPHS) {
        const t = ctx.text.create({ text: g, size: FONT_PX, color: '#FFFFFF', shadow: true, align: 'left', font });
        t.object.visible = false;
        label.add(t.object);
        row.push(t);
      }
      digits.push(row);
    }
    const height = digits[0]![0]!.height;
    // 字的右下角（不含阴影）对到锚点：内容框比字多出一个字体像素的阴影
    const right = COUNT_ANCHOR[0] + FONT_PX;
    const bottom = COUNT_ANCHOR[1] - FONT_PX;

    if (typeof params.sound === 'string') {
      const gain = num(params.volume, 0.4);
      const times: number[] = [appearAt(win)];
      for (let i = 1; ; i++) {
        const at = swapAt(i, win);
        if (at === null) break;
        times.push(at);
      }
      for (const at of sampleCues(times)) ctx.audio.cue(params.sound, at, { gain });
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const p = poseAt(t, win, from, to);
        root.visible = p.visible;
        if (!p.visible) return;
        shine.value = p.shine;
        root.scale.setScalar(k);
        root.position.set(p.x * k, p.y * k, 0);
        root.rotation.z = p.tilt * DEG;
        // 贴图和读数按帧取：运动模糊的子帧不在两张之间来回跳
        const q = poseAt(Math.round(t * stage.fps) / stage.fps, win, from, to);
        const shown = q.visible ? q : p;
        faces.forEach((m, i) => (m.visible = i === shown.image % faces.length));
        const text = String(Math.min(10 ** MAX_DIGITS - 1, shown.count));
        let width = 0;
        for (const ch of text) width += digits[0]![GLYPHS.indexOf(ch)]!.width;
        let x = right - width;
        for (let i = 0; i < MAX_DIGITS; i++) {
          const ch = i < text.length ? text[i]! : '';
          for (let g = 0; g < GLYPHS.length; g++) {
            const obj = digits[i]![g]!;
            const on = GLYPHS[g] === ch;
            obj.object.visible = on;
            if (on) obj.object.position.set(x, bottom + height / 2, 0);
          }
          if (ch !== '') x += digits[i]![GLYPHS.indexOf(ch)]!.width;
        }
      },
      dispose() {
        for (const o of own) o.dispose();
        scene.remove(root);
      },
    };
  },
};

export default template;

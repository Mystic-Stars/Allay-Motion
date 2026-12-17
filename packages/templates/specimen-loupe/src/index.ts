// C183 整物放大窗 allay.builtin.specimen-loupe（docs/templates/specimen-loupe.md）。
// 7 × 4 格同一种物品（默认原版不死图腾），每格染一种颜色，按行从左到右一个个冒出来、冲过头再回到原大；
// 停着给观众看；退出时一个接一个先胀一下再收没。节奏按参考片逐帧量（见 layout.ts）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { sampleCues } from '../../_lib/src/cues';
import { bool, num, str } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { CELL_DX, CELL_DY, CELL_X0, CELL_Y0, cellScale, COLS, ITEM_HEIGHT, popTime, ROWS, TINTS } from './layout';

type Three = SetupContext['THREE'];
type Object3D = InstanceType<Three['Object3D']>;
type Material = InstanceType<Three['Material']>;

/** 物品图标里物体实际的高约占边长的 0.9（不死图腾上下各空一个像素） */
const SPRITE_FILL = 0.9;

/** 染色：按贴图的亮度乘上颜色（参考片每格是同一个物件的不同配色），贴图透明的地方丢掉 */
const TINT_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const TINT_FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform vec3 uTint;
uniform float uBase;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(map, vUv);
  if (c.a < 0.5) discard;
  float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
  gl_FragColor = vec4(clamp(uTint * (l / uBase), 0.0, 1.0), c.a);
}
`;

/**
 * 只替换有贴图的基础材质。物品模型可能按贴图分成多个材质组，不能用
 * 第一个材质的贴图覆盖整张网格；没有贴图的附魔或特效层也要继续由资源栈绘制。
 */
function tintObject(
  THREE: Three,
  root: Object3D,
  color: InstanceType<Three['Color']>,
  own: Material[],
) {
  const tint = (source: Material): Material => {
    if (!(source instanceof THREE.MeshBasicMaterial) || !source.map) return source;
    const material = new THREE.ShaderMaterial({
      uniforms: {
        map: { value: source.map },
        uTint: { value: new THREE.Vector3(color.r, color.g, color.b) },
        uBase: { value: 0.55 },
      },
      vertexShader: TINT_VERTEX,
      fragmentShader: TINT_FRAGMENT,
      transparent: source.transparent,
      side: source.side,
      blending: source.blending,
      depthTest: source.depthTest,
      depthWrite: source.depthWrite,
    });
    own.push(material);
    return material;
  };

  root.traverse((o: Object3D) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.material = Array.isArray(o.material)
      ? o.material.map(tint)
      : tint(o.material);
  });
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 2.55), num(params.hold, 2.8), num(params.outDuration, 0.883));
    const overshoot = num(params.overshoot, 0.07);
    const tint = bool(params.tint, true);
    // 整个格子按 1920 × 1080 的参考画面排，按画幅等比缩小放下
    const k = Math.min(stage.width / 1920, stage.height / 1080) * num(params.scale, 1);
    const unit = (ITEM_HEIGHT / SPRITE_FILL) * k;
    const handle = await ctx.resources.item(str(params.item, 'minecraft:totem_of_undying'));
    const own: Material[] = [];
    const cells: Object3D[] = [];
    for (let j = 0; j < ROWS; j++) {
      for (let i = 0; i < COLS; i++) {
        const obj = handle.single();
        obj.position.set((CELL_X0 + CELL_DX * i - 960) * k, (540 - (CELL_Y0 + CELL_DY * j)) * k, 0);
        if (tint) {
          const color = new THREE.Color(TINTS[j * COLS + i]!);
          tintObject(THREE, obj, color, own);
        }
        obj.visible = false;
        scene.add(obj);
        cells.push(obj);
      }
    }

    // 音效：每个冒出来时一次（同一种声音最多 12 个，均匀抽样）
    if (typeof params.sound === 'string') {
      for (const at of sampleCues(cells.map((_, n) => popTime(win, n)))) ctx.audio.cue(params.sound, at, { gain: num(params.volume, 0.3) });
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        cells.forEach((obj, n) => {
          const s = cellScale(t, win, n, overshoot);
          obj.visible = s > 0;
          if (s > 0) obj.scale.setScalar(unit * s);
        });
      },
      dispose() {
        for (const m of own) m.dispose();
      },
    };
  },
};

export default template;

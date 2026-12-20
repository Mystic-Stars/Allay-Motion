// C317 角落探签 allay.builtin.corner-peek（docs/templates/corner-peek.md）。
// 一件有厚度的物品（默认原版弩，横着摆）一下子弹出来、冲过头再回到原大，停着时慢慢长大一点，最后收成一点。
// 右下有一层淡淡的投影。轨迹按参考片逐帧量（见 layout.ts）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { materialCopies } from '../../_lib/src/material-copies';
import { overlayWindows } from '../../_lib/src/timing';
import { appearAt, exposureAt, LENGTH_RATIO } from './layout';

/** 原版弩的贴图里长轴从左上斜到右下；参考片里弩头朝左，所以左右翻过来，翻过来后长轴顺时针偏离竖直 45° */
const SPRITE_TILT = 45;
/** 弩图标的主轴长约是图标边长的 1.3 倍 */
const SPRITE_LENGTH = 1.3;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params, THREE } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.217), num(params.hold, 1.467), num(params.outDuration, 0.367));
    const overshoot = num(params.overshoot, 0.077);
    const unit = (stage.height * LENGTH_RATIO * num(params.scale, 1)) / SPRITE_LENGTH;
    const id = str(params.item, 'minecraft:crossbow');
    const bow = id === 'minecraft:crossbow';
    const handle = await ctx.resources.item(id);
    const item = handle.single();
    item.rotation.z = SPRITE_TILT * Math.PI / 180;
    item.scale.set(-1, 1, num(params.thickness, 3));
    const turn = new THREE.Group();
    turn.rotation.y = Math.PI / 9;
    turn.add(item);
    const pivot = new THREE.Group();
    pivot.add(turn);
    const projection = new THREE.Group();
    if (bow) {
      // 实拍弩臂过高，弩身偏平。按纵横投影分别修正，不改变物品的像素结构。
      projection.rotation.z = 0.162;
      projection.scale.set(1.042, 0.863, 1);
    }
    projection.add(pivot);
    const layer = ctx.compositions.create({ width: unit * 2, height: unit * 2 });
    layer.scene.add(projection);
    ctx.scene.add(layer.object);
    const strength = num(params.finish, 1);
    const shadow = num(params.shadow, 0.3);
    // 仅给原版弩材质副本调色。沿弩身分离弩臂和握柄，明暗仍来自物品贴图与侧壁。
    const finish = bow && strength > 0 ? materialCopies(THREE, item, (material) => {
      if (!(material instanceof THREE.MeshBasicMaterial) || !material.map) return;
      const previous = material.onBeforeCompile.bind(material);
      const key = material.customProgramCacheKey();
      material.onBeforeCompile = (shader, renderer) => {
        previous(shader, renderer);
        shader.uniforms.finish = { value: strength };
        shader.fragmentShader = 'uniform float finish;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
          #include <color_fragment>
          vec3 src = sRGBTransferOETF(diffuseColor).rgb;
          float value = dot(src,vec3(0.5,0.35,0.15));
          float limb = 1.0-smoothstep(-0.28,-0.16,vMapUv.x-vMapUv.y);
          float wood = smoothstep(0.035,0.14,src.r-src.b);
          vec3 steel = vec3(0.71,0.82,1.15)*value;
          vec3 plum = vec3(1.37,0.54,1.32)*value;
          vec3 tint = mix(steel,plum,limb*wood);
          diffuseColor.rgb = sRGBTransferEOTF(vec4(mix(src,tint,finish),1.0)).rgb;
        `);
      };
      material.customProgramCacheKey = () => key + '|corner-finish';
    }) : null;

    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, appearAt(win), { gain: num(params.volume, 0.4) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const p = exposureAt(t, win, stage.height, overshoot);
        const size = unit * p.scale;
        layer.object.visible = size > 0;
        layer.setOpacity(p.opacity);
        layer.object.position.set(p.x * num(params.scale, 1), p.y * num(params.scale, 1), 0);
        pivot.rotation.z = -p.tilt * Math.PI / 180;
        pivot.scale.setScalar(size);
        layer.setEffects({ shadow, shadowRadius: size * 0.082, shadowX: size * 0.019, shadowY: -size * 0.024 });
      },
      dispose() {
        finish?.dispose();
        layer.dispose();
      },
    };
  },
};

export default template;

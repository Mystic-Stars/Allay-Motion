// C150 四台巡展（docs/templates/four-station-pass.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, SEG, pose, smoke } from './layout';
import { coverage, forest } from './forest';
import { materialCopies } from '../../_lib/src/material-copies';
import { silhouette } from './defocus';
import { num, str } from '../../_lib/src/gui-kit';
import { armorOf, armorTextureId, buildArmor } from '../../_lib/src/controls/armor';
import { shaderQuad, GLSL_NOISE } from '../../_lib/src/shader-kit';

// 飘灰按格散布，每帧移动量用格数表示。细尘以固定的屏幕坐标采样。
const ASH = {
  width: 39,
  height: 31,
  dx: .005,
  dy: .018,
  seed: 14,
  insetX: .2,
  insetY: .22,
  jitterX: .6,
  jitterY: .52,
  scatter: 19,
  core: .003,
  edge: .026,
  aspect: .16,
  stretch: .6,
  opacity: .45,
  fineSeed: 7,
  frequency: 1.7,
  threshold: .994,
  fineOpacity: .045
} as const;
// 月盘和树梢使用同一组镜头坐标。遮罩向右上方弯曲，退出从画面顶端下压。
const fragment = `
${GLSL_NOISE}
varying vec2 vPos;
uniform float fit, radius, centre, centreX, ash;
uniform vec3 moon, rim, wood, fleck;
${coverage}
${forest}
void main(){
  vec2 p=vPos/fit*vec2(1.,-1.)+vec2(320.,180.);
  vec2 q=(p-vec2(centreX,centre))/radius;
  float mist=fbm(p*.015-vec2(frame*.004,0.),17u);
  float a=coverage(p,mist);
  if(a<.001) discard;
  vec3 col=woodland(q,mist);
  vec2 cell=p/vec2(${ASH.width}.,${ASH.height}.)+frame*vec2(${ASH.dx},${ASH.dy});
  float seed=rand2(ivec2(floor(cell)),${ASH.seed}u);
  vec2 uv=fract(cell)-vec2(${ASH.insetX}+${ASH.jitterX}*seed,${ASH.insetY}+${ASH.jitterY}*fract(seed*${ASH.scatter}.));
  uv.x+=uv.y*(seed*.6-.78);
  float flake=1.-smoothstep(${ASH.core},${ASH.edge},length(uv*vec2(1.,${ASH.aspect}+${ASH.stretch}*seed)));
  float grain=step(${ASH.threshold},rand2(ivec2(floor(p*${ASH.frequency})),${ASH.fineSeed}u));
  col+=fleck*ash*(flake*seed*${ASH.opacity}+grain*${ASH.fineOpacity});
  gl_FragColor=vec4(col,a);
  #include <colorspace_fragment>
}`;
const template: TemplateModule = {
  async setup(ctx) {
    const {
      params,
      stage,
      THREE,
      scene
    } = ctx;
    const clock = recipeClock(ctx, SEG);
    CUES.forEach((at, i) => clock.cue(at, i === 0 ? 'sound' : `sound${i + 1}`));
    const fit = Math.min(stage.width / 640, stage.height / 360) * num(params.scale, 1);
    const own: {
      dispose(): void;
    }[] = [];
    const frame = {
        value: 0
      },
      radius = {
        value: 145
      },
      centre = {
        value: 169
      };
    const colour = (k: string) => ({
      value: new THREE.Color(str(params[k], '#FFFFFF'))
    });
    const centreX = { value: 304 };
    const rise = { value: smoke(0).bottom };
    const sweep = { value: smoke(0).right };
    const retreat = { value: 0 };
    const fade = { value: 0 };
    const bg = shaderQuad(ctx, {
      fragment,
      renderOrder: -50,
      uniforms: {
        frame,
        centreX, rise, sweep,
        retreat,
        fade,
        radius,
        centre,
        fit: {
          value: fit
        },
        moon: colour('moon'),
        wood: colour('wood'),
        rim: colour('rim'),
        fleck: colour('ash'),
        ash: {
          value: num(params.dust, .65)
        }
      }
    });
    bg.material.depthTest = true;
    bg.mesh.position.z = -450;
    own.push(bg);
    const light = new THREE.PointLight(0xff1547, 12, 0, 0);
    light.position.set(-260 * fit, 110 * fit, 70 * fit);
    const fill = new THREE.AmbientLight(0xffeeee, 3);
    scene.add(light, fill);
    const parts: {
      group: InstanceType<typeof THREE.Group>;
      x: number;
      y: number;
      roll: number;
      yaw: number;
      pitch: number;
      i: number;
      blur: ReturnType<typeof silhouette>;
      sharp: { value: number };
    }[] = [];
    const stations = [
      [315, 92, 5.1, -.29, -.54, .27], [299, 165, 4.9, -.29, .73, .34],
      [291, 239, 4.5, .77, -.41, .22], [306, 292, 3.6, .29, .42, .14]
    ];
    for (const [i, station] of stations.entries()) {
      const id = str(params[`item${i + 1}`], '');
      const spec = armorOf(id);
      const tex = spec ? await ctx.resources.texture(armorTextureId(spec.slot, spec.material), {
        optional: true
      }) : null;
      const armour = spec && tex ? buildArmor(ctx, spec.slot, tex, spec.material === 'leather' ? '#A06540' : null, own) : null;
      // 没有穿戴贴图时保留空位，不能把物品图标放在头盔或靴子的位置。
      if (spec && !armour) continue;
      const other = spec ? null : await ctx.resources.item(id, {
        optional: true
      });
      const model = armour ?? other?.single() ?? ctx.text.create({
        text: String(i + 1),
        size: .1,
        align: 'center'
      }).object;
      const [x = 305, y = 170, unit = 5, roll = 0, yaw = 0, pitch = 0] = station;
      model.scale.setScalar(armour ? unit : unit * 12);
      if (armour && spec?.slot === 'feet') model.position.y = 4 * unit;
      if (armour && spec?.slot === 'legs') model.position.y = 2 * unit;
      const group = new THREE.Group();
      group.add(model);
      scene.add(group);
      // 物体和背景在同一位置采样烟头。先做贴图裁切，再给留下的片元施加烟幕。
      // 模型副本可安全改透明度，不会影响同一资源的其他实例。
      const sharp = { value: 1 };
      const copies = materialCopies(THREE, model, m => {
        m.transparent = true;
        const compile = m.onBeforeCompile.bind(m);
        const key = m.customProgramCacheKey();
        m.onBeforeCompile = (shader, renderer) => {
          compile(shader, renderer);
          Object.assign(shader.uniforms, { frame, rise, sweep, retreat, fade, uSharp: sharp, uFit: { value: fit } });
          shader.vertexShader = 'varying vec2 vStagePoint;\n' + shader.vertexShader.replace('#include <project_vertex>', `
            vStagePoint=(modelMatrix*vec4(transformed,1.)).xy;
            #include <project_vertex>`);
          shader.fragmentShader = `varying vec2 vStagePoint;
            uniform float uFit,uSharp;
            ${GLSL_NOISE}
            ${coverage}
          ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
            vec2 screenPoint=vStagePoint/uFit*vec2(1.,-1.)+vec2(320.,180.);
            float vapor=fbm(screenPoint*.015-vec2(frame*.004,0.),17u);
            float reveal=coverage(screenPoint,vapor);
            if(reveal<.001)discard;
            diffuseColor.a*=uSharp*reveal;
            #include <opaque_fragment>`);
        };
        m.customProgramCacheKey = () => key + '-four-station-pass-mist';
      });
      own.push(copies);
      // 取失焦最明显的第 160 帧朝向，偏航小幅摆动只留给清晰模型。
      const blur = spec && tex ? silhouette(ctx, spec.slot, tex.image, unit, yaw + .14 * Math.sin(4 + i), roll, pitch, i === 2 ? 1.6 : 3.5) : null;
      if (blur) own.push(blur);
      parts.push({
        blur,
        group,
        x,
        y,
        roll,
        yaw, pitch,
        sharp,
        i
      });
    }
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const {
          f,
          visible
        } = clock.sample(t);
        const p = pose(f);
        const veil = smoke(f);
        rise.value = veil.bottom;
        sweep.value = veil.right;
        centreX.value = p.cx;
        retreat.value = veil.exit;
        fade.value = veil.fade;
        bg.mesh.visible = visible && f < 176;
        frame.value = f;
        radius.value = p.r;
        centre.value = p.cy;
        light.intensity = 21 * p.lit;
        fill.intensity = 3.6 * p.lit + .21;
        for (const {
          group,
          blur,
          x,
          y,
          roll,
          yaw, pitch,
          sharp,
          i
        } of parts) {
          const k = fit * p.r / 145;
          group.position.set((p.cx - 320) * fit + (x - 304) * k, (180 - p.cy) * fit + (170 - y + 3 * Math.sin(f * .04 + i)) * k, i * 2);
          group.scale.setScalar(k);
          group.rotation.set(pitch, yaw + .14 * Math.sin(f * .025 + i), roll, 'ZXY');
          const amount = blur ? p.blur : 0;
          group.visible = visible && veil.fade > 0 && amount < 1;
          // 模糊层在清晰模型前绘制，核心不应因双层同时淡出而透出白色月面。
          sharp.value = 1 - Math.pow(amount, 12);
          const screenY = 180 - group.position.y / fit;
          const u = Math.min(1, Math.max(0, .5 + (screenY - veil.exit) / 190));
          const a = veil.fade * u * u * (3 - 2 * u);
          if (blur) {
            blur.mesh.visible = visible && a * amount > 0;
            blur.mesh.position.copy(group.position);
            blur.mesh.scale.setScalar(k);
            blur.material.opacity = a * amount;
          }
        }
      },
      dispose() {
        for (const o of own) o.dispose();
      }
    };
  }
};
export default template;

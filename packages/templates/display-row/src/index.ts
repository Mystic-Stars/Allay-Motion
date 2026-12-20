// C217 一字陈列。实体几何和贴图均借自资源栈，卡内只控制投影、照明和运动。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { bool, num, str } from '../../_lib/src/gui-kit';
import { multiPoseAt } from '../../_lib/src/multi-item';
import { refDurations, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { BOUNCE_TRACKS, COLORS, SEG, TAIL, TRACKS, UNIT_RATIO } from './layout';

type Three = SetupContext['THREE'];
type Texture = InstanceType<Three['Texture']>;

// 顶面保留亮度，两个侧面分别约为顶面的 81% 和 50%（在 sRGB 下量）。
function boxLight(THREE: Three, map: Texture) {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: map } },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 boxUV;
      varying float shade;
      void main() {
        boxUV = uv;
        vec3 n = normalize(normalMatrix * normal);
        shade = n.y > 0.7 ? 1.0 : (n.x < 0.0 ? 0.81 : 0.50);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 boxUV;
      varying float shade;
      uniform sampler2D map;
      void main() {
        vec4 c = texture2D(map, boxUV);
        if (c.a < 0.1) discard;
        vec3 rgb = sRGBTransferOETF(c).rgb;
        gl_FragColor = sRGBTransferEOTF(vec4(rgb * shade, c.a));
      }`,
  });
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const tracks = bool(params.rebound, true) ? BOUNCE_TRACKS : TRACKS;
    const h = Math.min(stage.height, stage.width * 9 / 16);
    const unit = h * UNIT_RATIO * num(params.scale, 1);
    const group = new THREE.Group();
    const lights: ReturnType<typeof boxLight>[] = [];
    // 用盒子投影的六条边算外阴影。第 90 帧轮廓外约 12 像素已接近背景。
    const plane = new THREE.PlaneGeometry(2, 2);
    const shadow = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec2 localPos;
        void main() {
          localPos = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 localPos;
        void main() {
          vec2 p = abs(localPos);
          float d = max(p.x - 0.707, p.y + 0.454 * p.x - 0.767);
          gl_FragColor = vec4(0.0, 0.0, 0.0, 0.10 * (1.0 - smoothstep(-0.025, 0.205, d)));
        }`,
    });
    const boxes: InstanceType<Three['Group']>[] = [];
    for (const [i, fallback] of COLORS.entries()) {
      const variant = str(params[`color${i + 1}`], fallback);
      const box = new THREE.Group();
      const view = new THREE.Group();
      const entity = await ctx.resources.entity('minecraft:shulker_box', { variant, optional: true });
      if (entity) {
        const suffix = variant === 'default' ? '' : '_' + variant;
        const map = await ctx.resources.texture('minecraft:entity/shulker/shulker' + suffix, { optional: true });
        if (map) {
          const light = boxLight(THREE, map);
          lights.push(light);
          entity.object.traverse(o => {
            if (o instanceof THREE.Mesh) o.material = light;
          });
        }
        entity.object.position.y = -0.5;
        view.add(entity.object);
      } else {
        view.add((await ctx.resources.block('minecraft:purpur_block', { shading: true })).single());
      }
      const shade = new THREE.Mesh(plane, shadow);
      shade.position.z = -1;
      box.add(view, shade);
      group.add(box);
      boxes.push(box);
      if (typeof params.sound === 'string') ctx.audio.cue(params.sound, timeAtRef(2 + i * 8, win, SEG), { gain: num(params.volume, 0.3) });
    }
    ctx.scene.add(group);

    return {
      duration: win.duration + num(params.tail, TAIL),
      cutTime: null,
      update(t) {
        boxes.forEach((box, i) => {
          const pose = multiPoseAt(tracks, i, t, win, SEG, h);
          box.visible = pose.scale > 0;
          if (!box.visible) return;
          box.position.set(pose.x, pose.y, i * unit * 2.1);
          box.scale.setScalar(unit * pose.scale);
          // 右侧的盒子略多露出左侧面。以尖角为定位点，补回偏航带来的投影偏移。
          const yaw = Math.PI / 4 + (pose.x / h) * 0.052;
          const view = box.children[0]!;
          view.rotation.set(27 * Math.PI / 180, yaw, 0);
          view.position.x = (Math.cos(yaw) - Math.sin(yaw)) / 2;
        });
      },
      dispose() {
        ctx.scene.remove(group);
        for (const light of lights) light.dispose();
        shadow.dispose();
        plane.dispose();
      },
    };
  },
};

export default template;

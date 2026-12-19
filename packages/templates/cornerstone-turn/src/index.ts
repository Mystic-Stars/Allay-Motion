// C117 棱角试块。原片中间是插在上下壳之间的泥土方块，盖和底始终同向。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { appearAt, FOCAL, OPEN, poseAt, retreatAt } from './layout';

const DEG = Math.PI / 180;
type Three = SetupContext['THREE'];
type Group = InstanceType<Three['Group']>;
type Vector = InstanceType<Three['Vector3']>;

// 原片三组同向面在转动中保持各自的亮度。用实体自带的灯和染色参数，灯随完整的盒子转。
function boxLighting(THREE: Three, object: Group, original: boolean) {
  const lamps = new Set<Vector>();
  const fills = new Set<Vector>();
  object.traverse(part => {
    if (!(part instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(part.material) ? part.material : [part.material]) {
      if (!(material instanceof THREE.ShaderMaterial)) continue;
      const key = material.uniforms.light0?.value;
      const fill = material.uniforms.light1?.value;
      const tint = material.uniforms.tint?.value;
      if (key instanceof THREE.Vector3) lamps.add(key);
      if (fill instanceof THREE.Vector3) fills.add(fill);
      if (original && tint instanceof THREE.Vector3) tint.set(1.14, 0.8, 1.285);
    }
  });
  return (group: Group) => {
    for (const light of lamps) light.set(-0.68, 0.65, 1).applyQuaternion(group.quaternion);
    for (const light of fills) light.set(0.1, 0, -0.075).applyQuaternion(group.quaternion);
  };
}

// 侧缘亮边从整幅场景的透明度向内羽化，外侧保持透明，盒内方块仍由自身模型着色。
const RIM = /* glsl */ `
uniform vec2 spread;
uniform float intensity;
vec4 post(vec2 uv) {
  vec4 c = texture(sceneColor, uv);
  if (c.a <= 0.) return c;
  float rim = 0.;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * .785398;
    vec2 d = spread * vec2(cos(a),sin(a));
    rim += 1. - .65 * texture(sceneColor, uv + d).a - .35 * texture(sceneColor, uv + d * 2.6).a;
  }
  c.rgb += c.a * intensity * rim * (.06 + .23 * c.rgb);
  return c;
}`;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 100 / 60), num(params.hold, 80 / 60), num(params.outDuration, 77 / 60));
    const scale = num(params.scale, 1);
    const open = num(params.peek, OPEN);
    const variant = str(params.color, 'default');
    const group = new THREE.Group();
    scene.add(group);
    const camera = ctx.createStageCamera({ fov: 2 * Math.atan(stage.height / (6 * FOCAL)) / DEG });
    ctx.setCamera(camera);

    // 盒盖本来会随 open 自转 270°，抵消这层转动，使四个凹口和底座对齐。
    const box = await ctx.resources.entity('minecraft:shulker_box', {
      variant,
      optional: true,
      pose: { controls: { open }, parts: { lid: { y: -270 * open } } },
    });
    if (box) {
      box.object.position.y = -(1 + open / 2) / 2;
      group.add(box.object);
      if (open > 0) {
        const inside = (await ctx.resources.block(str(params.block, 'minecraft:dirt'))).single();
        inside.scale.setScalar(0.85);
        inside.rotation.y = Math.PI / 2;
        group.add(inside);
      }
    } else {
      group.add((await ctx.resources.block('minecraft:amethyst_block')).single());
    }
    const light = box && boxLighting(THREE, box.object, variant === 'default');
    const intensity = num(params.rim, 0.42);
    const spread = { value: new THREE.Vector2() };
    const rim = ctx.post(RIM, { spread, intensity: { value: intensity } });

    const gain = num(params.volume, 0.4);
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, appearAt(win), { gain });
    if (typeof params.exitSound === 'string') ctx.audio.cue(params.exitSound, retreatAt(win), { gain: num(params.exitVolume, gain) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const pose = poseAt(t, win);
        group.visible = pose.visible;
        rim.enabled = pose.visible && intensity > 0;
        if (!pose.visible) return;
        const unit = pose.width * 3 * scale;
        // 把竖屏多出的高度和用户缩放引起的外沿变化加回下落行程。
        const travel = Math.min(1, Math.max(0, (pose.y - 2) / 248));
        const edge = (stage.height - 1080) / 2 + (scale - 1) * 263;
        group.position.set(pose.x * 3, -pose.y * 3 - edge * travel, 0);
        group.rotation.set(pose.pitch * DEG, pose.yaw * DEG, pose.roll * DEG, 'ZXY');
        group.scale.setScalar(unit);
        light?.(group);
        const radius = unit / 88;
        spread.value.set(radius / stage.width, radius / stage.height);
      },
      dispose() {
        scene.remove(group);
      },
    };
  },
};

export default template;

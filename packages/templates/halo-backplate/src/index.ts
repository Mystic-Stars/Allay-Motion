// C197。圆片和立体弩各自回弹，底片着色器只绘制圆片。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { bool, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { PLATE_FRAGMENT, PLATE_VERTEX } from './disc';
import { appearAt, DISC_DIAMETER, exitAt, poseAt, SEG } from './layout';

const RAD = Math.PI / 180;

// 以原版展开弩的弓梢和弩托为锚点。翻转、厚度和倾斜都施加在资源模型上。
async function weapon(ctx: SetupContext, unit: number, size: number) {
  const { THREE, params, resources } = ctx;
  const id = str(params.item, 'minecraft:crossbow');
  const handle = await resources.item(id);
  const model = handle.single({ view: 'model' });
  const align = new THREE.Group();
  align.add(model);
  align.rotation.z = 45 * RAD;
  align.scale.set(-1, 1, handle.kind === 'item' ? num(params.thickness, 3) : 1);
  const turn = new THREE.Group();
  const crossbow = id === 'minecraft:crossbow';
  turn.rotation.set(0, (crossbow ? 27 : 20) * RAD, (crossbow ? 107 : 108) * RAD, 'ZYX');
  turn.add(align);
  const fit = new THREE.Group();
  fit.add(turn);
  if (crossbow) {
    fit.scale.set(156.5 * unit, 133.5 * unit, 135 * unit);
    fit.position.set(-12.15 * unit, 3.25 * unit, 0);
  } else {
    fit.scale.setScalar((handle.kind === 'item' ? 125 : 104) * unit);
  }

  const root = new THREE.Group();
  root.renderOrder = 1;
  ctx.scene.add(root);
  const compose = () => ctx.compositions.create({ width: 232 * unit, height: 206 * unit });
  const body = compose();
  body.scene.add(fit);
  root.add(body.object);

  // 给弓臂一束从左边照来的紫光。灯片以同一模型的透明度为遮罩，弦和弓臂间仍能看到底片。
  const tint = bool(params.tint, true);
  const light = tint ? compose() : null;
  const mask = tint ? compose() : null;
  if (light && mask) {
    mask.scene.add(fit.clone());
    light.setMatte(mask, 'alpha');
    light.object.renderOrder = 2;
    root.add(light.object);
    const geometry = new THREE.PlaneGeometry(250 * unit, 230 * unit, 6, 1);
    const colour = new THREE.Color(rgbOf(params.accentColor, '#CB29B3'));
    // 补光集中在弦附近，两侧留出弓臂和钢蓝弩托的暗面。
    const falloff = crossbow ? [0, 0.055, 0.22, 0.006, 0, 0, 0] : [0.04, 0.17, 0.37, 0.02, 0, 0, 0];
    const values = new Float32Array(14 * 4);
    for (let i = 0; i < 14; i++) {
      values.set([colour.r, colour.g, colour.b, falloff[i % 7]!], i * 4);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(values, 4));
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false });
    light.scene.add(new THREE.Mesh(geometry, material));
  }

  return {
    update(scale: number, blurRadius: number) {
      root.visible = scale > 0;
      root.scale.setScalar(scale * size);
      const blur = unit * blurRadius / Math.max(0.3, scale);
      body.setEffects({
        hue: tint ? 176 : 0, saturation: tint ? (crossbow ? -0.61 : -0.41) : 0,
        brightness: tint ? (crossbow ? 0.131 : 0.084) : 0, contrast: tint ? (crossbow ? 0.16 : 0.23) : 0,
        shadow: num(params.shadow, 0.42), shadowX: -1.3 * unit, shadowY: -3 * unit,
        shadowRadius: (crossbow ? 9 : 12) * unit, blur,
      });
      light?.setEffects({ blur });
    },
    dispose() {
      light?.dispose();
      mask?.dispose();
      body.dispose();
    },
  };
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const defaults = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, defaults.inDuration),
      num(params.hold, defaults.hold), num(params.outDuration, defaults.outDuration));
    const overshoot = num(params.overshoot, 0.157);
    const size = num(params.scale, 1);
    const fit = Math.min(stage.height / 360, stage.width / 264);
    const unit = fit * size;
    const rgb = (hex: string) => {
      const n = Number.parseInt(hex.slice(1), 16);
      return new THREE.Vector3(n >> 16, (n >> 8) & 255, n & 255).multiplyScalar(1 / 255);
    };
    const uniforms = {
      uTop: { value: rgb(rgbOf(params.topColor, '#8B0082')) },
      uBottom: { value: rgb(rgbOf(params.bottomColor, '#3C0C3C')) },
      uRim: { value: rgb(rgbOf(params.rimColor, '#ED1FF2')) },
      uTexture: { value: num(params.textureStrength, 1) },
      uRadius: { value: 0 }, uSoftness: { value: 0 }, uSpan: { value: 0 },
    };
    const geometry = new THREE.PlaneGeometry(2, 2);
    const material = new THREE.ShaderMaterial({
      vertexShader: PLATE_VERTEX, fragmentShader: PLATE_FRAGMENT, uniforms,
      transparent: true, depthTest: false, depthWrite: false,
    });
    const plate = new THREE.Mesh(geometry, material);
    plate.position.z = -1;
    ctx.scene.add(plate);
    const item = await weapon(ctx, fit, size);
    const gain = num(params.volume, 0.4);
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, appearAt(win), { gain });
    if (typeof params.outSound === 'string') ctx.audio.cue(params.outSound, exitAt(win), { gain });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const pose = poseAt(t, win, overshoot);
        const radius = pose.disc * DISC_DIAMETER / 2;
        const span = radius + 17;
        plate.visible = radius > 0;
        plate.scale.setScalar(span * unit);
        plate.position.set(pose.x * unit, pose.y * unit, -1);
        uniforms.uRadius.value = radius;
        uniforms.uSoftness.value = pose.softness;
        uniforms.uSpan.value = span;
        item.update(pose.item, pose.itemBlur);
      },
      dispose() {
        item.dispose();
        geometry.dispose();
        material.dispose();
      },
    };
  },
};

export default template;

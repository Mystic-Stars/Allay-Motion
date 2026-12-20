import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { frameTime } from '../../_lib/src/digit-slots';
import { num, str } from '../../_lib/src/gui-kit';
import { refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { softSilhouette } from '../../_lib/src/soft-silhouette';
import { itemMap } from '../../_lib/src/split-item';
import { overlayWindows } from '../../_lib/src/timing';
import { cueFrames, digitInset, featherAt, poseAt, SEG, tallyAt } from './layout';
import { numberPanel } from './panel';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params, scene } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.6), num(params.hold, 1.45), num(params.outDuration, 1 / 6));
    const start = num(params.start, 18);
    const end = num(params.end, 18);
    const id = str(params.item, 'minecraft:feather');
    const feather = id === 'minecraft:feather';
    const handle = await ctx.resources.item(id);
    const map = handle.kind === 'item' ? itemMap(ctx, handle) : null;
    const silhouette = map ? softSilhouette(ctx, map, 4, feather ? 1.47 : 1.8) : null;
    const root = new THREE.Group();
    const icon = new THREE.Group();
    const panel = numberPanel(ctx);
    const layer = feather && map ? ctx.compositions.create({ width: 380, height: 460 }) : null;
    if (layer) {
      layer.scene.add(icon);
      root.add(layer.object);
      layer.object.matrixAutoUpdate = false;
    } else {
      root.add(icon);
    }
    root.add(panel.object);
    root.scale.setScalar(Math.min(1.5 * num(params.scale, 1), stage.width / 750, stage.height / 590));
    scene.add(root);
    const geo = new THREE.PlaneGeometry(1, 1);
    const halo = new THREE.MeshBasicMaterial({ color: feather ? 0x321436 : 0x000000, map: silhouette?.texture ?? null, transparent: true, depthWrite: false });
    const fade = { value: 1 };
    // 使用资源栈的羽毛轮廓。轴和羽片分别着色，其它物品保留原色。
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { tex: { value: map }, fade, tint: { value: Number(feather) } },
      vertexShader: `varying vec2 vUv;
        void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `varying vec2 vUv;
        uniform sampler2D tex;
        uniform float fade, tint;
        void main(){
          vec4 c = texture2D(tex,vUv);
          if(c.a < 0.01) discard;
          if(tint > 0.5){
            vec2 cell = floor(vUv * 16.0);
            float h = (cell.y + cell.x) / 30.0;
            vec3 purple = mix(vec3(0.123,0.017,0.35),vec3(0.79,0.064,1.0),h);
            vec3 gold = mix(vec3(0.97,0.92,0.12),vec3(0.97,0.20,0.05),h);
            // 羽轴是贴图内的灰色暗纹，沿对角线两侧弯曲。
            c.rgb = c.g < 0.37 ? gold : purple * (0.5 + 0.76*c.g);
          }
          gl_FragColor=vec4(c.rgb,c.a*fade);
          #include <colorspace_fragment>
        }`,
    });
    if (map) {
      icon.add(new THREE.Mesh(geo, material));
      if (silhouette) {
        const glow = new THREE.Mesh(geo, halo);
        glow.scale.setScalar(silhouette.scale);
        glow.position.z = -0.1;
        icon.add(glow);
      }
    } else {
      icon.add(handle.single({ view: 'gui' }));
    }
    icon.rotation.z = feather ? Math.PI / 6 : 0;
    if (typeof params.sound === 'string') {
      for (const f of cueFrames(start, end)) {
        ctx.audio.cue(params.sound, timeAtRef(f, win, SEG), { gain: num(params.volume, 0.25) * (f === 7 ? 1 : 0.3), rate: f === 7 ? 1 : 1.25 });
      }
    }
    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const f = refFrameAt(t, win, SEG);
        const pose = poseAt(f);
        // 原片首帧仍有羽毛尖，末帧前一帧仍有残影。保护导出首尾整个快门窗口。
        root.visible = Math.min(t, win.duration - t) * stage.fps > 0.5 && pose.scale > 0;
        if (!root.visible) return;
        if (layer) {
          const g = featherAt(f);
          const { object } = layer;
          object.position.set(g.x, g.y, 0);
          object.scale.set(g.xx, g.yy, 1);
          object.updateMatrix();
          // 矩阵按列存储，两个方向的剪切量彼此独立。
          object.matrix.elements[1] = g.yx;
          object.matrix.elements[4] = g.xy;
          layer.setEffects({ blur: g.blur });
          layer.setOpacity(pose.itemAlpha);
        } else {
          icon.position.set(pose.x, 4, 0);
        }
        icon.scale.setScalar((feather ? 290 : 280) * pose.scale * (map ? 1 : pose.itemAlpha));
        fade.value = layer ? 1 : pose.itemAlpha;
        halo.opacity = layer ? 0.74 : 0.97 * pose.itemAlpha;
        panel.update(pose, tallyAt(refFrameAt(frameTime(t, stage.fps), win, SEG), start, end), digitInset(f));
      },
      dispose() {
        layer?.scene.remove(icon);
        layer?.dispose();
        panel.dispose();
        geo.dispose();
        halo.dispose();
        material.dispose();
        silhouette?.texture.dispose();
      },
    };
  },
};
export default template;

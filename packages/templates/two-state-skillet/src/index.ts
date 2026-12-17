import type { TemplateModule } from '@allay/template-sdk';
import { firstTexture, num, rgbOf } from '../../_lib/src/gui-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { shadowIcon } from '../../_lib/src/shadow-icon';
import { COOK, particleAt, plumes, SEG, stateAt } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params } = ctx;
    const clock = recipeClock(ctx, SEG);
    const root = new THREE.Group();
    root.scale.setScalar(Math.min(stage.width / 540, stage.height / 540));
    ctx.scene.add(root);
    const raw = await shadowIcon(ctx, 'raw', '1', 0.047, 0.52);
    const cooked = await shadowIcon(ctx, 'cooked', '2', 0.047, 0.52);
    root.add(raw.root, cooked.root);

    const tracks = plumes(num(params.steam, 4));
    const textures: (InstanceType<typeof THREE.Texture> | null)[] = [];
    if (tracks.length) {
      for (let i = 0; i < 8; i++) {
        const found = await firstTexture(ctx, [`minecraft:particle/generic_${i}`]);
        textures.push(found?.texture ?? null);
      }
    }
    const quad = new THREE.PlaneGeometry(1, 1);
    const heat = new THREE.Color(rgbOf(params.heat, '#CB9057'));
    const smoke = tracks.map((track) => {
      // 复制到开发模式后元组退化为混合数组，显式取数值亮度。
      const brightness = Number(track[7]);
      const color = new THREE.Color('#FFFFFF').lerp(heat, brightness <= 0.6 ? 0.45 : 0.025);
      const material = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false });
      const mesh = new THREE.Mesh(quad, material);
      root.add(mesh);
      return { track, mesh, material };
    });
    clock.cue(1, 'placeSound', 'placeVolume');
    clock.cue(COOK);
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        const s = stateAt(f, frame);
        root.visible = visible && s.alpha > 0;
        raw.root.visible = !s.cooked;
        cooked.root.visible = s.cooked;
        const icon = s.cooked ? cooked : raw;
        icon.root.position.set(s.x - 480, 270 - s.y, 0);
        icon.root.scale.setScalar(268 * s.scale);
        icon.root.rotation.z = -s.angle * Math.PI / 180;
        icon.fade(s.alpha);
        for (const { track, mesh, material } of smoke) {
          const p = particleAt(track, f, frame);
          mesh.visible = p.alpha > 0;
          if (!mesh.visible) continue;
          const texture = textures[p.index] ?? null;
          if (!!material.map !== !!texture) material.needsUpdate = true;
          material.map = texture;
          material.opacity = p.alpha * s.alpha;
          mesh.position.set(p.x - 480, 270 - p.y, -180);
          mesh.scale.setScalar(texture ? p.size : p.size * (p.index + 1) / 16);
        }
      },
      dispose() {
        raw.dispose();
        cooked.dispose();
        quad.dispose();
        for (const { material } of smoke) material.dispose();
      },
    };
  },
};
export default template;

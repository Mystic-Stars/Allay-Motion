import { bool, str } from '../../_lib/src/gui-kit';
import { portrait } from '../../_lib/src/p20-player-card';
import { inspection } from './layout';
import { exposure, moon } from './moon';

export default portrait(13, 366, 380, async s => {
  const { THREE, params, stage } = s.ctx;
  const extent = { value: new THREE.Vector2(stage.width / s.fit, stage.height / s.fit) };
  const accent = { value: new THREE.Color(s.accent) };
  const solid = { value: bool(params.solid, false) };
  const zoom = { value: 1 }, deckY = { value: 0 }, bladeY = { value: 0 };
  const levels = { value: new THREE.Vector3() };
  s.backdrop(moon, { frame: s.frame, open: s.open, zoom, extent, solid, accent }).renderOrder = -200;
  const effect = s.ctx.post(exposure, { extent, levels, accent, solid, zoom, deckY, bladeY });
  const { player, holder } = await s.actor(321, 363, 354);
  const blade = await s.item('item', 319, 210, 147, 'model');
  blade.rotation.z = -.73;
  const block = await s.ctx.resources.block(str(params.block, 'minecraft:smithing_table'), { optional: true });
  const stand = s.group(318, 357, 260);
  const pitch = .21;
  const halfHeight = 87 * Math.cos(pitch) + 86 * Math.sin(pitch);
  if (block) {
    const base = block.single();
    base.scale.set(296, 174, 172);
    base.rotation.x = pitch;
    stand.add(base);
  }
  const firstExposure = Math.max(.5, s.sample(.5 / stage.fps).f);
  return f => {
    const shot = inspection(f);
    zoom.value = shot.zoom;
    deckY.value = shot.deckY;
    bladeY.value = shot.bladeY;
    levels.value.set(shot.bright, shot.mid, shot.dark);
    // 共用舞台在 f1 才开始开窗，本片 f1 已经有月光。首末曝光留半帧余量。
    s.root.visible = shot.bright > 0 && f > firstExposure && f < 374.5;
    effect.enabled = s.root.visible;
    holder.scale.setScalar(shot.zoom);
    holder.position.y = -183 * shot.zoom;
    const lift = 216 - shot.bladeY;
    player?.setPose({ headPitch: 9 - lift * .25, parts: { rightArm: { x: -46 - lift * .32, z: -9 },
      leftArm: { x: -43 - lift * .32, z: 8 } } });
    blade.position.y = 180 - shot.bladeY;
    blade.scale.setScalar(shot.zoom);
    blade.rotation.y = .13 * Math.sin(f * .031);
    stand.scale.setScalar(shot.zoom);
    stand.position.y = 180 - shot.deckY - halfHeight * shot.zoom;
  };
});

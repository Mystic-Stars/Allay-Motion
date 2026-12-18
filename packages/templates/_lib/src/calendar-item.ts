// 日历物品格。箱子用带锁扣的实体，框架按原版方块的底座和凸起分开画。
import type { SetupContext } from '@allay/template-sdk';

export async function calendarItem(ctx: SetupContext, id: string) {
  const { THREE, resources } = ctx;
  const holder = new THREE.Group();
  const meshes: InstanceType<typeof THREE.MeshBasicMaterial>[] = [];
  const shapes: InstanceType<typeof THREE.BoxGeometry>[] = [];
  const tilt = new THREE.Group();
  tilt.rotation.set(Math.PI / 6, -Math.PI / 4, 0);
  holder.add(tilt);
  if (id === 'minecraft:chest') {
    const chest = await resources.entity(id, { optional: true });
    if (chest) {
      chest.object.position.y = -7 / 16;
      tilt.add(chest.object);
      tilt.scale.setScalar(88);
    }
  } else if (id === 'minecraft:end_portal_frame') {
    const tile = async (name: string, tint: string) => {
      const map = await resources.texture(`minecraft:block/${name}`, { optional: true });
      const mat = new THREE.MeshBasicMaterial({ map, color: new THREE.Color(map ? tint : '#42726A') });
      meshes.push(mat);
      return mat;
    };
    const base = new THREE.BoxGeometry(16, 13, 16);
    const eye = new THREE.BoxGeometry(8, 3, 8);
    shapes.push(base, eye);
    const side = await tile('end_portal_frame_side', '#BCBCBC');
    const top = await tile('end_portal_frame_top', '#FFFFFF');
    const stone = await tile('end_stone', '#888888');
    const lens = await tile('end_portal_frame_eye', '#FFFFFF');
    const frame = new THREE.Mesh(base, [side, side, top, stone, side, side]);
    frame.position.y = -1.5;
    const cap = new THREE.Mesh(eye, lens);
    cap.position.y = 6.5;
    tilt.add(frame);
    tilt.add(cap);
    tilt.scale.setScalar(5.55);
  } else {
    const item = await resources.item(id, { optional: true });
    if (item) {
      const crossed = id === 'minecraft:diamond_sword';
      const object = item.single({ view: 'gui', glint: crossed });
      object.scale.setScalar(crossed ? 124 : 142);
      holder.add(object);
      if (crossed) {
        const back = item.single({ view: 'gui', glint: true });
        back.scale.set(-124, 124, 124);
        back.position.z = -10;
        holder.add(back);
      }
    }
  }
  return {
    holder,
    dispose() {
      for (const g of shapes) g.dispose();
      for (const m of meshes) m.dispose();
    },
  };
}

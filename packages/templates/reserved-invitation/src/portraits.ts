import type { PlayerSkin, SetupContext } from '@allay/template-sdk';
import { num } from '../../_lib/src/gui-kit';
import { shaderQuad, type Uniforms } from '../../_lib/src/shader-kit';
import { COUNTS, FACE, MAIN, ROW_OFFSET, SLOT_X, faceScale, inviteFrame, type placement } from './layout';
import { matteShader } from './stage';

type Node = InstanceType<SetupContext['THREE']['Object3D']>;
type Layout = ReturnType<typeof placement>;
interface Seat {
  row: number;
  col: number;
  portrait: Node;
  entity: boolean;
}

export function skinOf(value: unknown): PlayerSkin {
  if (!value || typeof value !== 'object' || !('source' in value)) return null;
  const model = 'model' in value && value.model === 'slim' ? 'slim' : 'wide';
  if (value.source === 'user' && 'id' in value && typeof value.id === 'string' && value.id.trim()) {
    return { source: 'user', model, id: value.id };
  }
  return model === 'slim' ? { source: 'default', model } : null;
}

// 无可用皮肤时显示通用的人员剪影标牌，仍能分清空席与已占席。
const badge = /* glsl */ `
varying vec2 mark;
void main() {
  vec2 p = abs(floor(mark * 16.) - 7.5);
  float y = floor(mark.y * 16.);
  bool disk = y >= 7. && y <= 13. && p.x < (y == 7. || y == 13. ? 2. : 3.);
  bool shoulders = y >= 2. && y <= 5. && p.x < y * -1. + 8.;
  vec3 c = mix(vec3(.027, .032, .051), vec3(.082, .097, .145), mark.y);
  if (max(p.x, p.y) > 7.) c = vec3(.25, .28, .35);
  if (disk || shoulders) c = mix(vec3(.35, .38, .48), vec3(.87, .9, .95), mark.y);
  gl_FragColor = vec4(c, 1.);
}
`;

export async function portraits(ctx: SetupContext, place: Layout, common: Uniforms) {
  const { params, THREE } = ctx;
  // 实体只在 setup 取一次。相同皮肤共享几何体和材质，每个座位有自己的变换。
  const models = new Map<string, Node | null>();
  async function model(skin: PlayerSkin): Promise<Node | null> {
    const key = JSON.stringify(skin);
    if (!models.has(key)) {
      const head = await ctx.resources.entity('minecraft:player_head', { skin, optional: true });
      models.set(key, head?.object ?? null);
    }
    return models.get(key) ?? null;
  }

  const seats: Seat[] = [];
  let symbol: Node | undefined;
  function missing() {
    if (!symbol) {
      const material = new THREE.ShaderMaterial({
        vertexShader: 'varying vec2 mark; void main(){mark=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: badge,
      });
      symbol = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    }
    return symbol.clone();
  }
  const { unit } = place;
  const area = new THREE.Vector2(252, 348);
  const size = { width: area.x * unit, height: area.y * unit };
  const faces = ctx.compositions.create(size);
  const matte = ctx.compositions.create(size);
  const mask = shaderQuad(ctx, {
    ...size, fragment: matteShader, uniforms: { ...common, uPortraitArea: { value: area } },
  });
  matte.scene.add(mask.mesh);
  faces.setMatte(matte);
  faces.object.position.set(place.x, place.y, 1);
  faces.object.renderOrder = 1;
  ctx.scene.add(faces.object);

  for (const [row, initial] of COUNTS.entries()) {
    const count = Math.min(5, Math.max(0, Math.round(num(params['count' + (row + 1)], initial))));
    for (let col = 0; col < count; col++) {
      const key = row === MAIN && col === 4 ? 'skin' : 'row' + (row + 1) + 'skin' + (col + 1);
      const skin = skinOf(params[key]);
      const head = await model(skin) ?? (skin ? await model(null) : null);
      const portrait = head?.clone() ?? missing();
      faces.scene.add(portrait);
      seats.push({ row, col, portrait, entity: !!head });
    }
  }
  const ease = ctx.ease.from(params.easing ?? 'linear');
  function update(frame: number, y: number, visible: boolean) {
    faces.object.visible = visible;
    const arrival = inviteFrame(frame, ease);
    for (const seat of seats) {
      const { row, col, portrait, entity } = seat;
      const center = y + ROW_OFFSET[row]!;
      const t = row === MAIN && col === 4 ? arrival : frame;
      const side = FACE * faceScale(t, row, col);
      portrait.visible = side > 0 && center + side * .54 > 36 && center - side * .54 < 354;
      // 玩家头底面为原点，一面宽半格；剪影标牌以自身中心定位。
      portrait.position.set((SLOT_X[col]! - 320) * unit, (180 - center - (entity ? side / 2 : 0)) * unit, 0);
      portrait.scale.setScalar(unit * side * (entity ? 2 : 1));
    }
  }
  return { update, dispose() {
    // 由合成回收内部的平面和材质；不单独释放共享的实体贴图。
    faces.dispose();
    matte.dispose();
  } };
}

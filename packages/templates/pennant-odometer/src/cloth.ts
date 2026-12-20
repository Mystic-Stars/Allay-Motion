import type { ParamValue, PlayerSkin, SetupContext } from '@allay/template-sdk';
import { foldEdge, printAt, type pennantAt } from './motion';

// 旗面是图形界面。折回的尖端覆盖正面和杆，暗纹的眼线在布的两面都朝上。
const PENNANT = `
varying vec2 point;
uniform vec3 dye;
uniform bool emblem;
uniform float rod, fold, reach;

float hem(float x, bool folded) {
  return (folded ? reach : 177.1) - 4.088*floor(abs(x)/4.088+.5);
}

vec3 cloth(vec2 p, bool folded) {
  float side = 47.01-abs(p.x);
  float bottom = hem(p.x,folded)-p.y;
  if (side < 4.09 || bottom < 4.09 || p.y < -6.12) return vec3(.0004);
  float bevel = folded ? side-4.09 : min(side-4.09,(bottom-4.09)*.74);
  vec3 c = dye*(1.+.65*exp(-bevel/3.25));
  if (p.y < 10.2) {
    c = dye*vec3(.62,.752,.47) + dye*.48*exp(-(p.y+6.12)/4.5);
  }
  vec2 face = vec2(p.x,folded ? 151.2-p.y : p.y);
  if (emblem && abs(face.x+.75)<26.88 && abs(face.y-75.6)<26.88) c = dye * vec3(.078,.628,.003);
  if (folded) c += dye*.73*exp(-abs(p.y+rod-fold)/4.5);
  return c;
}

void main() {
  float x = point.x;
  float y = 180.-point.y;
  float dy = y-rod;
  float ax = abs(x);
  float reverseY = 2.*fold-y-rod;
  vec3 rgb;
  float alpha = 1.;
  if (y<=fold && ax<47.01 && reverseY>=-10.2 && reverseY<hem(x,true)) {
    rgb = cloth(vec2(x,reverseY),true);
  } else if (y<=fold && ax<47.01 && dy>=-10.2 && dy<hem(x,false)) {
    rgb = cloth(vec2(x,dy),false);
  } else if (y<=fold && ax<71.5 && abs(dy)<10.2) {
    float rim = min(71.5-ax,10.2-abs(dy));
    rgb = rim<4.09 ? vec3(.0004) : vec3(.097,.097,.082)*(.81+.3*exp(-(rim-4.09)/2.4));
  } else {
    vec2 s = vec2(x-1.,dy-2.8);
    float edge = max(abs(s.x)-46.,(abs(s.x)+s.y-178.)*.707);
    float drop = max(max(edge,-8.-s.y),s.y-min(fold-rod,177.1));
    vec2 cap = max(vec2(abs(s.x)-70.,abs(s.y)-9.),0.);
    float dist = min(max(drop,0.), length(cap));
    alpha = .34*exp(-dist*dist/63.);
    if (alpha<.003) discard;
    rgb = vec3(0.);
  }
  gl_FragColor = vec4(rgb,alpha);
  #include <colorspace_fragment>
}`;

export function makePennant(ctx: SetupContext, color: string, emblem: boolean) {
  const { THREE } = ctx;
  const rod = { value: 0 };
  const fold = { value: 0 };
  const reach = { value: 0 };
  const geometry = new THREE.PlaneGeometry(200, 360);
  const material = new THREE.ShaderMaterial({
    uniforms: { rod, fold, reach, dye: { value: new THREE.Color(color) }, emblem: { value: emblem } },
    transparent: true, depthWrite: false,
    vertexShader: `varying vec2 point;
      void main() {
        point = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: PENNANT,
  });
  const object = new THREE.Mesh(geometry, material);
  object.position.z = 2;
  return {
    object,
    update(pose: ReturnType<typeof pennantAt>) {
      rod.value = pose.rod;
      fold.value = pose.fold;
      reach.value = foldEdge(pose.rod, pose.fold).reach;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

function chosenSkin(value: ParamValue | undefined): PlayerSkin {
  if (!value || typeof value !== 'object' || !('source' in value)) return null;
  const model = 'model' in value && value.model === 'slim' ? 'slim' : 'wide';
  if (value.source === 'user' && 'id' in value && typeof value.id === 'string') return { source: 'user', id: value.id, model };
  return { source: 'default', model };
}

// 在小合成里正对玩家头模型。乘色将头部印在深绿底上，遮罩只裁翻到背面的部分。
export async function makePrint(ctx: SetupContext) {
  const head = await ctx.resources.entity('minecraft:player_head', { skin: chosenSkin(ctx.params.skin), optional: true });
  if (!head) return null;
  const { THREE } = ctx;
  const size = 162;
  const print = ctx.compositions.create({ width: size, height: size });
  const matte = ctx.compositions.create({ width: size, height: size });
  head.object.scale.setScalar(size * 2);
  head.object.position.y = -size / 2;
  print.scene.add(head.object);
  print.object.scale.setScalar(53.76 / size);
  print.setBlend('multiply');
  print.setOpacity(.815);
  print.setMatte(matte);
  const back = { value: false };
  const line = { value: 0 };
  const tip = { value: 0 };
  const mask = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.ShaderMaterial({
    uniforms: { back, line, tip },
    vertexShader: `varying vec2 p;
      void main() {
        p = (uv-.5)*53.76;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `varying vec2 p;
      uniform bool back;
      uniform float line, tip;
      void main() {
        float stepY = 4.088*floor(abs(p.x-.75)/4.088+.5);
        if (-p.y>line || (!back && -p.y>=tip+stepY)) discard;
        gl_FragColor = vec4(1.);
      }`,
  }));
  matte.scene.add(mask);
  return {
    object: print.object,
    update(pose: ReturnType<typeof pennantAt>) {
      const at = printAt(pose.rod, pose.fold);
      print.object.visible = at.visible;
      print.object.position.set(-.75,180-at.y,3);
      back.value = at.back;
      line.value = pose.fold-at.y;
      tip.value = foldEdge(pose.rod, pose.fold).tip - at.y;
    },
    dispose() {
      print.dispose();
      matte.dispose();
    },
  };
}

import type { SetupContext } from '@allay/template-sdk';
import { materialCopies } from '../../_lib/src/material-copies';

type Three = SetupContext['THREE'];
type Node = InstanceType<Three['Object3D']>;
type Material = InstanceType<Three['Material']>;
type Effect = 'player' | 'item' | 'heading' | 'copy';

// 对本实例着色，保留运行时模型、皮肤、物品、字体及各自的透明规则。
const finish: Record<Effect, string> = {
  player: /* glsl */ `
    vec2 q = portraitPoint;
    float faceLight = smoothstep(.0,.9,portraitNormal.z);
    float arm = 1. - smoothstep(266.,294.,q.x);
    float hot = arm * smoothstep(19.,27.,portraitFrame) * (1.-smoothstep(120.,197.,portraitFrame));
    float pants = smoothstep(218.,245.,q.y) * smoothstep(304.,329.,q.x);
    float front = mix(.43,1.78,faceLight) + max(0.,portraitNormal.y)*1.1;
    float shoulder = (1.-smoothstep(146.,190.,q.y))*smoothstep(126.,152.,q.y);
    vec3 color = gl_FragColor.rgb * (front + hot*2.45 + pants*1.15 + shoulder*.55);
    float rim = pow(1.-abs(portraitNormal.z),3.);
    color += vec3(.027,.014,.059) * (.3 + .65*rim + .35*pants);
    color += vec3(.39,.33,.26) * hot * max(0.,portraitNormal.y);
    gl_FragColor.rgb = min(vec3(1.),color);
  `,
  item: /* glsl */ `
    float value = dot(gl_FragColor.rgb,vec3(.2,.66,.14));
    vec3 steel = mix(vec3(.008,.006,.03),portraitAccent*.22,smoothstep(.012,.37,value));
    steel = mix(steel,vec3(.96,.915,1.),smoothstep(.42,.78,value));
    vec2 q = portraitPoint;
    steel += portraitAccent * (.54 * exp(-abs(q.y-178.)*.075)) * smoothstep(.03,.44,value);
    gl_FragColor.rgb = mix(gl_FragColor.rgb,steel,portraitAmount);
  `,
  heading: /* glsl */ `
    float y = smoothstep(25.,50.,portraitPoint.y);
    vec3 ink = mix(portraitAccent * .75, vec3(1.), .15 + .7*y);
    gl_FragColor.rgb *= ink;
  `,
  copy: /* glsl */ `
    float x = (portraitPoint.x-451.) / 144.;
    float edge = smoothstep(.33,1.02,x);
    gl_FragColor.rgb *= 1. - .91 * edge;
    gl_FragColor.a *= 1. - smoothstep(portraitAmount-.18,portraitAmount+.02,x);
  `,
};

export function lightInstance(ctx: SetupContext, root: Node, effect: Effect, fit: number,
  frame: { value: number }, accent: string, amount = { value: 1 }) {
  const { THREE } = ctx;
  const uniforms = {
    portraitFrame: frame, portraitAccent: { value: new THREE.Color(accent) },
    portraitFit: { value: fit }, portraitAmount: amount,
  };
  function extend(material: Material) {
    const key = material.customProgramCacheKey();
    const before = material.onBeforeCompile.bind(material);
    material.onBeforeCompile = (...[shader, renderer]: Parameters<Material['onBeforeCompile']>) => {
      before(shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      const varyings = 'varying vec2 portraitPoint; varying vec3 portraitNormal;\n';
      shader.vertexShader = varyings + 'uniform float portraitFit;\n' + shader.vertexShader.replace(
        /void\s+main\s*\(\s*\)\s*\{/, /* glsl */ `void main() {
          vec4 world = modelMatrix * vec4(position,1.);
          portraitPoint = world.xy*vec2(1.,-1.)/portraitFit + vec2(320.,180.);
          portraitNormal = normalize(normalMatrix * normal);
        `);
      shader.fragmentShader = varyings + 'uniform vec3 portraitAccent; uniform float portraitFrame, portraitAmount;\n'
        + shader.fragmentShader.replace('#include <colorspace_fragment>', '{\n' + finish[effect] + '\n}\n#include <colorspace_fragment>');
    };
    material.customProgramCacheKey = () => `${key}|affinity-${effect}`;
  }
  const materials = materialCopies(THREE, root, extend);
  // 玩家实体着色器没有自定义宏，皮肤和灯光都由 uniform 提供。浅拷贝保留原贴图和灯光引用。
  const copies = new Map<Material, Material>();
  root.traverse(node => {
    if (effect !== 'player' || !(node instanceof THREE.Mesh) || !(node.material instanceof THREE.ShaderMaterial)) return;
    const source = node.material;
    let local = copies.get(source);
    if (!local) {
      const shader = new THREE.ShaderMaterial({
        vertexShader: source.vertexShader, fragmentShader: source.fragmentShader, uniforms: { ...source.uniforms },
        side: source.side, transparent: source.transparent, depthWrite: source.depthWrite,
        depthTest: source.depthTest, blending: source.blending,
      });
      shader.onBeforeCompile = source.onBeforeCompile;
      extend(shader);
      copies.set(source, shader);
      local = shader;
    }
    node.material = local;
  });
  return { dispose() {
    materials.dispose();
    for (const material of copies.values()) material.dispose();
  } };
}

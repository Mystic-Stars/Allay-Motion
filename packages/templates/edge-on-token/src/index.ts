// C119。实际轮廓、侧壁和纹理均来自当前物品句柄。只给标准钻石剑做可关闭的双色镀层。
import type { SetupContext, TemplateModule } from '@allay/template-sdk';
import { bool, num, str } from '../../_lib/src/gui-kit';
import { trackedItem } from '../../_lib/src/item-track';
import { refDurations } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { bladeYaw, LENGTH, popStart, poseAt, SEG } from './layout';

type Surface = InstanceType<SetupContext['THREE']['MeshBasicMaterial']>;

function finish(material: Surface, tint: boolean) {
  const line = { value: -1 };
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '|token-reflection';
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    shader.uniforms.tokenTint = { value: Number(tint) };
    shader.uniforms.tokenLine = line;
    shader.vertexShader = 'varying vec2 tokenPoint;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      tokenPoint = vec2(position.x-position.y, position.x+position.y)*.5;
    `);
    shader.fragmentShader = 'varying vec2 tokenPoint; uniform float tokenLine, tokenTint;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
      float h = tokenPoint.y+.5;
      float light = sqrt(dot(diffuseColor.rgb,vec3(.2126,.7152,.0722)));
      float enamel = smoothstep(.17,.69,light);
      vec3 steel = mix(vec3(.052,.025,.030),vec3(.99,.88,.90),enamel);
      vec3 red = mix(vec3(.112,.003,.004),vec3(.97,.112,.065),enamel);
      vec3 metal = mix(steel,red,smoothstep(.59,.79,h));
      vec3 grip = mix(vec3(.036,.003,.025),vec3(.58,.153,.029),smoothstep(.19,.43,light));
      vec3 guard = mix(vec3(.097,.065,.17),vec3(.94,.85,1.),smoothstep(.19,.48,light));
      float crosspiece = step(.27,h)*(1.-step(.5,h))*smoothstep(.043,.09,abs(tokenPoint.x));
      vec3 coating = mix(mix(grip,metal,smoothstep(.37,.47,h)),guard,crosspiece);
      diffuseColor.rgb = mix(diffuseColor.rgb,coating,tokenTint);
      #include <color_fragment>
      float band = 1.-smoothstep(.011,.066,abs(h-tokenLine+.13*tokenPoint.x));
      diffuseColor.rgb += vec3(.048,.037,.062)*band;
    `);
  };
  return line;
}

// 从原件的 alpha 取一层柔影。稀疏的采样沿圆盘分布，避免重复绘制整件物品的每一面。
const SHADOW = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D icon;
  uniform float strength;
  void main(){
    vec2 q = (vUv-.5)*1.55+.5;
    float sum = 0.;
    vec2 ray = vec2(1.,0.);
    for(int i=0;i<32;i++){
      vec2 p = q + ray*.108*sqrt(-2.*log(1.-(float(i)+.5)/32.));
      if(all(lessThan(abs(p-.5),vec2(.5)))) sum += texture2D(icon,p).a;
      ray = mat2(-.73737,.67549,-.67549,-.73737)*ray;
    }
    gl_FragColor = vec4(.013,.002,.019,strength*sum/32.);
  }`;

const template: TemplateModule = {
  async setup(ctx) {
    const { stage, params, THREE } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const overshoot = num(params.overshoot, .149);
    const thickness = num(params.thickness, 1.5);
    const shadow = num(params.shadow, .24);
    const sheen = bool(params.sheen, true);
    const k = Math.min(stage.height / 360, stage.width / 200);
    const unit = k * LENGTH * num(params.scale, 1) / Math.SQRT2;
    const id = str(params.item, 'minecraft:diamond_sword');
    const handle = await ctx.resources.item(id);
    const mesh = handle.single();
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, popStart(win), { gain: num(params.volume, .4) });

    // 复合物品保留所有材质槽和原有光效。
    if (handle.kind !== 'item' || !(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.MeshBasicMaterial) || !mesh.material.map) {
      const item = trackedItem(ctx, handle, { spriteTilt: 45, unit, thickness, shadow, sheen });
      return {
        duration: win.duration, cutTime: null,
        update(t) {
          const p = poseAt(t, win, overshoot);
          item.update({ ...p, x: (p.x - 320) * k, y: (180 - p.y) * k, sheen: (p.sheen - .5) * 2 });
        },
        dispose() { item.dispose(); },
      };
    }

    const line = finish(mesh.material, id === 'minecraft:diamond_sword' && bool(params.finish, true));
    const root = new THREE.Group();
    const turn = new THREE.Group();
    const blade = new THREE.Group();
    ctx.scene.add(root);
    root.add(turn);
    turn.add(blade);
    blade.add(mesh);
    mesh.rotation.z = Math.PI / 4;
    blade.scale.set(1.25, 1, thickness);
    const shadeMaterial = shadow > 0 ? new THREE.ShaderMaterial({
      uniforms: { icon: { value: mesh.material.map }, strength: { value: shadow } },
      vertexShader: 'varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: SHADOW, transparent: true, depthWrite: false,
    }) : null;
    const shade = shadeMaterial ? new THREE.Mesh(new THREE.PlaneGeometry(1.55, 1.55), shadeMaterial) : null;
    if (shade) {
      shade.position.z = -.08;
      shade.rotation.z = Math.PI / 4;
      shade.renderOrder = -1;
      blade.add(shade);
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const p = poseAt(t, win, overshoot);
        root.visible = p.scale > 0;
        root.position.set((p.x - 320) * k, (180 - p.y) * k, 0);
        root.scale.setScalar(unit * p.scale);
        root.rotation.z = -p.tilt * Math.PI / 180;
        turn.rotation.y = -bladeYaw(p.width, thickness);
        line.value = sheen ? p.sheen : -1;
      },
      dispose() { shadeMaterial?.dispose(); shade?.geometry.dispose(); },
    };
  },
};

export default template;

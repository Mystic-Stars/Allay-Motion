import type { TemplateModule } from '@allay/template-sdk';
import { createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { recipeClock, recipePiece } from '../../_lib/src/recipe-grid';
import { ARRIVALS, BLOCK_SIZE, blockAt, cellCenter, GRID, HEADING, paperAt, paperLight, SEG } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, params, stage } = ctx;
    const gui = createGui(ctx, 1);
    const clock = recipeClock(ctx, SEG);
    const fit = Math.min(3 * num(params.scale, 1), stage.width / 246, stage.height / 258);
    // 纸纤维和缺口都固定在纸面坐标上，随整张工单缩放。
    const geometry = new THREE.PlaneGeometry(200, 206);
    const shadows = new Float32Array(ARRIVALS.length);
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { shadows: { value: shadows }, edge: { value: new THREE.Color(rgbOf(params.box, '#856C52')) } },
      vertexShader: `varying vec2 p; void main(){p=vec2(position.x,-position.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 p; uniform vec3 edge; uniform float shadows[9];
        float grain(vec2 v){vec3 a=fract(vec3(v.xyx)*vec3(.1031,.11369,.13787));a+=dot(a,a.yzx+19.19);return fract((a.x+a.y)*a.z);}
        void main(){
          vec2 q=floor(p/2.)*2.+1.;
          float n=grain(q), patchTone=grain(floor(q/9.));
          // 左侧纸纤维比右侧多伸出一格，内侧格线位置不受影响。
          vec2 margin=vec2(q.x<0.?98.:96.,102.)-abs(q);
          float tear=grain(floor(q/vec2(5.,6.)));
          float cut=2.*floor(3.*pow(tear,5.));
          cut+=2.*step(.94,grain(floor((q+vec2(3.,7.))/10.)));
          float d=min(margin.x,margin.y)-cut;
          if(d<0.)discard;
          // 纸白从右上向左下转黄。大斑、碎屑、焦边分三层，最深的斑集中在下沿。
          float fall=smoothstep(-104.,111.,q.y-.27*q.x);
          float rough=.52*patchTone+.31*grain(floor(q/4.))+.17*n;
          float foxing=smoothstep(.54,.91,rough);
          float worn=1.-smoothstep(0.,23.,d+6.*(rough-.5));
          float corner=1.-smoothstep(6.,36.,length(margin));
          float spot=1.-smoothstep(3.,22.,length(q-vec2(44.,86.))+14.*(rough-.5));
          vec3 c=mix(vec3(.929,.839,.672),vec3(.858,.685,.365),fall);
          c+=vec3(.068,.113,.15)*(rough-.5);
          c*=1.-vec3(.18,.28,.43)*(worn*(.19+.42*fall)*foxing+.52*spot+.47*corner);
          // 左缘吸湿发黄，下角焦斑沿纤维扩散。右上保留较浅的纸色。
          float left=(1.-smoothstep(4.,32.,q.x+96.+9.*(rough-.5)))*smoothstep(-85.,-14.,q.y);
          float foot=1.-smoothstep(6.,39.,length((q-vec2(-91.,89.))*vec2(1.1,.83))+14.*(rough-.5));
          float stain=left*(.78+.47*foxing)+.25*fall;
          c*=1.-vec3(.041,.115,.365)*stain;
          c*=1.-vec3(.29,.46,.6)*foot*(.83+.75*foxing);
          float burn=(1.-smoothstep(.4,4.8,d))*(.32+.62*tear);
          burn+=worn*fall*(.04+.62*step(.74,rough))+.25*corner;
          burn+=smoothstep(80.,101.,q.y)*(.08+.27*foxing)+.11*left*foxing;
          c=mix(c,edge,clamp(burn,0.,.93));
          const float pitch=${GRID.pitch};
          vec2 cell=p-vec2(${GRID.left},${GRID.top});
          if(all(greaterThanEqual(cell,vec2(0.)))&&all(lessThan(cell,vec2(3.*pitch)))){
            vec2 local=mod(cell,pitch);
            float inset=min(local.x,local.y);
            if(inset<2.7)c=mix(edge,vec3(.53,.255,.038),.56)*(.84+.28*rough);
            else if(max(local.x,local.y)>pitch-2.4)c=mix(c,vec3(1.,.93,.54),.64);
            else {
              c*=.83+.17*smoothstep(2.7,8.,inset);
              vec2 shadow=(local-vec2(.52,.63)*pitch)/vec2(16.,12.);
              vec2 slot=floor(cell/pitch);
              float scale=shadows[int(slot.x+3.*slot.y)];
              c*=1.-.32*scale*exp(-dot(shadow,shadow)/max(.01,scale*scale));
            }
          }
          gl_FragColor=vec4(c,1.);
          #include <colorspace_fragment>
        }`,
    });
    gui.put(new THREE.Mesh(geometry, material), 0, 0, -45);
    const heading = str(params.heading, '').trim();
    if (heading) {
      const text = ctx.text.create({ text: heading, font: fontOf(params.headingFont), color: '#A56943', size: HEADING.size, align: 'left' });
      text.object.scale.setScalar(Math.min(1, 150 / Math.max(text.width, 1)));
      gui.put(text.object, HEADING.x, HEADING.y, 1);
    }
    // 按物品模型的顶点布局复制，保留索引和各贴图的绘制分组，不改资源栈的缓冲区。
    function copyItemGeometry(source: InstanceType<typeof THREE.BufferGeometry>) {
      const attribute = (name: string, size: 2 | 3) => {
        const src = source.getAttribute(name);
        if (!src || !('getX' in src) || src.itemSize !== size) return;
        const dst = new THREE.BufferAttribute(new Float32Array(src.count * size), size);
        for (let i = 0; i < src.count; i++) {
          if (size === 2) dst.setXY(i, src.getX(i), src.getY(i));
          else dst.setXYZ(i, src.getX(i), src.getY(i), src.getZ(i));
        }
        return dst;
      };
      const colors = attribute('color', 3);
      if (!colors) return;
      const position = attribute('position', 3);
      if (!position || position.count !== colors.count) return;
      const copy = new THREE.BufferGeometry();
      copy.setAttribute('position', position);
      copy.setAttribute('color', colors);
      const uv = attribute('uv', 2), normal = attribute('normal', 3);
      if (uv) copy.setAttribute('uv', uv);
      if (normal) copy.setAttribute('normal', normal);
      const index = source.getIndex();
      if (index) copy.setIndex(Array.from({ length: index.count }, (_, i) => index.getX(i)));
      copy.groups = source.groups.map(group => ({ ...group }));
      copy.computeBoundingSphere();
      return { copy, colors };
    }
    const litGeometry: InstanceType<typeof THREE.BufferGeometry>[] = [];
    const cells = await Promise.all(ARRIVALS.map(async (_, i) => {
      const { x, y } = cellCenter(i);
      const key = i === 8 ? 'result' : `part${i + 1}`;
      const piece = await recipePiece(ctx, gui, key, x, y + .45, BLOCK_SIZE);
      // 保留资源栈模型和贴图。只在这份几何副本上调整方块的面明暗，替换物品不染色。
      if (str(params[key], '').endsWith('_block')) {
        piece.holder.traverse(node => {
          if (!(node instanceof THREE.Mesh) || !(node.geometry instanceof THREE.BufferGeometry)) return;
          const item = copyItemGeometry(node.geometry);
          if (!item) return;
          const { copy, colors } = item;
          for (let j = 0; j < colors.count; j++) {
            colors.setXYZ(j, paperLight(colors.getX(j)), paperLight(colors.getY(j)), paperLight(colors.getZ(j)));
          }
          node.geometry = copy;
          litGeometry.push(copy);
        });
      }
      return piece;
    }));
    cells.forEach((piece, i) => {
      if (!piece.present) return;
      if (i === 8) clock.cue(30);
      else clock.cue(ARRIVALS[i]! + 2, 'fillSound', 'fillVolume');
    });
    clock.cue(180, 'moveSound', 'moveVolume');
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        const p = paperAt(f, frame);
        gui.root.visible = visible && p.visible;
        gui.root.scale.setScalar(p.scale * fit);
        gui.root.position.set(p.x * fit, -p.y * fit, 0);
        gui.root.rotation.z = p.angle;
        cells.forEach((piece, i) => {
          const scale = blockAt(f, frame, ARRIVALS[i]!);
          shadows[i] = piece.present ? scale : 0;
          piece.pose(scale);
        });
      },
      dispose() {
        for (const copy of litGeometry) copy.dispose();
        material.dispose();
        geometry.dispose();
      },
    };
  },
};
export default template;

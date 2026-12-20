import { bool, num } from '../../_lib/src/gui-kit';
import { GLSL_NOISE } from '../../_lib/src/shader-kit';
import { portrait, rise } from '../../_lib/src/p20-player-card';
import { actorAt, aperture, discAt, PAGE, pageAt } from './motion';

const MASK_CENTER = 'vec2(321.5,184.5)';
const BACKDROP_HEADER = `
  varying vec2 screen;
  uniform vec2 size;
  uniform vec3 accent;
  uniform bool solid;
  uniform float frame;
  uniform float open;
  uniform vec3 disc;
  ${GLSL_NOISE}
  void main() {
    vec2 p=(screen-.5)*size+vec2(320.,180.);
`;

const CIRCLE_POST = `
  uniform vec2 extent;
  uniform float open;
  vec4 post(vec2 uv) {
    vec4 color=texture(sceneColor,uv);
    if (open<=0.) return vec4(0.);
    if (open>=1.) return color;
    vec2 p=(uv-.5)*vec2(extent.x,-extent.y)+vec2(320.,180.);
    float distanceToEdge=length(p-${MASK_CENTER})/length(extent*.5+vec2(1.5,4.5));
    float circle=1.-smoothstep(open-.003,open+.003,distanceToEdge);
    return color*circle;
  }
`;

const GOLD_FRAGMENT = `${BACKDROP_HEADER}
    float grain=fbm(p*.038+vec2(frame*.012,-frame*.009),73u)-.5;
    float d=length(p-disc.xy);
    float halo=1.-smoothstep(disc.z-2.,disc.z+2.,d);
    vec3 gold=accent*vec3(.874,.811,.131)+vec3(grain*.012,grain*.009,grain*.001);
    gold=mix(gold,vec3(.914,.703,.078),halo*.99);
    float fleck=step(.78,fbm(p*.075+vec2(17.,-11.)+frame*.004,211u));
    gold+=vec3(.025,.018,.002)*fleck;
    gl_FragColor=vec4(gold,solid?1.:0.);
  }`;

const BLUE_FRAGMENT = `${BACKDROP_HEADER}
    // 底色的亮心固定，人物后面的圆盘另走一条曲线。每 75 像素量一个线性颜色节点。
    float radial=length(p-vec2(303.,151.))/75.;
    float grain=fbm(p*.035+vec2(frame*.006,-frame*.004),107u)-.5;
    vec3 blue=mix(vec3(.965,.966,.977),vec3(.672,.815,.896),min(1.,radial));
    blue=mix(blue,vec3(.451,.672,.807),clamp(radial-1.,0.,1.));
    blue=mix(blue,vec3(.283,.503,.708),clamp(radial-2.,0.,1.));
    blue=mix(blue,vec3(.181,.352,.597),clamp(radial-3.,0.,1.));
    blue=mix(blue,vec3(.150,.296,.552),clamp((radial-4.)*2.55,0.,1.));
    blue+=vec3(grain*.016,grain*.021,grain*.024);
    float halo=1.-smoothstep(disc.z-2.,disc.z+2.,length(p-disc.xy));
    blue=mix(blue,vec3(1.),halo*.224);
    float fleck=step(.83,fbm(p*.075+vec2(29.,13.)+frame*.002,313u));
    blue+=vec3(.035,.045,.055)*fleck;
    gl_FragColor=vec4(blue,solid?1.:0.);
  }`;

function setLabelPosition(holder: { position: { set(x: number, y: number, z: number): void; z: number } }, x: number, y: number): void {
  holder.position.set(x - 320, -(y - 180), holder.position.z);
}

export default portrait(28, 410, 447, async s => {
  const { THREE, params } = s.ctx;
  const extent = { value: new THREE.Vector2(s.ctx.stage.width / s.fit, s.ctx.stage.height / s.fit) };
  const solid = bool(params.solid, true);
  const disc = { value: new THREE.Vector3(320, 180, 0) };
  const bgUniforms = {
    size: extent,
    frame: s.frame,
    open: s.open,
    accent: { value: new THREE.Color(s.accent) },
    solid: { value: solid },
    disc,
  };
  const goldBg = s.backdrop(GOLD_FRAGMENT, bgUniforms);
  goldBg.renderOrder = -200;
  const blueBg = s.backdrop(BLUE_FRAGMENT, bgUniforms);
  blueBg.renderOrder = -199;
  const circlePost = s.ctx.post(CIRCLE_POST, {
    extent,
    open: s.open,
  });

  const { player, holder } = await s.actor(320, 406, 353);
  const intro = s.label('intro', 598, 316, 6.7, 69, '#FFFFFF', 'center');
  const signature = s.label('signature', 617, 21, 1.4, 63, '#FFFBE5', 'right');
  const goldSerial = s.label('', 18, 22, 1.3, 30, '#FFFBE5', 'left', '001');
  const goldSide = s.label('sideNote', 610, 277, 1, 132, '#FFFBE5', 'left');
  goldSide.holder.rotation.z = Math.PI / 2;
  const goldIndex = s.label('', 21, 223, 1, 16, '#FFFBE5', 'left', '02');
  goldIndex.holder.rotation.z = Math.PI / 2;
  const goldDots = s.label('', 40, 330, 1.4, 37, '#FFFBE5', 'center', '● ●');
  const goldTopLabels = [intro, goldSerial, goldSide, goldIndex, goldDots];
  const ticks = s.ink(22);
  for (let j = 0; j < 22; j++) ticks.rect(19, 67 + j * 6, 3, 3, '#FFFFFF');
  ticks.layer.commit();

  // 滑动的底板、滚动条、等级牌和职业栏各有独立的进场轨迹。
  const right = new THREE.Group(), rows = new THREE.Group();
  s.root.add(right, rows);
  const page = s.ink(25, 0, 0, -210);
  right.add(page.holder);
  page.rect(417, 46, 183, 53, '#ECF9FF', .22);
  page.rect(417, 108, 183, 155, '#ECF9FF', .22);
  page.rect(417, 270, 183, 70, '#ECF9FF', .22);
  const rail = s.ink(2);
  rail.rect(615, 95, 1, 212, '#FFFFFF', .8);
  rail.rect(608, 95, 8, 101, '#FFFFFF');
  rail.layer.commit();
  const list = s.ink(6);
  rows.add(list.holder);
  list.rect(8, 154, 1, 164, '#FFFFFF', .75);
  list.rect(8, 161, 8, 121, '#FFFFFF');
  for (let i = 0; i < 3; i++) list.rect(20, 153 + i * 55, 117, 49, '#ECF9FF', i === 2 ? .14 : .23);
  list.rect(131, 153, 6, 49, s.accent);
  list.layer.commit();
  for (let i = 0; i < 4; i++) {
    page.rect(428, 138 + i * 37, 163, 8, '#FFFFFF');
    if (i < 3) page.rect(428 + i * 43, 294, 37, 37, s.accent, .91);
    else page.box(557, 294, 37, 37, '#FFFFFF');
  }
  page.layer.commit();

  const title = s.label('title', 14, 84, 6.1, 171, undefined, 'left');
  const levelPlate = s.ink(1, 381, 64, -212);
  levelPlate.rect(-53, -52.5, 106, 105, s.accent, .91);
  levelPlate.layer.commit();
  const tierPlate = s.ink(2);
  tierPlate.rect(10, 45, 58, 8, s.accent);
  tierPlate.rect(12, 43, 54, 12, s.accent);
  tierPlate.layer.commit();
  const tier = s.label('tier', 39, 49, 1.17, 50, '#FFFFFF', 'center');
  const stars = s.label('', 77, 48, 1.35, 64, '#FFFFFF', 'left', '★★★★★');
  const classes = s.label('classes', 19, 140, 1.5, 134, undefined, 'left');
  const subtitle = s.label('subtitle', 428, 63, 2.95, 100, undefined, 'left');
  const grade = s.label('grade', 428, 90, 1.15, 103, '#FFFFFF', 'left');
  const levelCaption = s.label('levelCaption', 381, 90, 1.25, 95, '#FFFFFF', 'center');
  const skills = s.label('skills', 428, 282, 1.5, 100, undefined, 'left');
  const back = s.label('backLabel', 10, 13, 1.25, 79, '#FFFFFF', 'left');
  const nav = s.label('', 493, 14, 1.07, 89, '#FFFFFF', 'left', '....  ....  ....');
  const dots = s.label('', 27, 330, 1.15, 163, '#FFFFFF', 'left', '○ ●    ....    ....    ....');
  const statLabels = [];
  const roleLabels = [];
  for (let i = 0; i < 4; i++) {
    const y = 138 + i * 37;
    statLabels.push(s.label(`stat${i + 1}`, 428, y - 14, 1.46, 158, undefined, 'left'));
    if (i < 3) {
      roleLabels.push(s.label(`role${i + 1}`, 64, 171 + i * 55, 1.13, 64, undefined, 'left'));
      roleLabels.push(s.label(`roleNote${i + 1}`, 64, 184 + i * 55, 1.05, 64, undefined, 'left'));
    }
  }
  const classIcons = [
    s.label('', 38, 178, 3.3, 26, '#FFFFFF', 'center', '⊕'),
    s.label('', 38, 233, 3, 24, '#FFFFFF', 'center', '◆'),
    s.label('', 42, 288, 2.2, 24, '#FFFFFF', 'center', '↑'),
  ];
  const statIcons = ['»', '♥', '◉', '+'].map((text, i) =>
    s.label('', 446 + i * 43, 312, 2.9, 30, '#FFFFFF', 'center', text));
  const rightLabels = [subtitle, grade, skills, ...statLabels, ...statIcons];
  const leftLabels = [...roleLabels, ...classIcons];
  for (const l of rightLabels) right.add(l.holder);
  for (const l of leftLabels) rows.add(l.holder);
  const pageLabels = [title, tier, stars, classes, back, nav, dots, levelCaption, ...rightLabels, ...leftLabels];

  const digits = Array.from({ length: 10 }, (_, i) => [
    s.label('', 367, 49, 6.15, 27, '#FFFFFF', 'center', String(i)),
    s.label('', 394, 49, 6.15, 27, '#FFFFFF', 'center', String(i)),
  ] as const);
  const values = [1, 2, 3, 4].map(i => num(params[`value${i}`], 50) / 100);
  const level = num(params.level, 34);
  s.cue(175);
  s.cue(264);

  return f => {
    const isPage = Math.round(f) >= PAGE;
    const isVisible = f > .5 && f < 446.5;
    const apertureValue = aperture(f);
    const disk = discAt(f);
    disc.value.set(disk.x, disk.y, disk.radius);
    s.open.value = apertureValue;
    s.root.visible = isVisible;
    goldBg.visible = !isPage;
    blueBg.visible = isPage;
    circlePost.enabled = isVisible && apertureValue < 1;
    const actor = actorAt(f);
    setLabelPosition(holder, actor.x, actor.feet);
    holder.scale.x = actor.width;
    player?.object.scale.setScalar(actor.scale);
    player?.setPose(actor.pose);

    ticks.holder.visible = !isPage && isVisible;
    signature.holder.position.y = isPage ? 166 : 159;
    for (const label of goldTopLabels) label.holder.visible = !isPage && isVisible;
    const layout = pageAt(f);
    right.visible = rows.visible = rail.holder.visible = tierPlate.holder.visible = isPage;
    right.position.y = -layout.drop;
    rows.position.y = -layout.classes;
    rail.holder.position.y = 180 - layout.rail;
    rail.layer.setOpacity(rise(f, 182, 191));
    levelPlate.holder.visible = isPage && layout.level > 0;
    levelPlate.holder.scale.setScalar(layout.level);
    tierPlate.layer.setOpacity(rise(f, 174, 181));
    const reveal = rise(f, 182, 190);
    page.layer.setOpacity(reveal);
    for (const label of pageLabels) label.holder.visible = isPage && isVisible;
    title.holder.scale.set(.815 * layout.title, 1, 1);
    title.line.setOpacity(rise(f, 177, 182));
    stars.line.setOpacity(rise(f, 193, 215));
    classes.line.setOpacity(rise(f, 189, 208));
    levelCaption.line.setOpacity(rise(f, 220, 233));
    for (const l of rightLabels) l.line.setOpacity(reveal);
    const n = Math.round(level * rise(f, 193, 264));
    digits.forEach(([tens, units], i) => {
      tens.holder.visible = isPage && isVisible && n >= 10 && i === Math.floor(n / 10);
      units.holder.visible = isPage && isVisible && f >= 193 && i === n % 10;
      units.holder.position.x = n >= 10 ? 74 : 61;
    });
    const starts = [190, 202, 214, 228] as const;
    const ends = [224, 240, 258, 292] as const;
    values.forEach((value, i) => {
      const amount = rise(f, starts[i]!, ends[i]!) * value;
      page.layer.rect(16 + i, 428, 138 + i * 37, 163 * amount, 8);
      page.layer.color(16 + i, s.accent);
    });
    page.layer.commit();
  };
}, aperture);

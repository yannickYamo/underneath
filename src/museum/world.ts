/* The museum: a long iron-and-glass hall drawn as a cutaway model, seen from an isometric camera.
   A visitor walks it; five lecterns each hold a book. Stopping at one lifts the book off the lectern,
   turns it to face the viewer and opens it; the page then lays the experience on its two pages. */
import * as THREE from 'three';
import { balloon, banner, cat, heart, painting, person, pigeon, rng, scroll, tree, type Ink, type Person } from './paper';
import { city } from './city';

export type Palette = Record<'ground' | 'paper' | 'bone' | 'c200' | 'c300' | 'c500' | 'g500' | 'g600' | 'g700' | 'g800' | 'ink' | 'cobalt' | 'cobaltLight' | 'zinc' | 'cream' | 'kraft' | 'bark' | 'terra' | 'ochre' | 'sage' | 'teal' | 'rose' | 'night' | 'skin1' | 'skin2' | 'skin3' | 'skin4' | 'hair1' | 'hair2' | 'hair3' | 'hair4', string>;
export type Events = { near(i: number | null): void; open(i: number): void; shown(): void; closed(): void; moved(): void; hint(s: string | null): void };
export type Rect = { cx: number; cy: number; w: number; h: number };

const HALF_X = 29.25, HALF_Z = 8, WALL_H = 8, VAULT = 5.5, BAY = 4.5;
const EX_X = [18, 9, 0, -9, -18];           // the five exhibits, entrance first
const EX_Z = -4.7, LECT_Z = -2.3, SPOT_Z = -0.7, RING = 1.25;
const PW = 1.2, PH = 1.6, PM = 0.06, BT = 0.04, PT = 0.14; // the book: page, margin, board, page block
const FOV = 30, TF = Math.tan((FOV * Math.PI) / 360), EL = (31 * Math.PI) / 180, BD = 17; // the lens, how steeply it looks down, how far in front of it the open book lies
const AZ = (31 * Math.PI) / 180, SA = Math.sin(AZ), CA = Math.cos(AZ); // the camera stands a little to the right of the hall's cross axis
const ease = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t));
/* paper: every still surface carries the same faint fibre and mottle, laid in the world so it does not slide */
const FADE = { value: new THREE.Color() };   // the page's own colour: what lies far from the hall is printed fainter, down to nothing
const NOISE = { value: null as THREE.Texture | null }; // red and blue: soft noise, one cell a texel; green: sharp specks
const noiseSheet = () => {
  const n = 64, d = new Uint8Array(n * n * 4), r = rng(7);
  for (let i = 0; i < n * n; i++) { d[i * 4] = r() * 255; d[i * 4 + 1] = r() * 255; d[i * 4 + 2] = r() * 255; d[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
};
const KRAFT = { value: new THREE.Color() };  // the board under the paint
const GRAIN = `varying vec3 vWp; varying vec3 vGp;
uniform vec3 uFade; uniform vec3 uKraft;
uniform sampler2D uNoise;
float pn(vec2 p){ return texture2D(uNoise, p * 0.015625).r; }
vec2 sheet(vec3 w){ return vec2(w.x + w.z * 0.37, w.y * 0.93 + w.z * 0.81); }
float flute(vec3 w){ return (w.x * 0.42 + w.y + w.z * 0.58) * 44.0; }
float grain(vec3 w){ vec2 p = sheet(w); return 0.86 + 0.08 * pn(p * 0.9) + 0.07 * pn(p * vec2(2.6, 9.0)) + 0.05 * pn(p * 15.0) + 0.04 * sin(flute(w)) - 0.13 * step(0.86, texture2D(uNoise, p * 0.9).g); }
float worn(vec3 w){ vec2 p = sheet(w); return smoothstep(0.3, 0.52, pn(p * vec2(1.1, 8.0) + 3.0) * pn(p * 3.7 + 11.0)); }
vec3 board(vec3 col, vec3 w){ return mix(col, col * 0.62 + uKraft * 0.38, 0.6 * worn(w)) * grain(w); }
vec3 crease(vec3 w){ vec2 p = sheet(w); vec4 a = texture2D(uNoise, p * 0.0078), b = texture2D(uNoise, p * vec2(0.047, 0.17)); return 0.2 * vec3(a.r - 0.5, a.b - 0.5, 0.0) + 0.1 * vec3(b.r - 0.5, b.b - 0.5, 0.0) + 0.09 * cos(flute(w)) * vec3(0.42, 1.0, 0.58); }
float fadeAt(vec3 w){ float l = length(max(abs(w.xz - vec2(-0.4, -3.4)) - vec2(30.3, 12.0), 0.0)); return 0.3 * smoothstep(0.0, 1.2, l) + 0.7 * smoothstep(6.0, 60.0, l); }`;
/* cardboard: corrugation, fibre, paint dragged thin over the board, soft creases, and the fade into the page.
   Still things carry it laid in the world; what moves ('local') carries it on itself; a drawn card (false) keeps its drawing and takes the fibre only */
const paper = <T extends THREE.Material>(mat: T, tooth: boolean | 'local' = true): T => {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uFade = FADE; sh.uniforms.uKraft = KRAFT; sh.uniforms.uNoise = NOISE;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; varying vec3 vGp;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz; vGp = ${tooth === true ? 'vWp' : tooth ? 'transformed * 1.7 + 3.1' : 'vec3(uv.x * 2.3, uv.y * 3.1, 0.0)'};`);
    let f = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + GRAIN).replace('#include <tonemapping_fragment>', 'float fd = fadeAt(vWp); gl_FragColor.rgb = mix(gl_FragColor.rgb, uFade, fd); gl_FragColor.a = 1.0 - fd;\n#include <tonemapping_fragment>');
    if (tooth) f = f.replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = board(diffuseColor.rgb, vGp);').replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + crease(vGp));');
    else f = f.replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= 0.93 + 0.1 * pn(sheet(vGp) * vec2(3.0, 12.0)) + 0.03 * sin(flute(vGp));');
    sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => 'paper' + tooth;
  return mat;
};
/* the lens: sharp across a band at the visitor's height on the screen, softer above and below, as a model is photographed */
const LENS = `uniform sampler2D t; uniform sampler2D d; uniform vec2 px; uniform vec4 f; uniform vec3 nf; uniform vec3 ink; varying vec2 vUv;
uniform sampler2D ns;
float lin(vec2 uv){ float z = texture2D(d, uv).x * 2.0 - 1.0; return 2.0 * nf.x * nf.y / (nf.y + nf.x - z * (nf.y - nf.x)); }
void main(){
  float z = lin(vUv);
  // depth of field: sharp round the visitor, softer nearer and farther, read from the picture's own smaller copies
  float coc = clamp((abs(z - f.x) - f.y) / f.z, 0.0, 1.0), lod = coc * f.w;
  vec4 c = textureLod(t, vUv, lod > 0.5 ? lod : 0.0);
  if (lod > 0.5) { vec2 r = px * exp2(lod) * 0.8; c = (c + textureLod(t, vUv + r * vec2(0.92, 0.38), lod) + textureLod(t, vUv + r * vec2(-0.38, 0.92), lod) + textureLod(t, vUv + r * vec2(-0.92, -0.38), lod) + textureLod(t, vUv + r * vec2(0.38, -0.92), lod)) / 5.0; }
  // the pen: a line wherever one card ends against another or folds, its weight wandering as a hand's does
  vec2 at = vUv / px;
  vec4 w4 = texture2D(ns, at * 0.00045);
  float wd = nf.z * (0.75 + 0.9 * w4.r + 2.2 * coc);
  vec2 o = px * wd, j = px * 1.6 * nf.z * (texture2D(ns, at * 0.0011).rb - 0.5);
  float e = max(abs(lin(vUv + j + vec2(o.x, 0.0)) + lin(vUv + j - vec2(o.x, 0.0)) - 2.0 * z), abs(lin(vUv + j + vec2(0.0, o.y)) + lin(vUv + j - vec2(0.0, o.y)) - 2.0 * z)) / z;
  float line = smoothstep(0.0022, 0.007, e) * (1.0 - 0.75 * coc) * c.a * (0.8 + 0.2 * w4.b);
  vec3 col = mix(c.rgb, ink, 0.86 * line);
  // the lens darkens toward its corners
  vec2 v = (vUv - 0.5) * vec2(1.05, 1.2);
  col *= 1.0 - 0.36 * smoothstep(0.34, 0.95, dot(v, v) * 1.9);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;
const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));

export class World {
  private r: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(FOV, 1, 2, 420);
  private dist = 40;                          // how far the camera stands from what it looks at
  private span = 22;                          // how much of the hall's height it takes in there
  private push = 0;                           // it leans in when the visitor stops at a book
  private settle = 2.4; private look = 0;     // seconds left in which what stands still is gathered into few sheets
  private bake = 3;                           // shadow redraws owed
  private sheets = new Map<string, { mesh: THREE.Mesh; parts: THREE.BufferGeometry[]; dirty: boolean }>();
  private aa: -1 | 0 | 1 = 0;                // edge smoothing: not tried, on, or tried and too dear
  private cap = Infinity; private capAge = 0; // a pixel count this machine could not hold, and how long ago
  private pace = 34;                          // the shortest gap between frames seen: the display's own beat
  private ringI: number | null = -1;
  private wasBusy = false;
  private whirl = 0;                          // the clock's hands, set spinning
  private sayT = 0;
  private tilts: { g: THREE.Group; a: number; v: number }[] = [];
  private sec = -1;
  private aimT = 0;
  private grid: Uint8Array | null = null;
  private v3 = new THREE.Vector3();
  private hold = 0;                           // frames to wait before trying a finer picture again
  private camT = new THREE.Vector3();
  private m: Record<string, THREE.Material> = {};
  private visitor = new THREE.Group();
  private body!: THREE.Mesh;
  private poses!: Record<'side' | 'back' | 'front', THREE.Texture[]>;
  private pos = new THREE.Vector3(24, 0, 1.5);
  private vel = new THREE.Vector3();
  private heading = -Math.PI / 2;
  private walk = 0;
  private target: THREE.Vector3 | null = null;
  private path: THREE.Vector3[] = [];        // the corners still to turn on the way to where the visitor was sent
  private goal: number | null = null;        // an exhibit the visitor was sent to
  private keys = new Set<string>();
  private solids: [number, number, number][] = [];
  private rings: THREE.Group[] = [];
  private ribbons: THREE.Mesh[] = [];
  private laid = '';                          // where the open book was last drawn
  private books: { g: THREE.Group; hinge: THREE.Group; p0: THREE.Vector3; q0: THREE.Quaternion; parts: THREE.Mesh[] }[] = [];
  private hits: THREE.Object3D[] = [];
  private anim: ((t: number) => void)[] = [];
  private marker!: THREE.Mesh;
  private hands: THREE.Object3D[] = [];
  private nearI: number | null = null;
  private armed = true;
  private still = 0;
  private openI: number | null = null;
  private o = 0;                              // 0 closed on the lectern … 1 open, facing the viewer
  private dir: 1 | -1 = 1;
  private raf = 0;
  private gone = false;
  private fine = window.matchMedia('(pointer: fine)').matches;
  private last = 0;
  private dirty = true;
  private budget = 4.2e6;                     // pixels drawn per frame; raised quickly to the screen's own (up to 4K) while this machine keeps up, lowered if it cannot
  private slow = 0;
  private count = 0;
  private hasMoved = false;
  private down = false;
  private off: (() => void)[] = [];
  private iron = '';
  private mats = new WeakMap<HTMLCanvasElement, THREE.Material>();
  private pops: { o: THREE.Object3D; x: number; fold: boolean; reach: number; p: number; v: number; wait: number; on: boolean; done: boolean; cast?: boolean }[] = [];
  private rt: THREE.WebGLRenderTarget | null = null;
  private lens!: THREE.ShaderMaterial;
  private lensScene = new THREE.Scene();
  private lensCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private toys: THREE.Object3D[] = [];
  private after: (() => void) | null = null;       // what to do on arriving where the visitor was sent
  private spin = [0, 0, 0, 0, 0];
  private puss!: { g: THREE.Group; mesh: THREE.Mesh; mat: THREE.MeshLambertMaterial; tex: Record<'sit' | 'happy' | 'walk1' | 'walk2', THREE.Texture>; purr: number; follow: number; near: boolean; hearts: { m: THREE.Mesh; t: number; dx: number }[] };
  private birds: { g: THREE.Group; mesh: THREE.Mesh; mat: THREE.MeshLambertMaterial; tex: THREE.Texture[]; from: THREE.Vector3; to: THREE.Vector3; u: number }[] = [];
  private loon!: { g: THREE.Group; line: THREE.Line; home: THREE.Vector3; t: number };
  private rnd = rng(5);
  private ray = new THREE.Raycaster();
  private floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private k!: Ink;
  private canvas: HTMLCanvasElement; private c: Palette; private ev: Events; private rect: () => Rect | null; private reduce: boolean; private labels: string[];

  constructor(canvas: HTMLCanvasElement, c: Palette, ev: Events, rect: () => Rect | null, reduce: boolean, labels: string[]) {
    this.canvas = canvas; this.c = c; this.ev = ev; this.rect = rect; this.reduce = reduce; this.labels = labels;
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.r.shadowMap.enabled = true;
    this.r.shadowMap.autoUpdate = false;
    this.r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene.background = new THREE.Color(c.ground);
    FADE.value.set(c.ground); KRAFT.value.set(c.kraft); NOISE.value ??= noiseSheet();
    this.materials();
    this.lights();
    this.hall();
    this.vault();
    this.endWall();
    this.furniture();
    this.art();
    this.people();
    EX_X.forEach((x, i) => this.exhibit(i, x));
    this.makeToys();
    const outside = () => { if (this.gone) return; city({ scene: this.scene, m: this.m, k: this.k, c: this.c, reduce, iron: this.iron, anim: this.anim, box: (...a) => this.box(...a), card: (...a) => this.card(...a), pop: (...a) => this.pop(...a) }); this.settle = 2.4; this.bake = 3; this.count = 0; this.slow = 0; };
    setTimeout(outside, 60);
    this.makeLens();
    this.makeVisitor();
    this.camT.set(this.pos.x, 0, 0);
    for (const o of [this.visitor, this.marker, this.puss.g, this.loon.g, this.loon.line, ...this.books.map((b) => b.g), ...this.birds.map((b) => b.g), ...this.ribbons, ...this.hands, ...this.rings, ...this.puss.hearts.map((h) => h.m)]) o.userData.live = true;
    for (const o of [this.visitor, this.puss.g, this.loon.g, ...this.birds.map((b) => b.g)]) o.traverse((q) => { q.castShadow = false; }); // what moves casts no baked shadow
    this.blob(this.visitor, 0.62); this.blob(this.puss.g, 0.4);
    this.ray.layers.enableAll();
    this.listen();
    this.resize();
    const begin = () => { if (this.gone) return; this.last = performance.now(); this.raf = requestAnimationFrame(this.frame); };
    this.r.setRenderTarget(this.rt); const built = this.r.compileAsync(this.scene, this.cam); this.r.setRenderTarget(null);
    built.then(begin, begin);
  }

  /* ---------- building ---------- */

  private materials() {
    const c = this.c, plain = (color: string, o: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, ...o });
    const loose = (color: string, o: THREE.MeshLambertMaterialParameters = {}) => { const q = paper(plain(color, o), 'local'); q.userData.local = true; return q; };
    const std = (color: string, o: THREE.MeshLambertMaterialParameters = {}) => paper(plain(color, o));
    this.k = { zinc: c.zinc, cream: c.cream, kraft: c.kraft, bark: c.bark, terra: c.terra, ochre: c.ochre, sage: c.sage, teal: c.teal, rose: c.rose, night: c.night, ink: c.g800 };
    const iron = this.iron = '#' + new THREE.Color(c.sage).lerp(new THREE.Color(c.g800), 0.42).getHexString(); // the green that old iron halls are painted
    this.m = {
      stone: std(c.bone), paper: std(c.paper), wall: std(c.cream), concrete: std(c.c200), deep: std(c.teal), base: std(c.kraft),
      iron: std(iron), dark: std(c.g700), ink: std(c.g800), cobalt: std(c.cobalt),
      road: std(c.c300), zinc: std(c.zinc),
      cream: std(c.cream), kraft: std(c.kraft), bark: std(c.bark), terra: std(c.terra), ochre: std(c.ochre), sage: std(c.sage), teal: std(c.teal), rose: std(c.rose), night: std(c.night),
      // what moves carries its board on itself: grain laid in the world would slide across it
      mInk: loose(c.g800), mDark: loose(c.g700), mCobalt: loose(c.cobalt), mPaper: loose(c.paper), mTerra: loose(c.terra, { flatShading: true }), mOchre: loose(c.ochre, { flatShading: true }), mTeal: loose(c.teal, { flatShading: true }), mRose: loose(c.rose, { flatShading: true }), mCream: loose(c.cream, { flatShading: true, side: THREE.DoubleSide }), mIron: loose(iron),
      glass: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.06, side: THREE.DoubleSide, depthWrite: false }), // unlit: a third of the frame otherwise
      shade: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
      blob: new THREE.MeshBasicMaterial({ color: c.bark, transparent: true, opacity: 0.2, depthWrite: false }),
      line: new THREE.LineBasicMaterial({ color: c.ink, transparent: true, opacity: 0.38 }),
      bar: new THREE.LineBasicMaterial({ color: c.g500, transparent: true, opacity: 0.55 }),
    };
  }

  private lights() {
    this.scene.add(new THREE.HemisphereLight('#fff3e0', this.c.kraft, 1.25));
    const sun = new THREE.DirectionalLight('#ffe2b8', 2.15);
    sun.shadow.intensity = 0.82;   // light comes back off pale card: no shadow goes black
    sun.position.set(14, 34, 20);
    sun.target.position.set(-2, 0, -3);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const s = sun.shadow.camera;
    s.left = -36; s.right = 36; s.top = 22; s.bottom = -22; s.near = 1; s.far = 90;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3;
    this.scene.add(sun, sun.target);
  }

  /** a block cut and glued by hand: no corner quite square, no face quite flat to the next */
  private box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) {
    const geo = new THREE.BoxGeometry(w, h, d), p = geo.attributes.position as THREE.BufferAttribute, r = rng(Math.round(x * 131 + y * 71 + z * 37 + w * 17 + h * 7) + 99991);
    const big = Math.max(w, h, d) > 7, lim = big ? 0.035 : 0.075, off: number[][] = [];
    for (let i = 0; i < 8; i++) off.push([(r() - 0.5) * 2 * Math.min(lim, w * 0.05), (r() - 0.5) * 2 * Math.min(lim * 0.6, h * 0.04), (r() - 0.5) * 2 * Math.min(lim, d * 0.05)]);
    for (let i = 0; i < p.count; i++) { const o = off[(p.getX(i) > 0 ? 1 : 0) + (p.getY(i) > 0 ? 2 : 0) + (p.getZ(i) > 0 ? 4 : 0)]; p.setXYZ(i, p.getX(i) + o[0], p.getY(i) + (p.getY(i) > 0 ? o[1] : 0), p.getZ(i) + o[2]); }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true;
    this.scene.add(mesh);
    return mesh;
  }

  private tex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    draw(cv.getContext('2d')!);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  }

  private hall() {
    const c = this.c;
    // floor: stone slabs laid on the diagonal, a darker runner down the middle
    const tile = this.tex(256, 256, (g) => {
      g.fillStyle = c.cream; g.fillRect(0, 0, 256, 256);
      g.fillStyle = c.rose; g.globalAlpha = 0.42; g.fillRect(0, 0, 128, 128); g.fillRect(128, 128, 128, 128); g.globalAlpha = 1;
      g.strokeStyle = c.kraft; g.lineWidth = 2; g.strokeRect(0, 0, 128, 128); g.strokeRect(128, 128, 128, 128); g.strokeRect(128, 0, 128, 128); g.strokeRect(0, 128, 128, 128);
    });
    tile.wrapS = tile.wrapT = THREE.RepeatWrapping; tile.repeat.set(HALF_X / 1.5, (HALF_Z + 3) / 1.5);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(HALF_X * 2, HALF_Z * 2 + 6), paper(new THREE.MeshLambertMaterial({ map: tile })));
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, -3); floor.receiveShadow = true;
    this.scene.add(floor);
    const rug = this.tex(128, 256, (g) => { // a long carpet: terracotta, two pale lines and a row of diamonds along each edge
      g.fillStyle = c.terra; g.fillRect(0, 0, 128, 256);
      g.fillStyle = c.cream; g.fillRect(0, 22, 128, 5); g.fillRect(0, 229, 128, 5);
      g.fillStyle = c.ochre; for (const y of [48, 208]) { g.beginPath(); g.moveTo(64, y - 12); g.lineTo(84, y); g.lineTo(64, y + 12); g.lineTo(44, y); g.fill(); }
    });
    rug.wrapS = THREE.RepeatWrapping; rug.repeat.set(40, 1);
    const runner = new THREE.Mesh(new THREE.PlaneGeometry(HALF_X * 2 - 6, 2.6), paper(new THREE.MeshLambertMaterial({ map: rug })));
    runner.rotation.x = -Math.PI / 2; runner.position.set(0, 0.012, 2.6); runner.receiveShadow = true;
    this.scene.add(runner);
    // the base the model stands on, cut clean on the two near sides
    this.box(HALF_X * 2 + 1.2, 1.1, HALF_Z * 2 + 7.2, this.m.base, -0.6, -0.56, -3.6);

    // the arcade: one long wall, an arch and a round window in every bay
    const n = Math.round((HALF_X * 2) / BAY), s = new THREE.Shape();
    s.moveTo(-HALF_X, 0); s.lineTo(HALF_X, 0); s.lineTo(HALF_X, WALL_H); s.lineTo(-HALF_X, WALL_H); s.closePath();
    for (let k = 0; k < n; k++) {
      const x = -HALF_X + BAY * (k + 0.5), w = 1.55, spring = 3.9, a = new THREE.Path();
      a.moveTo(x - w, 0); a.lineTo(x - w, spring); a.absarc(x, spring, w, Math.PI, 0, true); a.lineTo(x + w, 0); a.closePath();
      s.holes.push(a);
      const o = new THREE.Path(); o.absarc(x, 6.85, 0.5, 0, Math.PI * 2, false); s.holes.push(o);
    }
    const wall = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.9, bevelEnabled: false, curveSegments: 20 }), this.m.wall);
    wall.position.set(0, 0, -HALF_Z - 0.9); wall.castShadow = wall.receiveShadow = true;
    wall.add(new THREE.LineSegments(new THREE.EdgesGeometry(wall.geometry, 30), this.m.line));
    this.scene.add(wall);
    // the aisle behind the arches
    this.box(HALF_X * 2, WALL_H, 0.3, this.m.deep, 0, WALL_H / 2, -HALF_Z - 3.1);
    // piers and the cornice
    for (let k = 0; k <= n; k++) {
      const x = -HALF_X + BAY * k;
      this.box(0.62, WALL_H - 0.5, 0.26, this.m.stone, x, (WALL_H - 0.5) / 2, -HALF_Z + 0.13);
      this.box(0.86, 0.22, 0.4, this.m.stone, x, 0.11, -HALF_Z + 0.2);
      this.box(0.86, 0.26, 0.4, this.m.ochre, x, 5.9, -HALF_Z + 0.2);
    }
    this.box(HALF_X * 2, 0.34, 0.5, this.m.stone, 0, WALL_H - 0.17, -HALF_Z + 0.2);
    this.box(HALF_X * 2, 0.16, 0.34, this.m.terra, 0, 5.45, -HALF_Z + 0.14);
    // low kerbs where the near walls are cut away
    this.box(HALF_X * 2, 0.32, 0.4, this.m.cream, 0, 0.16, HALF_Z + 0.2);
    this.box(0.4, 0.32, HALF_Z * 2 + 0.8, this.m.cream, HALF_X + 0.2, 0.16, 0);
  }

  private arc(t: number): [number, number] { return [WALL_H + VAULT * Math.sin(t), HALF_Z * Math.cos(t)]; } // [y, z] on the vault, t from 0 (front) to π (back)

  private vault() {
    const n = Math.round((HALF_X * 2) / BAY);
    const rib = (x: number, t0: number, t1: number, mat: THREE.Material, r: number) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 28; i++) { const [y, z] = this.arc(t0 + ((t1 - t0) * i) / 28); pts.push(new THREE.Vector3(x, y, z)); }
      const mesh = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 28, r, 6), mat);
      mesh.castShadow = true; this.scene.add(mesh);
    };
    for (let k = 0; k <= n; k++) {
      const x = -HALF_X + BAY * k;
      rib(x, Math.PI / 2, Math.PI, this.m.iron, 0.085);      // the back half is drawn
      rib(x, 0, Math.PI / 2, this.m.iron, 0.06);            // the near half, on slender iron columns
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.095, WALL_H, 10), this.m.iron);
      col.position.set(x, WALL_H / 2, HALF_Z); col.castShadow = true; this.scene.add(col);
      this.box(0.34, 0.5, 0.34, this.m.dark, x, 0.25, HALF_Z);
    }
    for (let j = 0; j <= 8; j++) {
      const t = (Math.PI * j) / 8, [y, z] = this.arc(t), shown = j >= 4;
      if (j === 8) continue;
      const p = new THREE.Mesh(new THREE.BoxGeometry(HALF_X * 2, j === 4 ? 0.2 : 0.11, j === 4 ? 0.2 : 0.11), shown ? this.m.iron : this.m.shade);
      p.position.set(0, y, z); p.castShadow = true; this.scene.add(p);
    }
    // glazing bars and the glass itself, back half only
    const seg: number[] = [];
    for (let x = -HALF_X; x <= HALF_X + 1e-6; x += BAY / 3) for (let i = 0; i < 14; i++) {
      const a = this.arc(Math.PI / 2 + (Math.PI / 2) * (i / 14)), b = this.arc(Math.PI / 2 + (Math.PI / 2) * ((i + 1) / 14));
      seg.push(x, a[0], a[1], x, b[0], b[1]);
    }
    for (let j = 9; j < 16; j++) { const [y, z] = this.arc((Math.PI * j) / 16); seg.push(-HALF_X, y, z, HALF_X, y, z); }
    { // every bar of the glazing throws its line on the floor, over the whole vault: the shadow of a glass roof
      const pos: number[] = [], W = 0.06;
      const quad = (a: number[], b: number[], c: number[], d: number[]) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
      for (let x = -HALF_X; x <= HALF_X + 1e-6; x += BAY / 3) for (let i = 0; i < 28; i++) {
        const a = this.arc(Math.PI * (i / 28)), b = this.arc(Math.PI * ((i + 1) / 28));
        quad([x - W, a[0], a[1]], [x + W, a[0], a[1]], [x + W, b[0], b[1]], [x - W, b[0], b[1]]);
      }
      for (let j = 1; j < 16; j++) { const [y, z] = this.arc((Math.PI * j) / 16); quad([-HALF_X, y, z - W], [HALF_X, y, z - W], [HALF_X, y, z + W], [-HALF_X, y, z + W]); }
      const lat = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }));
      lat.castShadow = true; lat.frustumCulled = false; lat.userData.live = true; this.scene.add(lat);
    }
    const bars = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(seg, 3)), this.m.bar);
    this.scene.add(bars);
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(HALF_Z, HALF_Z, HALF_X * 2, 40, 1, true, Math.PI, Math.PI / 2), this.m.glass);
    glass.rotation.z = Math.PI / 2; glass.scale.set(VAULT / HALF_Z, 1, 1); glass.position.set(0, WALL_H, 0);
    this.scene.add(glass);
  }

  private endWall() {
    // the far end: three doors, and the great clock in the arch above them
    const s = new THREE.Shape();
    s.moveTo(-HALF_Z, 0); s.lineTo(HALF_Z, 0); s.lineTo(HALF_Z, WALL_H);
    s.absellipse(0, WALL_H, HALF_Z, VAULT, 0, Math.PI, false, 0); s.lineTo(-HALF_Z, 0);
    for (const z of [-4.6, 0, 4.6]) {
      const a = new THREE.Path(), w = 1.5, sp = 4.2;
      a.moveTo(z - w, 0); a.lineTo(z - w, sp); a.absarc(z, sp, w, Math.PI, 0, true); a.lineTo(z + w, 0); a.closePath(); s.holes.push(a);
    }
    const CY = 9.7, CR = 2.7, hole = new THREE.Path(); hole.absarc(0, CY, CR, 0, Math.PI * 2, false); s.holes.push(hole);
    const wall = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.9, bevelEnabled: false, curveSegments: 40 }), this.m.wall);
    wall.rotation.y = Math.PI / 2; wall.position.set(-HALF_X - 0.9, 0, 0); wall.castShadow = wall.receiveShadow = true;
    wall.add(new THREE.LineSegments(new THREE.EdgesGeometry(wall.geometry, 30), this.m.line));
    this.scene.add(wall);
    this.box(0.3, WALL_H, HALF_Z * 2, this.m.deep, -HALF_X - 3, WALL_H / 2, 0);
    // the clock: a glass face, an iron ring, twelve marks, and hands that keep the hour
    const clock = new THREE.Group(); clock.position.set(-HALF_X - 0.3, CY, 0); clock.rotation.y = Math.PI / 2;
    const face = new THREE.Mesh(new THREE.CircleGeometry(CR, 64), paper(new THREE.MeshLambertMaterial({ color: this.c.cream })));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(CR, 0.13, 10, 72), this.m.iron); ring.castShadow = true;
    const inner = new THREE.Mesh(new THREE.TorusGeometry(CR * 0.78, 0.035, 8, 72), this.m.iron);
    clock.add(face, ring, inner);
    this.toy(face, () => { if (this.reduce || this.whirl > 0) return; this.whirl = 1; this.say('The clock checks itself, and finds the hour again.'); });
    for (let h = 0; h < 12; h++) {
      const a = (h / 12) * Math.PI * 2, big = h % 3 === 0;
      const tick = new THREE.Mesh(new THREE.BoxGeometry(big ? 0.13 : 0.07, big ? 0.62 : 0.4, 0.05), this.m.dark);
      tick.position.set(Math.sin(a) * CR * 0.88, Math.cos(a) * CR * 0.88, 0.03); tick.rotation.z = -a; clock.add(tick);
    }
    const hand = (len: number, w: number) => {
      const piv = new THREE.Group(), b = new THREE.Mesh(new THREE.BoxGeometry(w, len, 0.05), this.m.ink);
      b.position.set(0, len / 2 - 0.25, 0.08); piv.add(b); clock.add(piv); this.hands.push(piv);
    };
    hand(CR * 0.52, 0.16); hand(CR * 0.8, 0.1);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.12, 20), this.m.ink); hub.rotation.x = Math.PI / 2; hub.position.z = 0.1; clock.add(hub);
    this.scene.add(clock);
    this.setClock();
  }

  private setClock() {
    const d = new Date(), m = d.getMinutes() + d.getSeconds() / 60, h = (d.getHours() % 12) + m / 60;
    const w = this.whirl > 0 ? (1 - (1 - this.whirl) ** 3) : 0; // wound forward, easing back onto the true time
    this.hands[0].rotation.z = -(h / 12) * Math.PI * 2 - w * Math.PI * 4;
    this.hands[1].rotation.z = -(m / 60) * Math.PI * 2 - w * Math.PI * 16;
  }

  private furniture() {
    // benches along the runner, and four solids on pedestals on the near side
    const plank = new THREE.Shape(), leg = new THREE.Shape(), rr = rng(41);
    plank.moveTo(-1.3, -0.36); plank.quadraticCurveTo(0, -0.43, 1.3, -0.36); plank.quadraticCurveTo(1.42, 0, 1.3, 0.36); plank.quadraticCurveTo(0, 0.42, -1.3, 0.36); plank.quadraticCurveTo(-1.42, 0, -1.3, -0.36);
    leg.moveTo(-0.36, 0); leg.lineTo(-0.3, 0.46); leg.lineTo(0.3, 0.46); leg.lineTo(0.36, 0); leg.lineTo(0.2, 0); leg.quadraticCurveTo(0, 0.34, -0.2, 0); leg.lineTo(-0.36, 0);
    const seatG = new THREE.ExtrudeGeometry(plank, { depth: 0.13, bevelEnabled: false }); seatG.rotateX(-Math.PI / 2);
    const legG = new THREE.ExtrudeGeometry(leg, { depth: 0.1, bevelEnabled: false }); legG.rotateY(Math.PI / 2);
    for (const x of [22.5, 13.5, 4.5, -4.5, -13.5, -22.5]) {
      const b = new THREE.Group(); b.position.set(x, 0, 5.2); b.rotation.y = (rr() - 0.5) * 0.09;
      const seat = new THREE.Mesh(seatG, this.m.bark); seat.position.y = 0.46;
      b.add(seat); for (const dx of [-1.05, 0.95]) { const l = new THREE.Mesh(legG, this.m.iron); l.position.x = dx; b.add(l); }
      b.traverse((o) => { o.castShadow = o.receiveShadow = true; }); this.scene.add(b);
      this.solids.push([x - 0.8, 5.2, 0.6], [x, 5.2, 0.6], [x + 0.8, 5.2, 0.6]);
    }
    // facing each book across the hall, its mathematics as a sculpture; a tap sets one spinning
    EX_X.forEach((x, i) => {
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.68, 1.2, 22), this.m.stone); ped.position.set(x, 0.6, 6.9); ped.scale.z = 0.86; ped.castShadow = ped.receiveShadow = true; this.scene.add(ped);
      const no = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.2), new THREE.MeshLambertMaterial({ transparent: true, map: this.tex(220, 240, (q) => { q.fillStyle = this.c.g500; q.font = '500 56px "Fragment Mono", ui-monospace, monospace'; q.fillText(String(i + 1).padStart(2, '0'), 22, 212); }) }));
      no.scale.setScalar(0.55); no.position.set(0, -0.2, 0.69); ped.add(no);
      const g = new THREE.Group(); g.position.set(x, 1.2, 6.9); g.scale.setScalar(1.25); this.scene.add(g); this.sculpture(i, g);
      this.solids.push([x, 6.9, 0.85]);
      const hit = new THREE.Mesh(new THREE.BoxGeometry(1.7, 2, 1.7), new THREE.MeshBasicMaterial({ visible: false })); hit.position.set(x, 2.1, 6.9); this.scene.add(hit);
      let a = i, last = 0;
      if (!this.reduce) { this.anim.push((t) => { const dt = Math.min(0.1, t - last); last = t; this.spin[i] *= Math.exp(-1.1 * dt); a += (0.22 + this.spin[i]) * dt; g.rotation.y = a; }); this.toy(hit, () => { this.spin[i] = 11; }); }
    });
  }

  /* the five ideas, cut and folded: circles that add up to a wave, a web with one busy page, a ball squeezed
     along its three axes, a guess that tightens, and a net with a signal running through it */
  private sculpture(i: number, g: THREE.Group) {
    const m = this.m, live = !this.reduce;
    const add = <T extends THREE.Object3D>(o: T, to: THREE.Object3D = g) => { o.traverse((q) => { q.castShadow = true; }); to.add(o); return o; };
    const ball = (r: number, mat: THREE.Material, x = 0, y = 0, z = 0, to: THREE.Object3D = g) => { const b = add(new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), mat), to); b.position.set(x, y, z); return b; };
    const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material, to: THREE.Object3D = g) => { const c = add(new THREE.Mesh(new THREE.CylinderGeometry(r, r, a.distanceTo(b), 6), mat), to); c.position.copy(a).lerp(b, 0.5); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()); return c; };
    const ring = (r: number, w: number, mat: THREE.Material, to: THREE.Object3D = g) => add(new THREE.Mesh(new THREE.TorusGeometry(r, w, 6, 40), mat), to);
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    if (i === 0) { // the song: three turning circles, each riding on the last, and the wave they draw
      const R = [0.5, 0.26, 0.13], arms: THREE.Group[] = []; let at: THREE.Object3D = g;
      R.forEach((r, k) => { const a = new THREE.Group(); a.position.set(k ? R[k - 1] : 0, k ? 0 : 1.05, 0); at.add(a); ring(r, 0.028, [m.mIron, m.mTeal, m.mOchre][k], a); rod(V(0, 0, 0), V(r, 0, 0), 0.022, m.mIron, a); arms.push(a); at = a; });
      ball(0.075, m.mTerra, R[2], 0, 0, at); rod(V(0, 0, 0), V(0, 1.05, 0), 0.035, m.mIron);
      const pts: THREE.Vector3[] = []; for (let q = 0; q <= 60; q++) { const u = (q / 60) * Math.PI * 4; pts.push(V(-0.95 + q * 0.032, 0.32 + 0.12 * Math.sin(u) + 0.06 * Math.sin(3 * u) + 0.03 * Math.sin(5 * u), -0.3)); }
      add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 0.03, 6), m.mTerra));
      const set = (t: number) => arms.forEach((a, k) => { a.rotation.z = t * [0.9, 2.7, 4.5][k]; });
      set(0.6); if (live) this.anim.push(set);
    } else if (i === 1) { // the rank: pages joined by links, a surfer hopping from one to the next, the busiest page largest
      const P = [V(-0.55, 0.45, 0.2), V(0.5, 0.5, -0.3), V(0, 1.05, 0), V(-0.35, 1.6, -0.3), V(0.45, 1.55, 0.3), V(0.05, 0.3, -0.5)], E = [[0, 2], [1, 2], [3, 2], [4, 2], [5, 2], [0, 5], [1, 4], [3, 4], [5, 1]];
      P.forEach((p, k) => ball(k === 2 ? 0.27 : 0.13, k === 2 ? m.mOchre : [m.mCream, m.mTeal, m.mRose][k % 3], p.x, p.y, p.z));
      E.forEach(([a, b]) => rod(P[a], P[b], 0.018, m.mIron));
      const surfer = ball(0.07, m.mTerra), walk = [0, 2, 4, 1, 2, 3, 4, 2, 5, 1, 2, 0, 5, 2, 3, 2];
      const set = (t: number) => { const u = t / 0.9, n = Math.floor(u) % walk.length; surfer.position.copy(P[walk[n]]).lerp(P[walk[(n + 1) % walk.length]], ease(u % 1)); };
      set(0); if (live) this.anim.push(set);
    } else if (i === 2) { // the photo: a ball squeezed along three axes, the longest counting most
      const core = new THREE.Group(); core.position.y = 1.05; g.add(core);
      const shell = add(new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), m.mRose), core);
      const S = [0.8, 0.46, 0.24], ax = [V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)], rods = ax.map((d) => rod(d.clone().negate(), d, 0.022, m.mIron, core));
      const caps: { b: THREE.Mesh; d: THREE.Vector3; k: number }[] = [];
      ax.forEach((d, k) => [1, -1].forEach((sg) => caps.push({ b: ball(0.07, [m.mOchre, m.mTeal, m.mTerra][k], 0, 0, 0, core), d: d.clone().multiplyScalar(sg), k })));
      ring(0.8, 0.014, m.mIron, core); const r2 = ring(0.8, 0.014, m.mIron, core); r2.rotation.x = Math.PI / 2;
      core.rotation.set(0.35, 0, 0.3);
      const set = (t: number) => { const q = 0.5 - 0.5 * Math.cos(t * 0.7), s = S.map((v) => 0.8 + (v - 0.8) * q); shell.scale.set(s[0], s[1], s[2]); rods.forEach((r, k) => { r.scale.y = s[k] + 0.14; }); caps.forEach((c) => c.b.position.copy(c.d).multiplyScalar(s[c.k] + 0.14)); };
      set(2.2); if (live) this.anim.push(set);
    } else if (i === 3) { // the track: a path, and round it the guess of where the walker is, tighter at every step
      const path = new THREE.CatmullRomCurve3([V(-0.8, 0.3, 0.3), V(-0.4, 0.75, -0.25), V(0.05, 1.05, 0.2), V(0.45, 1.4, -0.15), V(0.8, 1.75, 0.1)]);
      add(new THREE.Mesh(new THREE.TubeGeometry(path, 60, 0.022, 6), m.mIron));
      [0.52, 0.4, 0.3, 0.22, 0.15].forEach((r, k) => { const u = 0.04 + k * 0.23, h = ring(r, 0.024, m.mTeal); h.position.copy(path.getPoint(u)); h.lookAt(path.getPoint(u).add(path.getTangent(u))); h.scale.y = 0.62; });
      rod(V(-0.8, 0, 0.3), V(-0.8, 0.3, 0.3), 0.03, m.mIron); rod(V(0.8, 0, 0.1), V(0.8, 1.75, 0.1), 0.03, m.mIron);
      const bead = ball(0.085, m.mOchre), set = (t: number) => bead.position.copy(path.getPoint(0.5 - 0.5 * Math.cos(t * 0.8)));
      set(1); if (live) this.anim.push(set);
    } else { // the network: three layers, a thread from every bead to every bead of the next, a signal passing through
      const L = [4, 5, 3].map((n, l) => Array.from({ length: n }, (_, q) => V((l - 1) * 0.72, 0.35 + ((q + 0.5) / n) * 1.5, (l === 1 ? 0.3 : -0.15) + 0.12 * Math.sin(q * 2.1))));
      const seg: number[] = []; for (let l = 0; l < 2; l++) for (const a of L[l]) for (const b of L[l + 1]) seg.push(a.x, a.y, a.z, b.x, b.y, b.z);
      g.add(new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(seg, 3)), new THREE.LineBasicMaterial({ color: this.c.terra })));
      L.forEach((layer, l) => layer.forEach((p) => { ball(0.085, [m.mTeal, m.mOchre, m.mRose][l], p.x, p.y, p.z); }));
      L.forEach((layer) => { const x = layer[0].x; rod(V(x, 0, -0.05), V(x, 0.3, -0.05), 0.03, m.mIron); });
      const pulse = ball(0.06, m.mCream), set = (t: number) => { const u = t / 0.7, n = Math.floor(u), a = L[0][(n * 3) % 4], b = L[1][(n * 2 + 1) % 5], c = L[2][n % 3], f = u % 2; if (f < 1) pulse.position.copy(a).lerp(b, ease(f)); else pulse.position.copy(b).lerp(c, ease(f - 1)); };
      set(0.4); if (live) this.anim.push(set);
    }
  }

  /* each machine as a small sculpture: graphite and bone, the answer in cobalt */
  private emblem(i: number, g: THREE.Group) {
    const add = (mesh: THREE.Mesh) => { mesh.castShadow = true; g.add(mesh); return mesh; };
    const bx = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => { const b = add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)); b.position.set(x, y, z); return b; };
    if (i === 0) { // the song: a spectrum, one peak
      const bars: THREE.Mesh[] = [];
      for (let k = 0; k < 11; k++) { const b = bx(0.13, 1, 0.5, k === 7 ? this.m.cobalt : this.m.dark, -0.9 + k * 0.18, 0, 0); bars.push(b); }
      const set = (t: number) => bars.forEach((b, k) => { const h = k === 7 ? 2.3 : 0.35 + 0.9 * Math.abs(Math.sin(k * 1.7 + t * 1.3)) * (0.5 + 0.5 * Math.sin(k * 0.6 + 1)); b.scale.y = h; b.position.y = h / 2; });
      set(0); if (!this.reduce) this.anim.push(set);
    } else if (i === 1) { // the rank: towers and links, the busiest in cobalt
      const P: [number, number, number][] = [[-0.7, -0.5, 0.7], [0.1, -0.6, 1.1], [0.75, -0.2, 0.6], [-0.5, 0.45, 0.9], [0.2, 0.25, 2.2], [0.8, 0.65, 0.8]];
      P.forEach(([x, z, h], k) => bx(0.32, h, 0.32, k === 4 ? this.m.cobalt : this.m.stone, x, h / 2, z).add(new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.32, h, 0.32)), this.m.line)));
      const seg: number[] = [];
      for (const [a, b] of [[0, 4], [1, 4], [2, 4], [3, 4], [5, 4], [0, 1], [2, 5], [3, 0]]) seg.push(P[a][0], P[a][2], P[a][1], P[b][0], P[b][2], P[b][1]);
      g.add(new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(seg, 3)), new THREE.LineBasicMaterial({ color: this.c.g700 })));
    } else if (i === 2) { // the photo: layers by weight, the heaviest in cobalt
      const T = [0.34, 0.2, 0.13, 0.08, 0.05, 0.035, 0.025];
      const L = T.map((h, k) => bx(1.7, h, 1.7, k === 0 ? this.m.cobalt : k % 2 ? this.m.stone : this.m.concrete, 0, 0, 0));
      const set = (t: number) => { let y = 0.05; const gap = 0.16 + 0.07 * Math.sin(t * 0.8); L.forEach((b, k) => { b.position.y = y + T[k] / 2; y += T[k] + gap; }); };
      set(0); if (!this.reduce) this.anim.push(set);
    } else if (i === 3) { // the track: a pole, its rows of light, the walker it follows
      bx(0.12, 2.5, 0.12, this.m.dark, -0.85, 1.25, 0); bx(0.3, 0.2, 0.26, this.m.ink, -0.8, 2.5, 0);
      const dot = add(new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 14), this.m.cobalt));
      const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(7 * 6), 3));
      g.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: this.c.g500 })));
      const set = (t: number) => {
        const x = 0.35 + 0.55 * Math.sin(t * 0.7), z = 0.5 * Math.cos(t * 0.7), a = geo.attributes.position as THREE.BufferAttribute;
        dot.position.set(x, 0.2, z);
        for (let k = 0; k < 7; k++) { a.setXYZ(2 * k, -0.7, 2.5, 0); a.setXYZ(2 * k + 1, x + (k - 3) * 0.16, 0.02, z + (k - 3) * 0.1); }
        a.needsUpdate = true;
      };
      set(0); if (!this.reduce) this.anim.push(set);
    } else { // the network: a valley, and a ball that finds the bottom
      const f = (x: number, z: number) => 0.55 * (x * x + 0.6 * z * z) + 0.12 * Math.sin(3 * x) * Math.cos(2.5 * z);
      const pg = new THREE.PlaneGeometry(2, 2, 16, 16); pg.rotateX(-Math.PI / 2);
      const a = pg.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < a.count; k++) a.setY(k, f(a.getX(k), a.getZ(k)) + 0.15);
      pg.computeVertexNormals();
      const bowl = add(new THREE.Mesh(pg, new THREE.MeshLambertMaterial({ color: this.c.bone, side: THREE.DoubleSide })));
      bowl.add(new THREE.LineSegments(new THREE.WireframeGeometry(pg), new THREE.LineBasicMaterial({ color: this.c.g500, transparent: true, opacity: 0.5 })));
      const ball = add(new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 14), this.m.cobalt));
      const set = (t: number) => { const u = (t * 0.22) % 1, k = Math.exp(-3.2 * u), x = 0.9 * k * Math.cos(u * 9), z = 0.9 * k * Math.sin(u * 9); ball.position.set(x, f(x, z) + 0.28, z); };
      set(0.6); if (!this.reduce) this.anim.push(set);
    }
  }

  private exhibit(i: number, x: number) {
    const c = this.c;
    // plinth, numbered on its face, the machine's sculpture on top
    const pl = this.box(2.6, 1.1, 2.2, this.m.stone, x, 0.55, EX_Z);
    const num = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.1), new THREE.MeshLambertMaterial({ transparent: true, map: this.tex(520, 220, (g) => {
      g.fillStyle = c.g700; g.font = '500 96px "Fragment Mono", ui-monospace, monospace'; g.textBaseline = 'middle'; g.fillText(String(i + 1).padStart(2, '0'), 34, 116);
      g.fillStyle = c.g500; g.font = '400 46px "Host Grotesk", system-ui, sans-serif'; g.fillText(this.labels[i], 190, 120);
    }) }));
    num.position.set(0, 0, 1.101); pl.add(num);
    const em = new THREE.Group(); em.position.set(x, 1.1, EX_Z); this.scene.add(em); this.emblem(i, em);
    this.solids.push([x - 0.7, EX_Z, 1.25], [x + 0.7, EX_Z, 1.25]);
    // lectern
    this.box(0.9, 0.08, 0.7, this.m.dark, x, 0.04, LECT_Z);
    this.box(0.14, 1.05, 0.14, this.m.iron, x, 0.56, LECT_Z);
    const top = this.box(2.0, 0.07, 1.95, this.m.dark, x, 1.16, LECT_Z); top.rotation.x = Math.PI / 2 - 1.08;
    this.solids.push([x, LECT_Z, 0.95]);
    // the ring to stand in
    const zone = new THREE.Group(); zone.rotation.x = -Math.PI / 2; zone.position.set(x, 0.02, SPOT_Z);
    const zm = (o: number) => new THREE.MeshBasicMaterial({ color: c.cobalt, transparent: true, opacity: o, depthWrite: false });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(RING - 0.14, 48), zm(0.1));
    const ring = new THREE.Mesh(new THREE.RingGeometry(RING - 0.14, RING, 64), zm(0.7)); ring.position.z = 0.004;
    const marks = new THREE.Group(); marks.position.z = 0.004;
    for (let q = 0; q < 16; q++) { const a = (q / 16) * Math.PI * 2, d = new THREE.Mesh(new THREE.RingGeometry(RING + 0.12, RING + 0.2, 6, 1, a, 0.2), ring.material); marks.add(d); }
    zone.add(disc, ring, marks); this.scene.add(zone); this.rings.push(zone);
    if (!this.reduce) this.anim.push((t) => { marks.rotation.z = t * 0.25; if (this.nearI === i) { const s = 1 + 0.035 * Math.sin(t * 4.2); zone.scale.set(s, s, 1); } else if (zone.scale.x !== 1) zone.scale.set(1, 1, 1); });
    // the book
    const g = new THREE.Group(), hinge = new THREE.Group(), parts: THREE.Mesh[] = [];
    const part = (geo: THREE.BufferGeometry, mat: THREE.Material, to: THREE.Object3D, px: number, pz: number) => { const mesh = new THREE.Mesh(geo, mat); mesh.position.set(px, 0, pz); mesh.castShadow = true; to.add(mesh); parts.push(mesh); return mesh; };
    const board = new THREE.BoxGeometry(PW + PM, PH + 2 * PM, BT), block = new THREE.BoxGeometry(PW, PH, PT / 2);
    part(board, this.m.mInk, g, (PW + PM) / 2, 0); part(block, this.m.mPaper, g, PW / 2, BT / 2 + PT / 4);
    part(board, this.m.mInk, hinge, -(PW + PM) / 2, 0); part(block, this.m.mPaper, hinge, -PW / 2, BT / 2 + PT / 4);
    const cover = new THREE.Mesh(new THREE.PlaneGeometry(PW + PM, PH + 2 * PM), new THREE.MeshLambertMaterial({ map: this.tex(378, 516, (q) => {
      q.fillStyle = c.g800; q.fillRect(0, 0, 378, 516);
      q.strokeStyle = c.c500; q.lineWidth = 2; q.strokeRect(26, 26, 326, 464);
      q.fillStyle = c.bone; q.font = '500 120px "Fragment Mono", ui-monospace, monospace'; q.fillText(String(i + 1).padStart(2, '0'), 52, 170);
      q.font = '400 40px "Host Grotesk", system-ui, sans-serif'; q.fillText(this.labels[i], 54, 436);
      q.fillStyle = c.cobalt; q.fillRect(54, 214, 96, 8);
    }) }));
    cover.rotation.y = Math.PI; cover.position.set(-(PW + PM) / 2, 0, -BT / 2 - 0.002); hinge.add(cover);
    const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.5, 0.012), this.m.mCobalt); ribbon.position.set(PW * 0.72, -PH / 2 - 0.16, BT / 2 + PT / 2); g.add(ribbon); this.ribbons.push(ribbon);
    g.add(hinge);
    const tilt = -1.08, nrm = new THREE.Vector3(0, Math.sin(-tilt), Math.cos(-tilt));
    g.rotation.x = tilt;
    g.position.set(x - (PW + PM) / 2, 1.16, LECT_Z).addScaledVector(nrm, 0.06 + BT / 2);
    this.scene.add(g);
    this.books.push({ g, hinge, p0: g.position.clone(), q0: g.quaternion.clone(), parts });
    this.setHinge(i, 0);
    // what a click on this exhibit means
    const hit = new THREE.Mesh(new THREE.BoxGeometry(3, 3.6, 4.4), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.set(x, 1.8, (EX_Z + LECT_Z) / 2); hit.userData.i = i; this.scene.add(hit); this.hits.push(hit);
  }

  /* ---------- paper: what hangs, stands and walks in the hall ---------- */

  /** a printed cut-out standing on the floor, turned to the viewer */
  private card(cv: HTMLCanvasElement, w: number, h: number, x: number, y: number, z: number, turn = AZ, top = false) {
    let mat = this.mats.get(cv); // one sheet of card per drawing, however many are cut from it
    if (!mat) { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; mat = paper(new THREE.MeshLambertMaterial({ map: t, alphaTest: 0.5, side: THREE.DoubleSide }), false); this.mats.set(cv, mat); }
    const geo = new THREE.PlaneGeometry(w, h); geo.translate(0, top ? -h / 2 : h / 2, 0);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = turn; g.add(mesh); this.scene.add(g);
    return { g, mesh };
  }

  /** a soft print of shadow that goes about with whatever walks */
  private blob(g: THREE.Object3D, r: number) {
    const b = new THREE.Mesh(new THREE.CircleGeometry(1, 20), this.m.blob); b.rotation.x = -Math.PI / 2; b.rotation.z = 0.5; b.scale.set(r * 1.5, r * 0.62, 1); b.position.set(-r * 0.35, 0.025, -r * 0.1); b.renderOrder = 1; g.add(b);
  }

  /** what has stood still for a while is gathered, material by material, into single sheets: a few hundred things drawn as a few dozen.
      The things themselves stay where they were, out of the camera's sight, so a tap still finds them */
  private gather() {
    const m4 = new THREE.Matrix4(), ready: [THREE.Mesh, string][] = [], many = new Map<string, number>();
    this.scene.traverseVisible((o) => {
      const me = o as THREE.Mesh;
      if (!me.isMesh || (me as unknown as THREE.InstancedMesh).isInstancedMesh || Array.isArray(me.material) || !me.material.visible || me.material.userData.local || me.material.vertexColors || !me.layers.test(this.cam.layers)) return;
      for (let q: THREE.Object3D | null = me; q; q = q.parent) if (q.userData.live) return;
      const e = me.matrixWorld.elements; let h = 0; for (let i = 0; i < 16; i++) h += e[i] * (i + 1.37);
      if (me.userData.h !== h) { if (me.userData.h !== undefined) { me.userData.live = true; me.castShadow = false; } me.userData.h = h; me.userData.n = 0; return; } // it moves: it stays its own thing, and casts no baked shadow
      if (++me.userData.n < 2) return; // unchanged over three looks, most of a second apart
      const key = me.material.uuid + (me.castShadow ? 's' : '') + (me.receiveShadow ? 'r' : '') + me.renderOrder;
      ready.push([me, key]); many.set(key, (many.get(key) ?? 0) + 1);
    });
    let changed = false;
    for (const [me, key] of ready) {
      let sh = this.sheets.get(key);
      if (!sh && many.get(key)! < 2) continue; // one of a kind: nothing to gain
      const src = me.geometry, g = src.index ? src.toNonIndexed() : src.clone(), n = g.attributes.position.count;
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      g.applyMatrix4(me.matrixWorld);
      if (m4.copy(me.matrixWorld).determinant() < 0) for (const k of ['position', 'normal', 'uv']) { const a = g.attributes[k] as THREE.BufferAttribute, sz = a.itemSize, v = a.array as Float32Array; for (let i = 0; i + 2 < n; i += 3) for (let c = 0; c < sz; c++) { const t = v[(i + 1) * sz + c]; v[(i + 1) * sz + c] = v[(i + 2) * sz + c]; v[(i + 2) * sz + c] = t; } }
      if (!sh) { const mesh = new THREE.Mesh(new THREE.BufferGeometry(), me.material); mesh.castShadow = me.castShadow; mesh.receiveShadow = me.receiveShadow; mesh.renderOrder = me.renderOrder; mesh.frustumCulled = false; mesh.userData.live = true; mesh.visible = false; this.scene.add(mesh); sh = { mesh, parts: [], dirty: false }; this.sheets.set(key, sh); }
      sh.parts.push(g); sh.dirty = true; changed = true;
      me.layers.set(1); me.geometry.dispose(); // out of the camera's sight and off the graphics card; its shape stays for taps to find
    }
    if (!changed) return;
    for (const sh of this.sheets.values()) {
      if (!sh.dirty) continue; sh.dirty = false;
      const old = sh.mesh.geometry, all = old.attributes.position ? [old, ...sh.parts] : sh.parts, geo = new THREE.BufferGeometry();
      for (const [k, sz] of [['position', 3], ['normal', 3], ['uv', 2]] as const) { let n = 0; for (const g of all) n += g.attributes[k].array.length; const out = new Float32Array(n); n = 0; for (const g of all) { out.set(g.attributes[k].array as Float32Array, n); n += g.attributes[k].array.length; } geo.setAttribute(k, new THREE.BufferAttribute(out, sz)); }
      old.dispose(); sh.parts = []; sh.mesh.geometry = geo; sh.mesh.visible = true;
    }
    this.count = 0; this.slow = 0; // the frame this took says nothing about the machine
    this.bake = 3;
  }

  /** what folds up off the page when the visitor comes level with it: a card on its hinge, or a solid rising */
  private pop(o: THREE.Object3D, x: number, how: 'fold' | 'rise', reach = 17) {
    if (this.reduce) return;
    o.visible = false; o.userData.live = true;
    this.pops.push({ o, x, fold: how === 'fold', reach, p: 0, v: 0, wait: 0, on: false, done: false });
  }

  private unfold(dt: number) {
    let live = false; // something that casts a shadow is on the move
    const st = Math.min(dt, 0.033);
    for (const e of this.pops) {
      if (e.done) continue;
      if (!e.on) { const d = Math.abs(e.x - this.camT.x); if (d > e.reach) continue; e.on = true; e.wait = 0.2 + (d / e.reach) * 0.9 + ((((e.x * 7.13 + e.reach) % 1) + 1) % 1) * 0.4; }
      if (e.wait > 0) { e.wait -= dt; continue; }
      if (e.cast === undefined) { e.cast = false; e.o.traverse((q) => { if (q.castShadow) e.cast = true; }); }
      if (e.cast) live = true;
      // a hinge with a light spring: the card comes up fast, goes a little past upright and quivers back
      e.o.visible = true; e.v += (95 * (1 - e.p) - 10.5 * e.v) * st; e.p += e.v * st;
      if (Math.abs(1 - e.p) < 0.003 && Math.abs(e.v) < 0.03) { e.p = 1; e.done = true; e.o.userData.live = false; this.settle = 2.4; }
      if (e.fold) e.o.rotation.x = -(1 - e.p) * 1.5; else e.o.scale.y = Math.max(0.001, e.p);
    }
    return live;
  }

  private makeLens() {
    if (!this.r.capabilities.isWebGL2) return;
    const depth = new THREE.DepthTexture(4, 4); depth.type = THREE.UnsignedIntType;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { samples: 0, depthTexture: depth, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, colorSpace: THREE.SRGBColorSpace });
    this.lens = new THREE.ShaderMaterial({ uniforms: { t: { value: this.rt.texture }, d: { value: depth }, px: { value: new THREE.Vector2() }, f: { value: new THREE.Vector4(40, 8, 30, 3) }, nf: { value: new THREE.Vector3(this.cam.near, this.cam.far, 1) }, ns: NOISE, ink: { value: new THREE.Color(this.c.g800) } }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: LENS, depthTest: false, depthWrite: false });
    this.lensScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.lens));
  }

  /* ---------- things to play with: a cat to stroke, pigeons that scatter, a balloon that gets away ---------- */

  private toy(o: THREE.Object3D, tap: () => void) { o.userData.tap = tap; this.toys.push(o); }

  private makeToys() {
    const k = this.k, tex = (cv: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
    // the cat
    const c = this.card(cat('sit', k), 1.2, 0.96, 22.4, 0, -3.1), mat = c.mesh.material as THREE.MeshLambertMaterial;
    const hearts = [0, 1, 2, 3, 4].map((i) => { const h = this.card(heart(i % 2 ? k.terra : k.rose), 0.36, 0.36, 0, 0, 0); h.mesh.castShadow = false; h.g.visible = false; return { m: h.g as unknown as THREE.Mesh, t: 9, dx: (i - 2) * 0.26 }; });
    this.puss = { g: c.g, mesh: c.mesh, mat, tex: { sit: mat.map!, happy: tex(cat('happy', k)), walk1: tex(cat('walk1', k)), walk2: tex(cat('walk2', k)) }, purr: 0, follow: 0, near: false, hearts };
    this.toy(c.mesh, () => { const p = this.puss.g.position; if (Math.hypot(this.pos.x - p.x, this.pos.z - p.z) < 1.9) this.pet(); else this.send(new THREE.Vector3(p.x + 1.15, 0, p.z + 0.55), () => this.pet()); });
    // pigeons on the carpet
    const poses = [tex(pigeon('stand', k)), tex(pigeon('up', k)), tex(pigeon('down', k))], stand = pigeon('stand', k);
    for (const [x, z] of [[15.2, 2.5], [14.3, 3.3], [16.1, 3.5], [-6.6, 2.2], [-7.6, 3.1]]) {
      const b = this.card(stand, 0.62, 0.46, x, 0, z), m = (b.mesh.material = (b.mesh.material as THREE.MeshLambertMaterial).clone()) as THREE.MeshLambertMaterial;
      paper(m, false); m.map = poses[0];
      if (this.rnd() < 0.5) b.mesh.scale.x = -1;
      this.birds.push({ g: b.g, mesh: b.mesh, mat: m, tex: poses, from: new THREE.Vector3(x, 0, z), to: new THREE.Vector3(x, 0, z), u: -1 });
    }
    // the balloon a child is holding by the second screen
    const home = new THREE.Vector3(5.2 + 0.47 * CA, 2.05, -4.7 - 0.47 * SA), b = this.card(balloon(k.terra, k), 0.52, 0.7, home.x, home.y, home.z);
    const line = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, -0.03, -0.92, 0], 3)), new THREE.LineBasicMaterial({ color: this.c.g700 }));
    b.g.add(line); this.loon = { g: b.g, line, home, t: 0 };
    this.toy(b.mesh, () => { if (this.loon.t === 0) this.loon.t = 0.001; });
  }

  /** walk somewhere, then do something there */
  private send(to: THREE.Vector3, then: () => void) {
    if (this.openI !== null) return;
    this.goal = null; this.keys.clear(); this.after = then;
    if (!this.hasMoved) { this.hasMoved = true; this.ev.moved(); }
    if (this.reduce) { this.pos.copy(to); this.target = to; this.path = []; } else this.walkTo(to);
  }

  private pet() {
    const s = this.puss; s.purr = 2.8; s.follow = 32;
    s.hearts.forEach((h, i) => { h.t = -i * 0.22; });
    this.ev.hint('It purrs. It will follow you for a while.');
  }

  private play(dt: number, t: number) {
    // the cat: purrs when stroked, then keeps you company
    const s = this.puss, p = s.g.position, dx = this.pos.x - p.x, dz = this.pos.z - p.z, d = Math.hypot(dx, dz);
    let pose: 'sit' | 'happy' | 'walk1' | 'walk2' = 'sit';
    if (s.purr > 0) { s.purr -= dt; pose = 'happy'; s.mesh.scale.y = this.reduce ? 1 : 1 + 0.035 * Math.sin(t * 26); if (s.purr <= 0) { s.mesh.scale.y = 1; this.ev.hint(null); } }
    else if (s.follow > 0) {
      s.follow -= dt;
      if (d > 2.5) { const v = Math.min(5.6, 2 + d) * dt; p.x += (dx / d) * v; p.z += (dz / d) * v; pose = Math.sin(t * 15) > 0 ? 'walk1' : 'walk2'; }
    }
    if (pose !== 'sit' || d < 4) s.mesh.scale.x = dx * CA - dz * SA < 0 ? -1 : 1;
    if (s.mat.map !== s.tex[pose]) s.mat.map = s.tex[pose];
    const near = d < 2.3 && this.nearI === null && s.purr <= 0;
    if (near !== s.near) { s.near = near; if (s.purr <= 0) this.ev.hint(near ? 'The museum cat. Press Enter, or tap it, to stroke it.' : null); }
    for (const h of s.hearts) {
      h.t += dt; const on = h.t > 0 && h.t < 1.5; h.m.visible = on;
      if (on) { const u = h.t / 1.5; h.m.position.set(p.x + h.dx * CA + 0.15 * Math.sin(h.t * 5 + h.dx * 9), 1.0 + u * 1.7, p.z - h.dx * SA); h.m.scale.setScalar(Math.sin(Math.PI * Math.min(1, u * 1.15)) * 1.2 + 0.05); }
    }
    // pigeons: up and away when you come close, down again further along the hall
    for (const b of this.birds) {
      if (b.u < 0) {
        if (Math.hypot(this.pos.x - b.from.x, this.pos.z - b.from.z) > 2.3) { if (!this.reduce) b.mesh.rotation.z = Math.sin(t * 1.7 + b.from.x * 3) > 0.92 ? -0.25 : 0; continue; }
        const away = Math.abs(this.vel.x) > 0.5 ? Math.sign(this.vel.x) : b.from.x > this.pos.x ? 1 : -1;
        let x = b.from.x + away * (6 + this.rnd() * 6); if (Math.abs(x) > HALF_X - 3) x = b.from.x - away * (7 + this.rnd() * 5);
        b.to.set(x, 0, 1.4 + this.rnd() * 2.4); b.u = 0; b.mesh.rotation.z = 0;
      }
      b.u = this.reduce ? 1 : b.u + dt / 1.8;
      const u = Math.min(1, b.u), e = ease(u);
      b.g.position.set(b.from.x + (b.to.x - b.from.x) * e, Math.sin(Math.PI * u) * 3.6, b.from.z + (b.to.z - b.from.z) * e);
      b.mesh.scale.x = b.to.x - b.from.x > 0 ? 1 : -1; b.mat.map = b.tex[Math.sin(t * 24) > 0 ? 1 : 2];
      if (u >= 1) { b.from.copy(b.to); b.u = -1; b.mat.map = b.tex[0]; }
    }
    // the balloon: let go, it climbs to the glass and stays there; a new one is in the child's hand a little later
    const L = this.loon;
    if (L.t > 0) {
      L.t += dt; const up = Math.min(9.4, L.t * 1.9), back = L.t > 15 ? Math.min(1, (L.t - 15) / 0.7) : 0;
      if (back > 0) { L.g.position.copy(L.home); L.g.scale.setScalar(back); L.g.rotation.z = 0; if (back === 1) L.t = 0; }
      else { L.g.position.set(L.home.x + 0.5 * Math.sin(L.t * 0.9), L.home.y + up, L.home.z + 0.3 * Math.sin(L.t * 0.6)); L.g.rotation.z = 0.12 * Math.sin(L.t * 1.6); }
    } else if (!this.reduce) L.g.rotation.z = 0.06 * Math.sin(t * 1.1);
  }

  /** a painting in a frame, on a wall that faces the hall */
  private hang(kind: number, x: number, y: number, z: number, size: number, frame: THREE.Material, lit = 0) {
    const p = painting(kind, this.k, 40 + kind), w = p.tall ? size * 0.8 : size, h = p.tall ? size : size * 0.8;
    const t = new THREE.CanvasTexture(p.canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const g = new THREE.Group(); g.position.set(x, y, z);
    const f = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, h + 0.3, 0.12), frame); f.castShadow = true;
    const mat = new THREE.MeshLambertMaterial({ map: t }); if (lit) { mat.emissive.set('#ffffff'); mat.emissiveMap = t; mat.emissiveIntensity = lit; }
    const pic = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); pic.position.z = 0.065; pic.receiveShadow = true;
    g.add(f, pic); this.scene.add(g);
    // a tap sets it swinging on its nail; it hangs from the top of the frame, and comes straight again
    if (!this.reduce) {
      const piv = new THREE.Group(); piv.position.set(x, y + h / 2 + 0.15, z); g.position.set(0, -h / 2 - 0.15, 0); this.scene.remove(g); piv.add(g); this.scene.add(piv);
      piv.userData.live = true; f.castShadow = false;
      const q = { g: piv, a: 0, v: 0 }; this.tilts.push(q);
      this.toy(f, () => { q.v += (this.rnd() < 0.5 ? -1 : 1) * 1.5; this.say('A little crooked. It straightens itself.'); });
      this.toy(pic, f.userData.tap as () => void);
    }
  }
  private say(s: string) { this.sayT = 3.2; this.ev.hint(s); }

  private art() {
    const m = this.m, k = this.k, n = Math.round((HALF_X * 2) / BAY);
    // four screens between the books, each a colour, each with one large painting
    ([[13.5, m.night, 0, m.ochre], [4.5, m.terra, 8, m.cream], [-4.5, m.sage, 5, m.bark], [-13.5, m.ochre, 6, m.night]] as [number, THREE.Material, number, THREE.Material][]).forEach(([x, wall, kind, frame]) => {
      this.box(3.7, 3.5, 0.3, wall, x, 1.95, -6.75);
      this.box(0.3, 0.2, 0.9, m.bark, x - 1.4, 0.1, -6.75); this.box(0.3, 0.2, 0.9, m.bark, x + 1.4, 0.1, -6.75);
      this.hang(kind, x, 2.1, -6.53, 2.7, frame);
      this.solids.push([x - 1.2, -6.75, 0.62], [x, -6.75, 0.62], [x + 1.2, -6.75, 0.62]);
    });
    // the gallery behind the arches: a painting in every bay a screen does not hide
    let q = 0;
    for (let b = 0; b < n; b++) {
      const x = -HALF_X + BAY * (b + 0.5);
      if ([13.5, 4.5, -4.5, -13.5].includes(x)) continue;
      this.hang([1, 2, 3, 4, 7, 9, 0, 5, 6][q % 9], x - 1.5, 2.05, -HALF_Z - 2.89, 2.1, q % 2 ? m.ochre : m.cream, 0.5); q++;
    }
    // a banner on every pier, two long ones beside the clock
    const cols = [k.terra, k.ochre, k.teal, k.night];
    for (let b = 1; b < n; b++) {
      const c = this.card(banner(cols[b % 4], k, b % 5, 70 + b), 0.62, 1.86, -HALF_X + BAY * b, 5.3, -HALF_Z + 0.3, 0, true); this.pop(c.mesh, -HALF_X + BAY * b, 'fold');
      if (!this.reduce) this.anim.push((t) => { c.g.rotation.x = 0.03 + 0.03 * Math.sin(t * 0.9 + b); });
    }
    for (const z of [-4.6, 4.6]) this.card(banner(z < 0 ? k.terra : k.teal, k, z < 0 ? 1 : 3, 95 + z), 1.25, 3.75, -HALF_X + 0.06, 9.9, z, Math.PI / 2, true);
    // over each book, its one line of mathematics on a scroll
    ['X(f) = Σ x(t) e ^−2πift', 'π = π P', 'A = U Σ V ^T', 'x ← x + K (z − Hx)', 'w ← w − η ∇L'].forEach((line, i) => {
      const t = new THREE.CanvasTexture(scroll(line, k)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      const geo = new THREE.PlaneGeometry(3.9, 1.03); geo.translate(0, -0.515, 0);
      const sc = new THREE.Mesh(geo, paper(new THREE.MeshLambertMaterial({ map: t, side: THREE.DoubleSide }), false)); sc.position.set(EX_X[i], 7.5, -HALF_Z + 0.34); sc.castShadow = true;
      this.scene.add(sc); this.pop(sc, EX_X[i], 'fold');
    });
    // bunting under the glass: paper pennants on a slack string, bay after bay
    const [by, bz] = this.arc((Math.PI * 5) / 8), pos: number[] = [], col: number[] = [], line: number[] = [], pal = [k.terra, k.cream, k.ochre, k.teal, k.rose].map((h) => new THREE.Color(h));
    for (let b = 0; b < n; b++) for (let j = 0; j < 9; j++) {
      const u0 = j / 9, u1 = (j + 1) / 9, x0 = -HALF_X + BAY * (b + u0), x1 = -HALF_X + BAY * (b + u1), sag = (u: number) => by - 0.12 - 3.4 * u * (1 - u);
      line.push(x0, sag(u0), bz, x1, sag(u1), bz);
      const xa = x0 + 0.06, xb = x1 - 0.06, c = pal[(b * 9 + j) % 5];
      pos.push(xa, sag(u0 + 0.012), bz, xb, sag(u1 - 0.012), bz, (xa + xb) / 2, (sag(u0) + sag(u1)) / 2 - 0.62, bz);
      for (let v = 0; v < 3; v++) col.push(c.r, c.g, c.b);
    }
    const flags = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.scene.add(new THREE.Mesh(flags, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    this.scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(line, 3)), m.bar));
    // trees in pots: two printed cards slotted through each other
    ([[4.5, 7.05, 0], [-27.9, 2.3, 1], [-27.9, -2.3, 0], [27.9, -6.8, 1], [27.6, 6.7, 0], [-9, -6.9, 1], [9, -6.9, 0]] as const).forEach(([x, z, a], i) => {
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.3, 0.56, 10), a ? m.teal : m.terra); pot.position.set(x, 0.28, z); pot.castShadow = true; this.scene.add(pot);
      const cv = tree(k, 20 + i, !!a), s = i > 4 ? 0.78 : 1;
      this.pop(this.card(cv, 2.1 * s, 2.62 * s, x, 0.5, z).mesh, x, 'fold'); this.pop(this.card(cv, 2.1 * s, 2.62 * s, x, 0.5, z, AZ + Math.PI / 2).mesh, x, 'fold');
      this.solids.push([x, z, 0.46]);
    });
    // folded birds that circle under the vault
    const wing = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.34, 0, 0, -0.3, 0.62, 0.04, -0.16], 3)); wing.computeVertexNormals();
    const body = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.5, 0, 0, -0.42, 0, -0.13, 0.02, 0, 0, 0.5, 0, 0.1, 0.36, 0, 0.02, 0.2], 3)); body.computeVertexNormals();
    [k.cream, k.rose, k.ochre, k.cream, k.terra, k.cream].forEach((hex, i) => {
      const mat = new THREE.MeshLambertMaterial({ color: hex, flatShading: true, side: THREE.DoubleSide });
      const b = new THREE.Group(), l = new THREE.Mesh(wing, mat), r = new THREE.Mesh(wing, mat), mid = new THREE.Mesh(body, mat);
      r.scale.x = -1; l.castShadow = r.castShadow = true; b.add(l, r, mid); b.scale.setScalar(1.15); this.scene.add(b);
      const cx = -20 + i * 8, ph = i * 1.9, sp = 0.32 + 0.05 * (i % 3);
      const set = (t: number) => {
        const a = t * sp + ph;
        b.position.set(cx + 5.5 * Math.cos(a), 10.4 + 0.5 * Math.sin(a * 1.7 + i), -2.6 + 2.6 * Math.sin(a));
        b.rotation.y = Math.atan2(-5.5 * Math.sin(a), 2.6 * Math.cos(a));
        const f = 0.25 + 0.55 * Math.sin(t * 5.5 + i); l.rotation.z = f; r.rotation.z = -f;
      };
      set(i * 3.1); if (!this.reduce) this.anim.push(set);
    });
  }

  private people() {
    const c = this.c, k = this.k;
    const skin = [c.skin1, c.skin2, c.skin3, c.skin4], hair = [c.hair1, c.hair2, c.hair3, c.hair4, c.hair1, c.hair2], coat = [k.terra, k.teal, k.ochre, k.night, k.sage, k.rose, k.bark], leg = [k.night, k.bark, c.g700, k.teal, c.g500];
    const r = rng(11), pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
    type Look = Partial<Person>;
    // each visitor is dressed once; the views and steps of a walk are then drawn from the same clothes
    const dress = (p: Look, i: number): Omit<Person, 'view'> => ({ coat: coat[i % coat.length], legs: pick(leg), skin: pick(skin), hair: pick(hair), style: Math.floor(r() * 5), print: ([undefined, undefined, 'stripe', 'dot', 'check', undefined] as const)[Math.floor(r() * 6)], belt: r() < 0.3, glasses: r() < 0.25, ...p });
    const W = 1.45, H = 2.9;
    // looking at the paintings, by the sculptures, talking by the doors
    ([
      [13.9, -5.0, 'back', { bag: k.ochre, style: 2 }], [12.6, -4.8, 'back', { hat: k.terra, pack: k.kraft }],
      [4.1, -5.1, 'back', { dress: true, scarf: k.cream, style: 3 }], [5.2, -4.7, 'back', { small: true, hold: true, style: 4 }],
      [-4.9, -5.0, 'back', { hat: k.night, brim: true }],
      [-13.1, -5.1, 'back', { scarf: k.terra, style: 5, hair: c.hair4 }], [-14.3, -4.8, 'back', { bag: k.teal, dress: true, style: 1 }],
      [10.5, 6.5, 'side', { hat: k.ochre, book: true }, -1], [-19.6, 6.4, 'side', { scarf: k.ochre, bag: k.terra }, 1],
      [-26.6, 4.6, 'side', { dress: true, style: 2 }, 1], [-25.4, 4.9, 'side', { hat: k.teal, brim: true, beard: true }, -1],
      [25.6, -5.6, 'front', { scarf: k.cream, book: true, glasses: true }], [-22.4, -6.3, 'back', { small: true, hat: k.ochre, pom: true }], [-21.5, -6.4, 'back', { style: 2, pack: k.terra }],
    ] as [number, number, Person['view'], Look, number?][]).forEach(([x, z, view, p, face], i) => { const s = this.card(person({ ...dress(p, i), view }, k, 100 + i), W, H, x, 0, z); if (face === -1) s.mesh.scale.x = -1; this.pop(s.mesh, x, 'fold'); this.solids.push([x, z, 0.3]); });
    // resting on the benches
    ([[13.9, { book: true, glasses: true }], [-4.9, { hat: k.terra, beard: true, style: 5, hair: c.hair4 }], [-3.9, { small: true, style: 4 }], [-22.9, { scarf: k.ochre, dress: true, style: 3 }], [5.0, { dress: true, style: 2, bag: k.night }]] as [number, Look][]).forEach(([x, p], i) => this.pop(this.card(person({ ...dress(p, 3 + i), view: 'sit' }, k, 130 + i), W, H, x, 0, 5.62).mesh, x, 'fold'));
    // strolling: along the gallery behind the arches, and down the hall
    ([[-10.0, -27, 27, 0.9, { hat: k.ochre, pack: k.terra }], [-10.3, -27, 27, 0.7, { dress: true, bag: k.cream, style: 2 }], [-9.8, -27, 27, 1.05, { scarf: k.terra, beard: true }], [-10.1, -27, 27, 0.8, { small: true, balloon: k.ochre, style: 4 }], [3.9, -24, 22, 0.85, { bag: k.ochre, style: 3 }], [1.6, -25, 20, 0.7, { hat: k.night, brim: true, scarf: k.rose }]] as [number, number, number, number, Look][]).forEach(([z, lo, hi, sp, p], i) => {
      const look = dress(p, 1 + i * 2), steps = ([1, 2] as const).map((stride) => { const t = new THREE.CanvasTexture(person({ ...look, view: 'side', stride }, k, 150 + i)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; });
      const s = this.card(person({ ...look, view: 'side' }, k, 150 + i), W, H, 0, 0, z), mat = s.mesh.material as THREE.MeshLambertMaterial, span = hi - lo, ph = r() * 2;
      const set = (t: number) => {
        const u = ((t * sp) / span + ph) % 2, f = u < 1 ? u : 2 - u, w = Math.sin(t * sp * 5.2 + i);
        s.g.position.x = lo + span * f; s.mesh.scale.x = u < 1 ? 1 : -1;
        mat.map = steps[w > 0 ? 0 : 1]; s.mesh.position.y = Math.abs(w) * 0.06; s.mesh.rotation.z = w * 0.025;
      };
      s.mesh.castShadow = false; s.g.userData.live = true; this.blob(s.g, 0.55);
      set(i * 9); if (!this.reduce) this.anim.push(set);
    });
  }

  private setHinge(i: number, k: number) { const h = this.books[i].hinge; h.rotation.y = Math.PI * (1 - k); h.position.z = (BT + PT) * (1 - k); }

  private makeVisitor() {
    // you: a cut-out like the others, in a dark coat and the one cobalt scarf in the hall
    const c = this.c, k = this.k, me: Omit<Person, 'view'> = { coat: c.g700, legs: c.g800, skin: c.skin2, hair: c.hair2, style: 1, scarf: c.cobalt, bag: k.cream, belt: true };
    const pose = (view: Person['view']) => ([0, 1, 2] as const).map((stride) => { const t = new THREE.CanvasTexture(person({ ...me, view, stride }, k, 1)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; });
    this.poses = { side: pose('side'), back: pose('back'), front: pose('front') };
    const geo = new THREE.PlaneGeometry(1.6, 3.2); geo.translate(0, 1.6, 0);
    this.body = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: this.poses.side[0], alphaTest: 0.5, side: THREE.DoubleSide }));
    const v = this.visitor; v.add(this.body); v.position.copy(this.pos); v.rotation.y = AZ;
    this.scene.add(v);
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.27, 32), new THREE.MeshBasicMaterial({ color: this.c.cobalt, transparent: true, opacity: 0 }));
    this.marker.rotation.x = -Math.PI / 2; this.marker.position.y = 0.03; this.scene.add(this.marker);
  }

  /* ---------- input ---------- */

  private listen() {
    const on = <K extends keyof WindowEventMap>(t: EventTarget, k: K | string, f: (e: never) => void, o?: AddEventListenerOptions) => { t.addEventListener(k, f as EventListener, o); this.off.push(() => t.removeEventListener(k, f as EventListener, o)); };
    const KEYS: Record<string, string> = { ArrowUp: 'u', ArrowDown: 'd', ArrowLeft: 'l', ArrowRight: 'r', KeyW: 'u', KeyS: 'd', KeyA: 'l', KeyD: 'r' };
    on(window, 'keydown', (e: KeyboardEvent) => {
      if ((this.openI !== null && this.dir !== -1) || e.metaKey || e.ctrlKey || e.altKey) return; // a book that is closing no longer owns the keys
      const k = KEYS[e.key] ?? KEYS[e.code];
      if (k && this.openI !== null) { this.keys.add(k); e.preventDefault(); return; }
      if (k) { this.keys.add(k); this.target = null; this.goal = null; this.after = null; e.preventDefault(); }
      else if ((e.key === 'Enter' || e.key === ' ') && (this.nearI !== null || this.puss.near) && !(e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement)) { e.preventDefault(); if (this.nearI !== null) this.open(this.nearI); else this.pet(); }
    });
    on(window, 'keyup', (e: KeyboardEvent) => { const k = KEYS[e.key] ?? KEYS[e.code]; if (k) this.keys.delete(k); });
    on(window, 'blur', () => this.keys.clear());
    on(window, 'resize', () => this.resize());
    const aim = (e: PointerEvent, first: boolean) => {
      if (this.openI !== null) return;
      const b = this.canvas.getBoundingClientRect();
      this.ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1), this.cam);
      if (first) { const toy = this.ray.intersectObjects(this.toys, false)[0]; if (toy) { (toy.object.userData.tap as () => void)(); return; } }
      if (first) { const h = this.ray.intersectObjects(this.hits)[0]; if (h) { this.goTo(h.object.userData.i as number); return; } }
      const p = new THREE.Vector3();
      if (!this.ray.ray.intersectPlane(this.floorPlane, p)) return;
      p.x = Math.max(-HALF_X + 1, Math.min(HALF_X - 1, p.x)); p.z = Math.max(-HALF_Z + 0.9, Math.min(HALF_Z - 0.7, p.z));
      this.walkTo(p); this.goal = null; this.after = null; this.marker.position.set(p.x, 0.03, p.z); (this.marker.material as THREE.Material).opacity = 0.9;
    };
    on(this.canvas, 'pointerdown', (e: PointerEvent) => { if (e.button !== 0) return; this.down = true; this.canvas.setPointerCapture(e.pointerId); aim(e, true); });
    on(this.canvas, 'pointermove', (e: PointerEvent) => { if (!(e.buttons & 1)) this.down = false; if (this.down && this.goal === null && e.timeStamp - this.aimT > 80) { this.aimT = e.timeStamp; aim(e, false); } });
    on(this.canvas, 'webglcontextrestored', () => { this.bake = 3; this.dirty = true; this.laid = ''; });
    on(this.canvas, 'pointerup', () => { this.down = false; });
    on(this.canvas, 'pointercancel', () => { this.down = false; });
  }

  /** send the visitor to stand in front of exhibit i; the book opens when they arrive */
  goTo(i: number) {
    if (this.openI !== null) return;
    const spot = new THREE.Vector3(EX_X[i], 0, SPOT_Z);
    this.goal = i; this.armed = true; this.keys.clear(); this.after = null;
    if (!this.hasMoved) { this.hasMoved = true; this.ev.moved(); }
    if (this.reduce) { this.pos.copy(spot); this.heading = Math.PI; this.target = spot; this.path = []; } else this.walkTo(spot);
  }

  /* ---------- finding the way: a straight line when it is clear, else round the benches and plinths ---------- */

  private free(x: number, z: number, pad: number) {
    if (x < -HALF_X + 0.8 || x > HALF_X - 0.8 || z < -HALF_Z + 0.75 || z > HALF_Z - 0.55) return false;
    for (const [sx, sz, sr] of this.solids) if (Math.hypot(x - sx, z - sz) < sr + 0.34 + pad) return false;
    return true;
  }

  private clear(ax: number, az: number, bx: number, bz: number) {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.2);
    for (let i = 1; i < n; i++) if (!this.free(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n, -0.02)) return false;
    return true;
  }

  private walkTo(to: THREE.Vector3) {
    this.path = [];
    this.target = to;
    if (this.free(to.x, to.z, -0.02) && this.clear(this.pos.x, this.pos.z, to.x, to.z)) return;
    const G = 0.4, NX = Math.ceil((HALF_X * 2) / G), NZ = Math.ceil((HALF_Z * 2) / G);
    const cx = (i: number) => -HALF_X + (i + 0.5) * G, cz = (j: number) => -HALF_Z + (j + 0.5) * G;
    if (!this.grid) { this.grid = new Uint8Array(NX * NZ); for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) this.grid[i + j * NX] = this.free(cx(i), cz(j), 0.1) ? 1 : 0; }
    const grid = this.grid, open = (i: number, j: number) => i >= 0 && j >= 0 && i < NX && j < NZ && grid[i + j * NX] === 1;
    const cell = (x: number, z: number) => { // the nearest open cell
      const i0 = Math.floor((x + HALF_X) / G), j0 = Math.floor((z + HALF_Z) / G); let best = -1, bd = Infinity;
      for (let i = i0 - 6; i <= i0 + 6; i++) for (let j = j0 - 6; j <= j0 + 6; j++) if (open(i, j)) { const d = Math.hypot(cx(i) - x, cz(j) - z); if (d < bd) { bd = d; best = i + j * NX; } }
      return best;
    };
    const b = cell(to.x, to.z);
    if (b < 0) { this.target = null; return; }
    if (!this.free(to.x, to.z, -0.02)) { to = new THREE.Vector3(cx(b % NX), 0, cz(Math.floor(b / NX))); this.target = to; } // pressed on something solid: go to the nearest open floor
    // breadth-first from the far end, so each cell knows its next step towards it
    const next = new Int32Array(NX * NZ).fill(-1), q = [b]; next[b] = b;
    for (let h = 0; h < q.length; h++) {
      const c = q[h], i = c % NX, j = (c - i) / NX;
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue;
        const n = i + di + (j + dj) * NX;
        if (!open(i + di, j + dj) || next[n] >= 0 || (di && dj && !(open(i + di, j) && open(i, j + dj)))) continue;
        next[n] = c; q.push(n);
      }
    }
    // start from the nearest cell that can reach the far end: a visitor squeezed into a corner still gets out
    let a = -1, ad = Infinity;
    for (let n = 0; n < next.length; n++) if (next[n] >= 0) { const d = Math.hypot(cx(n % NX) - this.pos.x, cz(Math.floor(n / NX)) - this.pos.z); if (d < ad) { ad = d; a = n; } }
    if (a < 0) return;
    const pts: THREE.Vector3[] = [];
    for (let c = a; ; c = next[c]) { pts.push(new THREE.Vector3(cx(c % NX), 0, cz(Math.floor(c / NX)))); if (c === b) break; }
    if (this.free(to.x, to.z, -0.02)) pts.push(to);
    // keep only the corners: from each point, the farthest one in plain sight
    const out: THREE.Vector3[] = []; let cur = this.pos;
    for (let i = 0; i < pts.length; ) { let j = pts.length - 1; while (j > i && !this.clear(cur.x, cur.z, pts[j].x, pts[j].z)) j--; out.push(pts[j]); cur = pts[j]; i = j + 1; }
    this.target = out.shift() ?? null; this.path = out;
  }

  open(i: number) {
    if (this.openI !== null) return;
    this.openI = i; this.dir = 1; this.target = null; this.goal = null; this.keys.clear(); this.vel.set(0, 0, 0);
    this.books[i].parts.forEach((p) => { p.castShadow = false; });
    this.ev.open(i);
    this.dirty = true;
    if (this.reduce) { this.o = 1; this.ev.shown(); }
  }

  get isOpen() { return this.openI !== null; }
  close() { if (this.openI === null) return; this.dir = -1; this.armed = false; if (this.reduce) this.o = 0; this.dirty = true; }

  private resize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight, asp = w / h;
    this.span = Math.max(21, 15.5 / asp); this.dist = this.span / 2 / TF;
    this.cam.aspect = asp; this.cam.updateProjectionMatrix();
    // as fine as the screen itself, up to four thousand pixels across, for as long as this machine keeps up
    const pr = Math.min(window.devicePixelRatio || 1, this.fine ? 3 : 2, Math.sqrt(Math.min(this.budget, 8.4e6) / (w * h)));
    this.r.setPixelRatio(pr);
    this.r.setSize(w, h, false);
    if (this.rt) { this.rt.setSize(Math.round(w * pr), Math.round(h * pr)); this.lens.uniforms.px.value.set(1 / Math.round(w * pr), 1 / Math.round(h * pr)); this.lens.uniforms.nf.value.z = Math.max(1, (h * pr) / 1000); }
    this.dirty = true;
  }

  /* ---------- the loop ---------- */

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const raw = now - this.last, dt = Math.min(0.1, raw / 1000); this.last = now;
    const t = now / 1000;
    const resting = this.openI !== null && this.o === 1 && this.dir === 1;
    // an open book at rest is drawn once, and again only if the page under it moves
    if (resting && !this.dirty) { const b = this.rect(); if (`${b?.cx},${b?.cy},${b?.w},${b?.h}` === this.laid) return; }
    this.dirty = false;
    // a machine that cannot keep to the display's beat draws fewer pixels; one with room to spare gets them back, then smoother edges
    if (raw > 5 && raw < this.pace) this.pace = raw;
    if (this.hold > 0) this.hold--;
    if (this.cap < Infinity && ++this.capAge > 3600) this.cap = Infinity; // what was too much a minute ago may not be now
    if (++this.count > 30) {
      if (raw > this.pace * 1.6 + 4) this.slow++;
      if (this.count === 70) {
        const full = Math.min(8.4e6, (this.canvas.clientWidth || 1) * (this.canvas.clientHeight || 1) * Math.min(window.devicePixelRatio || 1, this.fine ? 3 : 2) ** 2);
        if (this.slow > 30 && this.rt?.samples) { this.rt.samples = 0; this.rt.dispose(); this.aa = -1; this.hold = 600; }
        else if (this.slow > 30 && this.budget > 1.3e6) { const was = Math.min(this.budget, full); this.cap = was * 0.95; this.capAge = 0; this.budget = Math.max(1.3e6, was * 0.74); this.hold = 900; this.resize(); }
        else if (this.slow < 3 && !this.hold && this.budget < full && this.budget * 1.3 < this.cap) { this.budget = Math.min(full, this.budget * 1.45); this.hold = 20; this.resize(); }
        else if (this.slow < 3 && !this.hold && this.budget >= full && this.aa === 0 && this.rt) { this.rt.samples = 4; this.rt.dispose(); this.aa = 1; this.hold = 120; }
        this.count = 30; this.slow = 0;
      }
    }
    if (this.openI === null) { this.step(dt); this.play(dt, t); }
    const rising = this.unfold(dt);
    this.animateVisitor(dt);
    for (const f of this.anim) f(t);
    if (this.whirl > 0) { this.whirl = Math.max(0, this.whirl - dt / 2.6); this.setClock(); }
    else if (Math.floor(t) !== this.sec) { this.sec = Math.floor(t); this.setClock(); }
    if (this.sayT > 0 && (this.sayT -= dt) <= 0) this.ev.hint(null);
    for (const q of this.tilts) if (q.a || q.v) { q.v += (-38 * q.a - 2.6 * q.v) * dt; q.a += q.v * dt; if (Math.abs(q.a) < 0.002 && Math.abs(q.v) < 0.01) q.a = q.v = 0; q.g.rotation.z = q.a; }
    // the camera follows, a little ahead of the hall's middle line
    const half = (this.span * this.cam.aspect) / 2, reach = Math.max(0, HALF_X + 2 - half * 0.72);
    const tx = Math.max(-reach, Math.min(reach, this.pos.x + this.vel.x * 0.5)), tz = this.pos.z * 0.4 - 1.4;
    const k = this.reduce ? 60 : 2.6;
    this.camT.set(damp(this.camT.x, tx, k, dt), 0, damp(this.camT.z, tz, k, dt));
    this.push = damp(this.push, this.nearI !== null && this.vel.lengthSq() < 0.5 ? 1 : 0, this.reduce ? 60 : 1.6, dt);
    // it stands off to one side, looks down across the hall, swings a little as the visitor walks and leans in at a book
    const D = this.dist / (1 + 0.1 * this.push + 0.1 * ease(this.o)), az = AZ + 0.07 * Math.max(-1, Math.min(1, (this.pos.x - this.camT.x) / 6)), ce = Math.cos(EL);
    this.cam.position.set(this.camT.x + D * ce * Math.sin(az), 4.6 + D * Math.sin(EL), this.camT.z + D * ce * Math.cos(az));
    this.cam.lookAt(this.camT.x, 4.6 - 1.1 * this.push, this.camT.z);
    this.cam.updateMatrixWorld();
    // the book
    if (this.openI !== null) {
      const was = this.o;
      this.o = Math.max(0, Math.min(1, this.o + (this.dir * dt) / 1.05));
      if (this.dir === 1 && was < 0.8 && this.o >= 0.8) this.ev.shown();
      this.placeBook();
      if (this.dir === -1 && this.o === 0) {
        const b = this.books[this.openI];
        b.g.position.copy(b.p0); b.g.quaternion.copy(b.q0); b.g.scale.setScalar(1); b.parts.forEach((p) => { p.castShadow = true; });
        this.setHinge(this.openI, 0); this.openI = null; this.ev.closed();
      }
    }
    if (this.ringI !== this.nearI) { this.ringI = this.nearI; this.rings.forEach((r, i) => { const on = i === this.nearI; ((r.children[0] as THREE.Mesh).material as THREE.Material).opacity = on ? 0.24 : 0.1; ((r.children[1] as THREE.Mesh).material as THREE.Material).opacity = on ? 1 : 0.7; }); }
    const mm = this.marker.material as THREE.Material; if (mm.opacity > 0) mm.opacity = Math.max(0, mm.opacity - dt * (this.target ? 0.4 : 3));
    // shadows are drawn again only when something comes to rest: a shadow never trembles
    if (this.settle > 0) { this.settle -= dt; if ((this.look += dt) > 0.6) { this.look = 0; this.gather(); } }
    const busy = this.openI !== null || rising; if (busy !== this.wasBusy) { this.wasBusy = busy; this.bake = 3; }
    if (this.bake > 0) { this.bake--; this.r.shadowMap.needsUpdate = true; }
    if (!this.rt) { this.r.render(this.scene, this.cam); return; }
    // through the lens: sharp where the visitor stands, soft in front and behind; with a book open, sharp on the book and the hall falls away
    const zf = -this.v3.set(this.pos.x, 1.2, this.pos.z).applyMatrix4(this.cam.matrixWorldInverse).z, o = ease(this.o);
    this.lens.uniforms.f.value.set(zf + (BD - zf) * o, 14 - 11 * o, 40 - 26 * o, 1.4 + Math.log2(this.lens.uniforms.nf.value.z));
    this.r.setRenderTarget(this.rt); this.r.render(this.scene, this.cam);
    this.r.setRenderTarget(null); this.r.render(this.lensScene, this.lensCam);
  };

  /** lift the open book off its lectern and lay it exactly under the page's two pages */
  private placeBook() {
    if (this.openI === null) return;
    const b = this.books[this.openI], k = ease(this.o), vw = this.canvas.clientWidth, vh = this.canvas.clientHeight;
    const upp = (2 * BD * TF) / vh;
    const live = this.rect(); this.laid = `${live?.cx},${live?.cy},${live?.w},${live?.h}`;
    const rc = live ?? { cx: vw / 2, cy: vh / 2, w: Math.min(vw - 48, 1320), h: Math.min(vh - 96, 860) };
    const right = new THREE.Vector3().setFromMatrixColumn(this.cam.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(this.cam.matrixWorld, 1), back = new THREE.Vector3().setFromMatrixColumn(this.cam.matrixWorld, 2);
    const p1 = this.cam.position.clone().addScaledVector(back, -BD).addScaledVector(right, (rc.cx - vw / 2) * upp).addScaledVector(up, -(rc.cy - vh / 2) * upp);
    const mid = b.p0.clone().lerp(p1, k); mid.y += Math.sin(Math.PI * k) * 1.2;
    b.g.position.copy(mid);
    b.g.quaternion.copy(b.q0).slerp(this.cam.quaternion, k);
    const sx = ((rc.w / 2) * upp) / PW, sy = (rc.h * upp) / PH;
    b.g.scale.set(1 + (sx - 1) * k, 1 + (sy - 1) * k, 1 + ((sx + sy) / 2 - 1) * k * 0.4);
    this.setHinge(this.openI, ease((this.o - 0.3) / 0.7));
    this.ribbons[this.openI].visible = this.o < 0.3;
  }

  private step(dt: number) {
    const want = new THREE.Vector3();
    if (this.keys.size) {
      const f = (this.keys.has('u') ? 1 : 0) - (this.keys.has('d') ? 1 : 0), s = (this.keys.has('r') ? 1 : 0) - (this.keys.has('l') ? 1 : 0);
      want.set(-f * SA + s * CA, 0, -f * CA - s * SA);
    } else if (this.target) {
      want.subVectors(this.target, this.pos); want.y = 0;
      if (this.path.length && want.length() < 0.45) { this.target = this.path.shift()!; want.subVectors(this.target, this.pos); want.y = 0; }
      if (want.length() < Math.max(0.15, Math.hypot(this.vel.x, this.vel.z) * dt * 1.5)) { this.pos.x = this.target.x; this.pos.z = this.target.z; this.vel.set(0, 0, 0); this.target = null; want.set(0, 0, 0); if (this.after) { const f = this.after; this.after = null; f(); } if (this.goal !== null) { const g = this.goal; this.goal = null; this.heading = Math.PI; this.open(g); return; } }
    }
    const moving = want.lengthSq() > 0;
    if (moving) {
      const slow = this.target && !this.path.length && !this.keys.size ? Math.min(1, want.length() / 1.2 + 0.25) : 1;
      want.normalize().multiplyScalar(6.4 * slow);
      if (!this.hasMoved) { this.hasMoved = true; this.ev.moved(); }
    }
    this.vel.x = damp(this.vel.x, want.x, 12, dt); this.vel.z = damp(this.vel.z, want.z, 12, dt);
    this.pos.addScaledVector(this.vel, dt);
    const at = `${this.pos.x.toFixed(1)},${this.pos.z.toFixed(1)}`; if (this.canvas.dataset.at !== at) this.canvas.dataset.at = at; // where the visitor stands, for tests
    this.pos.x = Math.max(-HALF_X + 0.8, Math.min(HALF_X - 0.8, this.pos.x));
    this.pos.z = Math.max(-HALF_Z + 0.75, Math.min(HALF_Z - 0.55, this.pos.z));
    for (const [sx, sz, sr] of this.solids) {
      const dx = this.pos.x - sx, dz = this.pos.z - sz, d = Math.hypot(dx, dz), min = sr + 0.34;
      if (d < min && d > 1e-6) { this.pos.x = sx + (dx / d) * min; this.pos.z = sz + (dz / d) * min; }
    }
    const speed = Math.hypot(this.vel.x, this.vel.z);
    if (speed > 0.4) { let d = Math.atan2(this.vel.x, this.vel.z) - this.heading; d = Math.atan2(Math.sin(d), Math.cos(d)); this.heading += d * Math.min(1, dt * 12); }
    this.walk += speed * dt * 2.1;
    // which book the visitor stands at, and whether they have stopped there
    let near: number | null = null;
    EX_X.forEach((x, i) => { if (Math.hypot(this.pos.x - x, this.pos.z - SPOT_Z) < RING) near = i; });
    if (near !== this.nearI) { this.nearI = near; this.still = 0; this.ev.near(near); if (near === null) this.armed = true; }
    if (near !== null && this.armed && speed < 0.25 && !this.keys.size && !this.target) { this.still += dt; if (this.still > 0.45) { this.heading = Math.PI; this.open(near); } } else this.still = 0;
  }

  private animateVisitor(dt: number) {
    const v = this.visitor, speed = Math.hypot(this.vel.x, this.vel.z), amp = Math.min(1, speed / 5), sw = Math.sin(this.walk * 0.9);
    if (this.openI !== null) { this.vel.multiplyScalar(Math.exp(-10 * dt)); let d = Math.PI - this.heading; d = Math.atan2(Math.sin(d), Math.cos(d)); this.heading += d * Math.min(1, dt * 8); }
    // which way the visitor faces on the screen picks the drawing: side, back or front
    const hx = Math.sin(this.heading), hz = Math.cos(this.heading), across = hx * CA - hz * SA, toward = hx * SA + hz * CA;
    const set = Math.abs(across) >= Math.abs(toward) * 0.8 ? this.poses.side : toward < 0 ? this.poses.back : this.poses.front;
    const mat = this.body.material as THREE.MeshLambertMaterial, tex = set[speed > 0.6 ? (sw > 0 ? 1 : 2) : 0];
    if (mat.map !== tex) mat.map = tex;
    this.body.scale.x = set === this.poses.side && across < 0 ? -1 : 1;
    this.body.rotation.z = this.reduce ? 0 : sw * 0.03 * amp;
    v.position.set(this.pos.x, Math.abs(sw) * 0.08 * amp, this.pos.z);
  }

  dispose() {
    this.gone = true;
    cancelAnimationFrame(this.raf);
    this.off.forEach((f) => f());
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      const mat = mesh.material as (THREE.Material & { map?: THREE.Texture }) | undefined;
      if (mat && !Array.isArray(mat)) { mat.map?.dispose(); mat.dispose(); }
    });
    this.rt?.dispose(); this.lens?.dispose();
    NOISE.value?.dispose(); NOISE.value = null;
    this.r.dispose();
    this.r.forceContextLoss();
  }
}

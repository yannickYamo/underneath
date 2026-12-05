/* The museum: a long iron-and-glass hall drawn as a cutaway model, seen from an isometric camera.
   A visitor walks it; five lecterns each hold a book. Stopping at one lifts the book off the lectern,
   turns it to face the viewer and opens it; the page then lays the experience on its two pages. */
import * as THREE from 'three';

export type Palette = Record<'ground' | 'paper' | 'bone' | 'c200' | 'c300' | 'c500' | 'g500' | 'g600' | 'g700' | 'g800' | 'ink' | 'cobalt' | 'cobaltLight', string>;
export type Events = { near(i: number | null): void; open(i: number): void; shown(): void; closed(): void; moved(): void };
export type Rect = { cx: number; cy: number; w: number; h: number };

const HALF_X = 29.25, HALF_Z = 8, WALL_H = 8, VAULT = 5.5, BAY = 4.5;
const EX_X = [18, 9, 0, -9, -18];           // the five exhibits, entrance first
const EX_Z = -4.7, LECT_Z = -2.3, SPOT_Z = -0.7, RING = 1.25;
const PW = 1.2, PH = 1.6, PM = 0.06, BT = 0.04, PT = 0.14; // the book: page, margin, board, page block
const AZ = (31 * Math.PI) / 180, SA = Math.sin(AZ), CA = Math.cos(AZ); // the camera stands a little to the right of the hall's cross axis
const ease = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t));
const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));

export class World {
  private r: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
  private camT = new THREE.Vector3();
  private m: Record<string, THREE.Material> = {};
  private visitor = new THREE.Group();
  private limbs: THREE.Object3D[] = [];
  private scarf!: THREE.Object3D;
  private pos = new THREE.Vector3(24, 0, 1.5);
  private vel = new THREE.Vector3();
  private heading = -Math.PI / 2;
  private walk = 0;
  private target: THREE.Vector3 | null = null;
  private path: THREE.Vector3[] = [];        // the corners still to turn on the way to where the visitor was sent
  private goal: number | null = null;        // an exhibit the visitor was sent to
  private keys = new Set<string>();
  private solids: [number, number, number][] = [];
  private rings: THREE.Mesh[] = [];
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
  private last = 0;
  private dirty = true;
  private budget = 2.3e6;                     // pixels drawn per frame; lowered if this machine cannot keep up
  private slow = 0;
  private count = 0;
  private hasMoved = false;
  private down = false;
  private off: (() => void)[] = [];
  private ray = new THREE.Raycaster();
  private floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private canvas: HTMLCanvasElement; private c: Palette; private ev: Events; private rect: () => Rect | null; private reduce: boolean; private labels: string[];

  constructor(canvas: HTMLCanvasElement, c: Palette, ev: Events, rect: () => Rect | null, reduce: boolean, labels: string[]) {
    this.canvas = canvas; this.c = c; this.ev = ev; this.rect = rect; this.reduce = reduce; this.labels = labels;
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.r.shadowMap.enabled = true;
    this.r.shadowMap.autoUpdate = false;
    this.r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene.background = new THREE.Color(c.ground);
    this.materials();
    this.lights();
    this.hall();
    this.vault();
    this.endWall();
    this.furniture();
    EX_X.forEach((x, i) => this.exhibit(i, x));
    this.makeVisitor();
    this.camT.set(this.pos.x, 0, 0);
    this.listen();
    this.resize();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  /* ---------- building ---------- */

  private materials() {
    const c = this.c, std = (color: string, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0, ...o });
    this.m = {
      stone: std(c.bone), paper: std(c.paper), wall: std(c.paper), concrete: std(c.c200), deep: std(c.c300), base: std(c.c500),
      iron: std(c.g600, { roughness: 0.6, metalness: 0.2 }), dark: std(c.g700), ink: std(c.g800), cobalt: std(c.cobalt, { roughness: 0.6 }),
      glass: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false }), // unlit: a third of the frame otherwise
      shade: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
      line: new THREE.LineBasicMaterial({ color: c.ink, transparent: true, opacity: 0.38 }),
      bar: new THREE.LineBasicMaterial({ color: c.g500, transparent: true, opacity: 0.55 }),
    };
  }

  private lights() {
    this.scene.add(new THREE.HemisphereLight('#ffffff', this.c.c300, 1.15));
    const sun = new THREE.DirectionalLight('#fff6e6', 2.1);
    sun.position.set(14, 34, 20);
    sun.target.position.set(-2, 0, -3);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const s = sun.shadow.camera;
    s.left = -36; s.right = 36; s.top = 22; s.bottom = -22; s.near = 1; s.far = 90;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3;
    this.scene.add(sun, sun.target);
  }

  private box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, edge = false) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true;
    if (edge) mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), this.m.line));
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
      g.fillStyle = c.paper; g.fillRect(0, 0, 256, 256);
      g.fillStyle = c.bone; g.fillRect(0, 0, 128, 128); g.fillRect(128, 128, 128, 128);
      g.strokeStyle = c.c300; g.lineWidth = 2; g.strokeRect(0, 0, 128, 128); g.strokeRect(128, 128, 128, 128); g.strokeRect(128, 0, 128, 128); g.strokeRect(0, 128, 128, 128);
    });
    tile.wrapS = tile.wrapT = THREE.RepeatWrapping; tile.repeat.set(HALF_X / 1.5, (HALF_Z + 3) / 1.5);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(HALF_X * 2, HALF_Z * 2 + 6), new THREE.MeshStandardMaterial({ map: tile, roughness: 0.85 }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, -3); floor.receiveShadow = true;
    this.scene.add(floor);
    const runner = new THREE.Mesh(new THREE.PlaneGeometry(HALF_X * 2 - 6, 2.6), new THREE.MeshStandardMaterial({ color: c.c200, roughness: 0.95 }));
    runner.rotation.x = -Math.PI / 2; runner.position.set(0, 0.012, 2.6); runner.receiveShadow = true;
    this.scene.add(runner);
    // the base the model stands on, cut clean on the two near sides
    this.box(HALF_X * 2 + 1.2, 1.1, HALF_Z * 2 + 7.2, this.m.base, -0.6, -0.56, -3.6, true);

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
      this.box(0.86, 0.26, 0.4, this.m.stone, x, 5.9, -HALF_Z + 0.2);
    }
    this.box(HALF_X * 2, 0.34, 0.5, this.m.stone, 0, WALL_H - 0.17, -HALF_Z + 0.2, true);
    this.box(HALF_X * 2, 0.16, 0.34, this.m.stone, 0, 5.45, -HALF_Z + 0.14);
    // low kerbs where the near walls are cut away
    this.box(HALF_X * 2, 0.32, 0.4, this.m.concrete, 0, 0.16, HALF_Z + 0.2, true);
    this.box(0.4, 0.32, HALF_Z * 2 + 0.8, this.m.concrete, HALF_X + 0.2, 0.16, 0, true);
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
    const face = new THREE.Mesh(new THREE.CircleGeometry(CR, 64), new THREE.MeshStandardMaterial({ color: this.c.bone, transparent: true, opacity: 0.55, roughness: 0.3 }));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(CR, 0.13, 10, 72), this.m.iron); ring.castShadow = true;
    const inner = new THREE.Mesh(new THREE.TorusGeometry(CR * 0.78, 0.035, 8, 72), this.m.iron);
    clock.add(face, ring, inner);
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
    this.hands[0].rotation.z = -(h / 12) * Math.PI * 2;
    this.hands[1].rotation.z = -(m / 60) * Math.PI * 2;
  }

  private furniture() {
    // benches along the runner, and four solids on pedestals on the near side
    for (const x of [22.5, 13.5, 4.5, -4.5, -13.5, -22.5]) {
      this.box(2.6, 0.14, 0.8, this.m.dark, x, 0.52, 5.2, true);
      this.box(0.14, 0.45, 0.7, this.m.iron, x - 1.05, 0.225, 5.2); this.box(0.14, 0.45, 0.7, this.m.iron, x + 1.05, 0.225, 5.2);
      this.solids.push([x - 0.8, 5.2, 0.6], [x, 5.2, 0.6], [x + 0.8, 5.2, 0.6]);
    }
    const geos = [new THREE.IcosahedronGeometry(0.72, 0), new THREE.TorusKnotGeometry(0.46, 0.15, 90, 12, 2, 3), new THREE.OctahedronGeometry(0.8, 0), new THREE.DodecahedronGeometry(0.72, 0)];
    [18, 9, -9, -18].forEach((x, i) => {
      this.box(1.1, 1.2, 1.1, this.m.stone, x + 4.5 * (i < 2 ? -1 : 1) * 0 + 0, 0.6, 6.9, true);
      const s = new THREE.Mesh(geos[i], this.m.stone); s.position.set(x, 2.05, 6.9); s.castShadow = true;
      if (i !== 1) s.add(new THREE.LineSegments(new THREE.EdgesGeometry(geos[i]), this.m.line));
      this.scene.add(s); this.solids.push([x, 6.9, 0.85]);
      if (!this.reduce) this.anim.push((t) => { s.rotation.y = t * 0.25 + i; });
    });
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
      const bowl = add(new THREE.Mesh(pg, new THREE.MeshStandardMaterial({ color: this.c.bone, side: THREE.DoubleSide, roughness: 0.9 })));
      bowl.add(new THREE.LineSegments(new THREE.WireframeGeometry(pg), new THREE.LineBasicMaterial({ color: this.c.g500, transparent: true, opacity: 0.5 })));
      const ball = add(new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 14), this.m.cobalt));
      const set = (t: number) => { const u = (t * 0.22) % 1, k = Math.exp(-3.2 * u), x = 0.9 * k * Math.cos(u * 9), z = 0.9 * k * Math.sin(u * 9); ball.position.set(x, f(x, z) + 0.28, z); };
      set(0.6); if (!this.reduce) this.anim.push(set);
    }
  }

  private exhibit(i: number, x: number) {
    const c = this.c;
    // plinth, numbered on its face, the machine's sculpture on top
    const pl = this.box(2.6, 1.1, 2.2, this.m.stone, x, 0.55, EX_Z, true);
    const num = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.1), new THREE.MeshStandardMaterial({ transparent: true, roughness: 0.9, map: this.tex(520, 220, (g) => {
      g.fillStyle = c.g700; g.font = '500 96px "Fragment Mono", ui-monospace, monospace'; g.textBaseline = 'middle'; g.fillText(String(i + 1).padStart(2, '0'), 34, 116);
      g.fillStyle = c.g500; g.font = '400 46px "Host Grotesk", system-ui, sans-serif'; g.fillText(this.labels[i], 190, 120);
    }) }));
    num.position.set(0, 0, 1.101); pl.add(num);
    const em = new THREE.Group(); em.position.set(x, 1.1, EX_Z); this.scene.add(em); this.emblem(i, em);
    this.solids.push([x - 0.7, EX_Z, 1.25], [x + 0.7, EX_Z, 1.25]);
    // lectern
    this.box(0.9, 0.08, 0.7, this.m.dark, x, 0.04, LECT_Z);
    this.box(0.14, 1.05, 0.14, this.m.iron, x, 0.56, LECT_Z);
    const top = this.box(2.0, 0.07, 1.95, this.m.dark, x, 1.16, LECT_Z, true); top.rotation.x = Math.PI / 2 - 1.08;
    this.solids.push([x, LECT_Z, 0.95]);
    // the ring to stand in
    const ring = new THREE.Mesh(new THREE.RingGeometry(RING - 0.07, RING, 64), new THREE.MeshBasicMaterial({ color: c.c500 }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(x, 0.02, SPOT_Z); this.scene.add(ring); this.rings.push(ring);
    // the book
    const g = new THREE.Group(), hinge = new THREE.Group(), parts: THREE.Mesh[] = [];
    const part = (geo: THREE.BufferGeometry, mat: THREE.Material, to: THREE.Object3D, px: number, pz: number) => { const mesh = new THREE.Mesh(geo, mat); mesh.position.set(px, 0, pz); mesh.castShadow = true; to.add(mesh); parts.push(mesh); return mesh; };
    const board = new THREE.BoxGeometry(PW + PM, PH + 2 * PM, BT), block = new THREE.BoxGeometry(PW, PH, PT / 2);
    part(board, this.m.ink, g, (PW + PM) / 2, 0); part(block, this.m.paper, g, PW / 2, BT / 2 + PT / 4);
    part(board, this.m.ink, hinge, -(PW + PM) / 2, 0); part(block, this.m.paper, hinge, -PW / 2, BT / 2 + PT / 4);
    const cover = new THREE.Mesh(new THREE.PlaneGeometry(PW + PM, PH + 2 * PM), new THREE.MeshStandardMaterial({ roughness: 0.8, map: this.tex(378, 516, (q) => {
      q.fillStyle = c.g800; q.fillRect(0, 0, 378, 516);
      q.strokeStyle = c.c500; q.lineWidth = 2; q.strokeRect(26, 26, 326, 464);
      q.fillStyle = c.bone; q.font = '500 120px "Fragment Mono", ui-monospace, monospace'; q.fillText(String(i + 1).padStart(2, '0'), 52, 170);
      q.font = '400 40px "Host Grotesk", system-ui, sans-serif'; q.fillText(this.labels[i], 54, 436);
      q.fillStyle = c.cobalt; q.fillRect(54, 214, 96, 8);
    }) }));
    cover.rotation.y = Math.PI; cover.position.set(-(PW + PM) / 2, 0, -BT / 2 - 0.002); hinge.add(cover);
    const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.5, 0.012), this.m.cobalt); ribbon.position.set(PW * 0.72, -PH / 2 - 0.16, BT / 2 + PT / 2); g.add(ribbon); this.ribbons.push(ribbon);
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

  private setHinge(i: number, k: number) { const h = this.books[i].hinge; h.rotation.y = Math.PI * (1 - k); h.position.z = (BT + PT) * (1 - k); }

  private makeVisitor() {
    const v = this.visitor, add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, to: THREE.Object3D = v) => { const mesh = new THREE.Mesh(geo, mat); mesh.position.set(x, y, z); mesh.castShadow = true; to.add(mesh); return mesh; };
    const limb = (x: number, y: number, len: number, w: number, mat: THREE.Material) => { const p = new THREE.Group(); p.position.set(x, y, 0); add(new THREE.BoxGeometry(w, len, w), mat, 0, -len / 2, 0, p); v.add(p); this.limbs.push(p); };
    limb(-0.11, 0.78, 0.78, 0.15, this.m.ink); limb(0.11, 0.78, 0.78, 0.15, this.m.ink);
    limb(-0.33, 1.42, 0.62, 0.11, this.m.dark); limb(0.33, 1.42, 0.62, 0.11, this.m.dark);
    add(new THREE.CylinderGeometry(0.2, 0.34, 0.86, 14), this.m.dark, 0, 1.12, 0);                        // the coat
    add(new THREE.SphereGeometry(0.2, 20, 16), this.m.stone, 0, 1.78, 0);                                  // the head
    add(new THREE.SphereGeometry(0.215, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.42), this.m.ink, 0, 1.8, 0); // the hair
    const sc = add(new THREE.TorusGeometry(0.19, 0.075, 10, 24), this.m.cobalt, 0, 1.56, 0); sc.rotation.x = Math.PI / 2;
    const tail = new THREE.Group(); tail.position.set(0.1, 1.54, -0.2); add(new THREE.BoxGeometry(0.13, 0.5, 0.045), this.m.cobalt, 0, -0.25, 0, tail); v.add(tail); this.scarf = tail;
    v.scale.setScalar(1.12); v.position.copy(this.pos); v.rotation.y = this.heading;
    this.scene.add(v);
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.27, 32), new THREE.MeshBasicMaterial({ color: this.c.cobalt, transparent: true, opacity: 0 }));
    this.marker.rotation.x = -Math.PI / 2; this.marker.position.y = 0.03; this.scene.add(this.marker);
  }

  /* ---------- input ---------- */

  private listen() {
    const on = <K extends keyof WindowEventMap>(t: EventTarget, k: K | string, f: (e: never) => void, o?: AddEventListenerOptions) => { t.addEventListener(k, f as EventListener, o); this.off.push(() => t.removeEventListener(k, f as EventListener, o)); };
    const KEYS: Record<string, string> = { ArrowUp: 'u', ArrowDown: 'd', ArrowLeft: 'l', ArrowRight: 'r', w: 'u', s: 'd', a: 'l', d: 'r', W: 'u', S: 'd', A: 'l', D: 'r' };
    on(window, 'keydown', (e: KeyboardEvent) => {
      if (this.openI !== null || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = KEYS[e.key];
      if (k) { this.keys.add(k); this.target = null; this.goal = null; e.preventDefault(); }
      else if ((e.key === 'Enter' || e.key === ' ') && this.nearI !== null && !(e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement)) { e.preventDefault(); this.open(this.nearI); }
    });
    on(window, 'keyup', (e: KeyboardEvent) => { const k = KEYS[e.key]; if (k) this.keys.delete(k); });
    on(window, 'blur', () => this.keys.clear());
    on(window, 'resize', () => this.resize());
    const aim = (e: PointerEvent, first: boolean) => {
      if (this.openI !== null) return;
      const b = this.canvas.getBoundingClientRect();
      this.ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1), this.cam);
      if (first) { const h = this.ray.intersectObjects(this.hits)[0]; if (h) { this.goTo(h.object.userData.i as number); return; } }
      const p = new THREE.Vector3();
      if (!this.ray.ray.intersectPlane(this.floorPlane, p)) return;
      p.x = Math.max(-HALF_X + 1, Math.min(HALF_X - 1, p.x)); p.z = Math.max(-HALF_Z + 0.9, Math.min(HALF_Z - 0.7, p.z));
      this.walkTo(p); this.goal = null; this.marker.position.set(p.x, 0.03, p.z); (this.marker.material as THREE.Material).opacity = 0.9;
    };
    on(this.canvas, 'pointerdown', (e: PointerEvent) => { this.down = true; this.canvas.setPointerCapture(e.pointerId); aim(e, true); });
    on(this.canvas, 'pointermove', (e: PointerEvent) => { if (this.down && this.goal === null) aim(e, false); });
    on(this.canvas, 'pointerup', () => { this.down = false; });
    on(this.canvas, 'pointercancel', () => { this.down = false; });
  }

  /** send the visitor to stand in front of exhibit i; the book opens when they arrive */
  goTo(i: number) {
    if (this.openI !== null) return;
    const spot = new THREE.Vector3(EX_X[i], 0, SPOT_Z);
    this.goal = i; this.armed = true; this.keys.clear();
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
    if (this.clear(this.pos.x, this.pos.z, to.x, to.z)) return;
    const G = 0.4, NX = Math.ceil((HALF_X * 2) / G), NZ = Math.ceil((HALF_Z * 2) / G);
    const cx = (i: number) => -HALF_X + (i + 0.5) * G, cz = (j: number) => -HALF_Z + (j + 0.5) * G;
    const open = (i: number, j: number) => i >= 0 && j >= 0 && i < NX && j < NZ && this.free(cx(i), cz(j), 0.1);
    const cell = (x: number, z: number) => { // the nearest open cell
      const i0 = Math.floor((x + HALF_X) / G), j0 = Math.floor((z + HALF_Z) / G); let best = -1, bd = Infinity;
      for (let i = i0 - 6; i <= i0 + 6; i++) for (let j = j0 - 6; j <= j0 + 6; j++) if (open(i, j)) { const d = Math.hypot(cx(i) - x, cz(j) - z); if (d < bd) { bd = d; best = i + j * NX; } }
      return best;
    };
    const a = cell(this.pos.x, this.pos.z), b = cell(to.x, to.z);
    if (a < 0 || b < 0) return;
    // breadth-first from the far end, so each cell knows its next step towards it
    const next = new Int32Array(NX * NZ).fill(-1), q = [b]; next[b] = b;
    for (let h = 0; h < q.length && next[a] < 0; h++) {
      const c = q[h], i = c % NX, j = (c - i) / NX;
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue;
        const n = i + di + (j + dj) * NX;
        if (!open(i + di, j + dj) || next[n] >= 0 || (di && dj && !(open(i + di, j) && open(i, j + dj)))) continue;
        next[n] = c; q.push(n);
      }
    }
    if (next[a] < 0) return;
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

  close() { if (this.openI === null) return; this.dir = -1; this.armed = false; if (this.reduce) this.o = 0; this.dirty = true; }

  private resize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight, asp = w / h;
    const H = Math.max(27, 16 / asp);
    this.cam.left = (-H * asp) / 2; this.cam.right = (H * asp) / 2; this.cam.top = H / 2; this.cam.bottom = -H / 2;
    this.cam.updateProjectionMatrix();
    this.r.setPixelRatio(Math.min(window.devicePixelRatio, 1.75, Math.sqrt(this.budget / (w * h))));
    this.r.setSize(w, h, false);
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
    // a machine that stays under 38 frames a second draws fewer pixels
    if (++this.count > 30) { if (raw > 26) this.slow++; if (this.count === 70) { if (this.slow > 30 && this.budget > 0.9e6) { this.budget *= 0.72; this.resize(); } this.count = 30; this.slow = 0; } }
    if (this.openI === null) this.step(dt);
    this.animateVisitor(dt, t);
    for (const f of this.anim) f(t);
    this.setClock();
    // the camera follows, a little ahead of the hall's middle line
    const half = (this.cam.right - this.cam.left) / 2, reach = Math.max(0, HALF_X + 2 - half * 0.72);
    const tx = Math.max(-reach, Math.min(reach, this.pos.x)), tz = this.pos.z * 0.35 - 1.2;
    const k = this.reduce ? 60 : 3.2;
    this.camT.set(damp(this.camT.x, tx, k, dt), 0, damp(this.camT.z, tz, k, dt));
    const zoomTo = 1 + 0.12 * ease(this.o);
    if (this.cam.zoom !== zoomTo) { this.cam.zoom = zoomTo; this.cam.updateProjectionMatrix(); }
    this.cam.position.set(this.camT.x + 85 * SA, 6.3 + 43.3, this.camT.z + 85 * CA);
    this.cam.lookAt(this.camT.x, 6.3, this.camT.z);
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
    this.rings.forEach((r, i) => (r.material as THREE.MeshBasicMaterial).color.set(i === this.nearI ? this.c.cobalt : this.c.c500));
    const mm = this.marker.material as THREE.Material; if (mm.opacity > 0) mm.opacity = Math.max(0, mm.opacity - dt * (this.target ? 0.4 : 3));
    // shadows are redrawn every frame only while something large moves
    if (this.vel.lengthSq() > 0.002 || this.openI !== null || this.count % 3 === 0) this.r.shadowMap.needsUpdate = true;
    this.r.render(this.scene, this.cam);
  };

  /** lift the open book off its lectern and lay it exactly under the page's two pages */
  private placeBook() {
    if (this.openI === null) return;
    const b = this.books[this.openI], k = ease(this.o), vw = this.canvas.clientWidth, vh = this.canvas.clientHeight;
    const upp = (this.cam.top - this.cam.bottom) / this.cam.zoom / vh;
    const live = this.rect(); this.laid = `${live?.cx},${live?.cy},${live?.w},${live?.h}`;
    const rc = live ?? { cx: vw / 2, cy: vh / 2, w: Math.min(vw - 48, 1320), h: Math.min(vh - 96, 860) };
    const right = new THREE.Vector3().setFromMatrixColumn(this.cam.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(this.cam.matrixWorld, 1), back = new THREE.Vector3().setFromMatrixColumn(this.cam.matrixWorld, 2);
    const p1 = this.cam.position.clone().addScaledVector(back, -30).addScaledVector(right, (rc.cx - vw / 2) * upp).addScaledVector(up, -(rc.cy - vh / 2) * upp);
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
      if (want.length() < Math.max(0.15, Math.hypot(this.vel.x, this.vel.z) * dt * 1.5)) { this.pos.x = this.target.x; this.pos.z = this.target.z; this.vel.set(0, 0, 0); this.target = null; want.set(0, 0, 0); if (this.goal !== null) { const g = this.goal; this.goal = null; this.heading = Math.PI; this.open(g); return; } }
    }
    const moving = want.lengthSq() > 0;
    if (moving) {
      const slow = this.target && !this.path.length && !this.keys.size ? Math.min(1, want.length() / 1.2 + 0.25) : 1;
      want.normalize().multiplyScalar(6.4 * slow);
      if (!this.hasMoved) { this.hasMoved = true; this.ev.moved(); }
    }
    this.vel.x = damp(this.vel.x, want.x, 12, dt); this.vel.z = damp(this.vel.z, want.z, 12, dt);
    this.pos.addScaledVector(this.vel, dt);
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

  private animateVisitor(dt: number, t: number) {
    const v = this.visitor, speed = Math.hypot(this.vel.x, this.vel.z), amp = Math.min(1, speed / 5) * 0.75, sw = Math.sin(this.walk * 2.2);
    if (this.openI !== null) { this.vel.multiplyScalar(Math.exp(-10 * dt)); let d = Math.PI - this.heading; d = Math.atan2(Math.sin(d), Math.cos(d)); this.heading += d * Math.min(1, dt * 8); }
    v.position.set(this.pos.x, Math.abs(Math.sin(this.walk * 2.2)) * 0.07 * amp, this.pos.z);
    v.rotation.y = this.heading;
    this.limbs[0].rotation.x = sw * amp; this.limbs[1].rotation.x = -sw * amp;
    this.limbs[2].rotation.x = -sw * amp * 0.8; this.limbs[3].rotation.x = sw * amp * 0.8;
    this.scarf.rotation.x = -0.25 - amp * 0.9 + (this.reduce ? 0 : Math.sin(t * 2.4) * 0.06);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.off.forEach((f) => f());
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      const mat = mesh.material as (THREE.Material & { map?: THREE.Texture }) | undefined;
      if (mat && !Array.isArray(mat)) { mat.map?.dispose(); mat.dispose(); }
    });
    this.r.dispose();
    this.r.forceContextLoss();
  }
}

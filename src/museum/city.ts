/* What lies round the hall, laid out on the same page and printed fainter: a formal garden with a basin
   in front, a street at the door, and a row of Paris buildings behind. Everything folds up off the page
   as the visitor comes level with it. */
import * as THREE from 'three';
import { boat, chair, facade, person, rng, roof, tree, type Ink, type Person } from './paper';

export type Kit = {
  scene: THREE.Scene; m: Record<string, THREE.Material>; k: Ink; c: Record<string, string>; reduce: boolean; iron: string;
  box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, edge?: boolean): THREE.Mesh;
  card(cv: HTMLCanvasElement, w: number, h: number, x: number, y: number, z: number, turn?: number): { g: THREE.Group; mesh: THREE.Mesh };
  pop(o: THREE.Object3D, x: number, how: 'fold' | 'rise', reach?: number): void;
  paper<T extends THREE.Material>(mat: T, tooth?: boolean): T;
  anim: ((t: number) => void)[];
};

const G = -1.1; // the page the hall stands on

export function city(w: Kit) {
  const { m, k, c, scene } = w, r = rng(31);
  const flat = (wd: number, dp: number, mat: THREE.Material, x: number, z: number, y = 0) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(wd, dp), mat); p.rotation.x = -Math.PI / 2; p.position.set(x, G + y, z); p.receiveShadow = true; scene.add(p); return p; };
  const solid = (geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], x: number, y: number, z: number) => { const s = new THREE.Mesh(geo, mat); s.position.set(x, G + y, z); scene.add(s); return s; };
  const shade: [number, number, number][] = [];
  const stand = (cv: HTMLCanvasElement, cw: number, ch: number, x: number, z: number, reach = 30, y = 0) => { const s = w.card(cv, cw, ch, x, G + y, z); s.mesh.castShadow = false; w.pop(s.mesh, x, 'fold', reach); if (!y) shade.push([x, z, cw * 0.36]); return s; };

  /* the page itself, then the streets printed on it */
  flat(300, 260, m.cream, 0, 0, -0.03);
  flat(8, 240, m.road, 37.7, 0, 0.004); flat(240, 7, m.road, 0, -21.5, 0.008); flat(7, 240, m.road, -37, 0, 0.006);
  w.box(3.3, 0.1, 240, m.concrete, 31.9, G + 0.05, 0); w.box(2.6, 0.1, 240, m.concrete, 43, G + 0.05, 0);
  w.box(61, 0.1, 2.6, m.concrete, -0.4, G + 0.05, -16.6); w.box(240, 0.1, 2.4, m.concrete, 0, G + 0.05, -26.2);
  for (let i = 0; i < 6; i++) flat(0.75, 3.4, m.cream, 34.4 + i * 1.3, 0.4, 0.012);                    // the crossing at the door
  for (let z = -100; z < 100; z += 5) if (Math.abs(z - 0.4) > 4 && Math.abs(z + 21.5) > 5) flat(0.16, 1.8, m.cream, 37.7, z, 0.012);
  for (let x = -100; x < 100; x += 5) if (Math.abs(x - 37.7) > 5 && Math.abs(x + 37) > 5) flat(1.8, 0.16, m.cream, x, -21.5, 0.014);
  for (let i = 0; i < 3; i++) { const h = 0.8 - 0.3 * i; w.box(0.8, h, 9, m.cream, 29.7 + 0.8 * i, G + h / 2, 0.4, true); } // steps down to the street

  /* the buildings: stone fronts, long balconies, zinc roofs, chimney pots */
  const fronts = [k.cream, c.bone, c.paper].map((wall, i) => { const t = new THREE.CanvasTexture(facade(i, k, wall)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return w.paper(new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 })); });
  const rt = new THREE.CanvasTexture(roof(k)); rt.colorSpace = THREE.SRGBColorSpace; rt.wrapS = THREE.RepeatWrapping; rt.repeat.set(4, 1);
  const slope = w.paper(new THREE.MeshStandardMaterial({ map: rt, roughness: 0.95 }));
  const building = (x: number, z: number, wx: number, wz: number, h: number, style: number) => {
    const g = new THREE.Group(); g.position.set(x, G, z);
    const body = new THREE.BoxGeometry(wx, h, wz); body.translate(0, h / 2, 0);
    const f = fronts[style % 3]; g.add(new THREE.Mesh(body, [f, f, m.zinc, m.zinc, f, f]));
    const top = new THREE.CylinderGeometry(0.8, 1, 2.3, 4, 1); top.rotateY(Math.PI / 4); top.scale((wx * 1.02) / Math.SQRT2, 1, (wz * 1.02) / Math.SQRT2); top.translate(0, h + 1.15, 0);
    g.add(new THREE.Mesh(top, [slope, m.zinc, m.zinc]));
    for (const dx of [-0.3, 0.26]) { const ch = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.5, 1.1), m.terra); ch.position.set(dx * wx, h + 2.9, (r() - 0.5) * wz * 0.4); g.add(ch); }
    scene.add(g); w.pop(g, x, 'rise', 40);
  };
  for (let i = -7; i <= 7; i++) building(i * 11.4 + (i > 3 ? 2 : 0), -32.4, 10.7, 10, 9.4 + r() * 2.6, i + 7);
  for (const z of [-15.5, -4, 7.5, 19]) building(-46, z, 10, 10.9, 9.4 + r() * 2.4, Math.floor(r() * 3));

  /* the garden: an eight-sided basin with toy boats, lawns edged with flowers, statues, chairs, clipped trees */
  const BX = 4, BZ = 17.5;
  const oct = (rad: number, h: number, mat: THREE.Material, y: number) => { const o = solid(new THREE.CylinderGeometry(rad, rad, h, 8), mat, BX, y + h / 2, BZ); o.rotation.y = Math.PI / 8; o.receiveShadow = true; return o; };
  oct(5.7, 0.3, m.cream, 0); oct(5.1, 0.06, m.teal, 0.27);
  solid(new THREE.CylinderGeometry(0.5, 0.7, 0.7, 12), m.cream, BX, 0.6, BZ); solid(new THREE.ConeGeometry(0.22, 1.3, 8), m.cream, BX, 1.6, BZ);
  [k.terra, k.ochre, k.cream, k.rose, k.night].forEach((col, i) => {
    const s = w.card(boat(col, k), 0.95, 0.95, BX, G + 0.3, BZ); s.mesh.castShadow = false;
    const a0 = i * 1.26, rad = 1.5 + (i % 3) * 1.05, sp = (0.1 + 0.03 * i) * (i % 2 ? -1 : 1);
    const set = (t: number) => { const a = a0 + t * sp; s.g.position.set(BX + rad * Math.cos(a), G + 0.3, BZ + rad * 0.9 * Math.sin(a)); s.mesh.scale.x = Math.sin(a) * sp > 0 ? -1 : 1; s.mesh.rotation.z = 0.05 * Math.sin(t * 1.3 + i); };
    set(0); if (!w.reduce) w.anim.push(set);
  });
  const lawn = (x0: number, x1: number, z0: number, z1: number) => {
    const s = new THREE.Shape(), rr = 1.6; s.moveTo(x0 + rr, z0); s.lineTo(x1 - rr, z0); s.quadraticCurveTo(x1, z0, x1, z0 + rr); s.lineTo(x1, z1 - rr); s.quadraticCurveTo(x1, z1, x1 - rr, z1); s.lineTo(x0 + rr, z1); s.quadraticCurveTo(x0, z1, x0, z1 - rr); s.lineTo(x0, z0 + rr); s.quadraticCurveTo(x0, z0, x0 + rr, z0);
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(s), m.sage); mesh.rotation.x = Math.PI / 2; mesh.position.y = G + 0.01; mesh.receiveShadow = true; (mesh.material as THREE.Material).side = THREE.DoubleSide; scene.add(mesh);
    const beds = [m.terra, m.rose, m.ochre];
    for (let x = x0 + 2.2; x < x1 - 1.6; x += 2.1) for (const z of [z0 + 0.9, z1 - 0.9]) solid(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 9), beds[Math.floor(r() * 3)], x, 0.07, z);
  };
  lawn(-32, -4.5, 10.4, 15); lawn(-32, -4.5, 20, 26); lawn(12.5, 29, 10.4, 15); lawn(12.5, 29, 20, 26);
  const kiosk = new THREE.Group(); kiosk.position.set(-19, G, 17.5);
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 2.3, 8), m.iron); drum.position.y = 1.15; const cap = new THREE.Mesh(new THREE.ConeGeometry(2.4, 1.2, 8), m.teal); cap.position.y = 2.9;
  kiosk.add(drum, cap); scene.add(kiosk); w.pop(kiosk, -19, 'rise', 30);

  const skin = [c.skin1, c.skin2, c.skin3, c.skin4], hair = [c.hair1, c.hair2, c.hair3, c.hair4], coat = [k.terra, k.teal, k.ochre, k.night, k.sage, k.rose, k.bark], legs = [k.night, k.bark, c.g700, k.teal];
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const walker = (view: Person['view'], p: Partial<Person> = {}) => person({ view, coat: pick(coat), legs: pick(legs), skin: pick(skin), hair: pick(hair), style: Math.floor(r() * 5), print: pick([undefined, undefined, 'stripe', 'dot', 'check'] as const), ...p }, k, Math.floor(r() * 9999));
  const stone = person({ view: 'front', coat: k.cream, legs: k.cream, skin: k.cream, hair: k.kraft, style: 3, dress: true }, k, 3);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.5, x = BX + 8.3 * Math.cos(a), z = BZ + 7.3 * Math.sin(a); if (z < 10.4) continue; const ped = w.box(0.9, 1.1, 0.9, m.cream, x, G + 0.55, z, true); ped.castShadow = false; w.pop(ped, x, 'rise', 30); stand(stone, 1.15, 2.3, x, z, 30, 1.1); }
  const seat = chair(k, w.iron);
  for (let i = 0; i < 11; i++) { const a = (i / 11) * Math.PI * 2 + 0.2, d = 6.3 + r() * 0.9, x = BX + d * Math.cos(a), z = BZ + d * 0.92 * Math.sin(a); if (z < 10) continue; const s = stand(seat, 0.72, 0.88, x, z); if (r() < 0.5) s.mesh.scale.x = -1; }
  ([[0.2, 10.6, 'side'], [9.4, 11.2, 'front'], [-2.4, 16.2, 'side', { small: true }], [-3.4, 16.9, 'back'], [10.6, 17.4, 'side', { small: true, hat: k.terra, pom: true }], [9.6, 23.4, 'front', { book: true }], [-8, 17.6, 'side', { bag: k.ochre }], [20, 17.4, 'back', { hat: k.ochre, brim: true }], [-13, 17, 'side', { dress: true, style: 2 }], [33, 6.5, 'side', { scarf: k.terra }], [32.4, -6, 'front', { bag: k.teal }], [44, 3, 'side', { hat: k.night, brim: true }], [33.2, -17.2, 'side', { pack: k.ochre }]] as [number, number, Person['view'], Partial<Person>?][])
    .forEach(([x, z, view, p]) => { const s = stand(walker(view, p), 1.45, 2.9, x, z, 30, x > 30 || z < -15 ? 0.1 : 0); if (r() < 0.5) s.mesh.scale.x = -1; });
  const trees = [0, 1, 2, 3].map((i) => tree(k, 300 + i, i % 2 === 1));
  for (let x = -44; x <= 30; x += 5.6) for (const z of [30, 35]) stand(trees[Math.floor(r() * 4)], 3.4, 4.25, x + (z > 32 ? 2.8 : 0), z, 34);
  for (let z = -13; z <= 44; z += 6.4) stand(trees[Math.floor(r() * 4)], 3.4, 4.25, 46.5, z, 40);
  for (const [x, z] of [[-33.5, 14], [-33.5, 22], [31.5, 17.5], [31.5, 26]]) stand(trees[Math.floor(r() * 4)], 3, 3.75, x, z, 34);

  /* the street's own things: lamps, a poster column, cars that keep driving */
  const lamp = (x: number, z: number) => {
    const g = new THREE.Group(); g.position.set(x, G, z);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 3.3, 8), m.iron); post.position.y = 1.65;
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.46, 0.34), m.ochre); glass.position.y = 3.5; const hat = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.26, 4), m.iron); hat.position.y = 3.86; hat.rotation.y = Math.PI / 4;
    g.add(post, glass, hat); scene.add(g); w.pop(g, x, 'rise', 32);
  };
  for (let z = -12; z <= 40; z += 8.6) { lamp(33.2, z); lamp(42.2, z + 4.3); }
  for (let x = -24; x <= 70; x += 9.4) lamp(x, -17.6);
  for (const [x, z] of [[-4, 9.7], [12, 9.7], [-4, 27.5], [12, 27.5]]) lamp(x, z);
  const col = new THREE.Group(); col.position.set(32.3, G, 6.2);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 2.5, 14), m.cream); shaft.position.y = 1.35; const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.72, 0.4, 14), m.iron); foot.position.y = 0.2;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.9, 14), m.terra); band.position.y = 1.5; const dome = new THREE.Mesh(new THREE.SphereGeometry(0.74, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), m.iron); dome.position.y = 2.6; dome.scale.y = 0.8;
  col.add(shaft, foot, band, dome); scene.add(col); w.pop(col, 32.3, 'rise', 32);
  const wheel = new THREE.CylinderGeometry(0.3, 0.3, 1.74, 10); wheel.rotateZ(Math.PI / 2);
  ([[35.8, -1, m.terra, 0], [35.8, -1, m.cream, 37], [35.8, -1, m.sage, 71], [39.6, 1, m.ochre, 12], [39.6, 1, m.teal, 55], [39.6, 1, m.night, 92]] as [number, number, THREE.Material, number][]).forEach(([x, dir, paint, off], i) => {
    const g = new THREE.Group(), bus = i === 2, len = bus ? 5.4 : 3.1;
    const shell = new THREE.Mesh(new THREE.BoxGeometry(1.6, bus ? 1.5 : 0.62, len), paint); shell.position.y = bus ? 1.1 : 0.62;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.44, bus ? 0.5 : 0.52, bus ? len - 0.5 : 1.6), bus ? m.cream : m.zinc); cab.position.set(0, bus ? 1.3 : 1.18, bus ? 0 : -0.15 * dir);
    if (bus) cab.scale.x = 1.13;
    g.add(shell, cab); for (const z of [-len * 0.3, len * 0.3]) { const wh = new THREE.Mesh(wheel, m.ink); wh.position.set(0, 0.3, z); g.add(wh); }
    scene.add(g);
    const set = (t: number) => { const u = (((off + t * (bus ? 2.2 : 3.4)) % 124) + 124) % 124; g.position.set(x, G + 0.01 + (w.reduce ? 0 : 0.015 * Math.sin(t * 9 + i)), dir * (u - 62)); };
    set(0); if (!w.reduce) w.anim.push(set);
  });

  /* a soft print of shadow under whatever stands on the page */
  const blobs = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 18), new THREE.MeshBasicMaterial({ color: k.bark, transparent: true, opacity: 0.13, depthWrite: false }), shade.length), q = new THREE.Object3D();
  shade.forEach(([x, z, rad], i) => { q.position.set(x - rad * 0.5, G + 0.02, z - rad * 0.35); q.rotation.x = -Math.PI / 2; q.scale.set(rad * 1.7, rad * 0.8, 1); q.updateMatrix(); blobs.setMatrixAt(i, q.matrix); });
  scene.add(blobs);
}

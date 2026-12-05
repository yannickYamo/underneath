/* What the hall is decorated with, drawn as printed card: visitors, paintings, trees and banners.
   Each is drawn once on a canvas, then given the pale edge a blade leaves when card is cut. */

export type Ink = Record<'zinc' | 'cream' | 'kraft' | 'bark' | 'terra' | 'ochre' | 'sage' | 'teal' | 'rose' | 'night' | 'ink', string>;

export const rng = (s: number) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const sheet = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const TAU = Math.PI * 2;
type G = CanvasRenderingContext2D;
const disc = (g: G, x: number, y: number, r: number, ry = r) => { g.beginPath(); g.ellipse(x, y, r, ry, 0, 0, TAU); g.fill(); };
const pill = (g: G, x: number, y: number, w: number, h: number, r: number) => { g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };

/** the tooth of the paper: pale and dark flecks, only where ink already lies */
function fleck(g: G, w: number, h: number, rnd: () => number, n = (w * h) / 26) {
  g.save(); g.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < n; i++) { g.fillStyle = rnd() < 0.5 ? 'rgba(255,248,230,0.13)' : 'rgba(70,45,20,0.09)'; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2.2, 1 + rnd() * 1.4); }
  g.restore();
}

/** draw a shape, then print a thin line round it and leave the pale rim of cut card */
const SS = 2; // every cut-out is drawn at twice its nominal size: sharp close up and on fine screens
export function cut(w: number, h: number, seed: number, draw: (g: G, rnd: () => number) => void, edge = 4, line = '') {
  const W = w * SS, H = h * SS, a = sheet(W, H), ga = a.getContext('2d')!, rnd = rng(seed);
  ga.scale(SS, SS); draw(ga, rnd); fleck(ga, w, h, rnd);
  const ring = (r: number, col: string) => { const t = sheet(W, H), q = t.getContext('2d')!; for (let k = 0; k < 12; k++) q.drawImage(a, Math.cos((k / 12) * TAU) * r * SS, Math.sin((k / 12) * TAU) * r * SS); q.globalCompositeOperation = 'source-in'; q.fillStyle = col; q.fillRect(0, 0, W, H); return t; };
  const out = sheet(W, H), g = out.getContext('2d')!;
  g.drawImage(ring(edge + (line ? 1.5 : 0), '#fbf5e6'), 0, 0);
  if (line) g.drawImage(ring(1.5, line), 0, 0);
  g.drawImage(a, 0, 0);
  return out;
}

export type Person = {
  view: 'back' | 'side' | 'front' | 'sit'; coat: string; legs: string; skin: string; hair: string;
  style?: number;            // 0 cropped, 1 bob, 2 long, 3 bun, 4 curls, 5 thin on top
  stride?: 0 | 1 | 2;        // standing, or one of the two steps of a walk
  hat?: string; brim?: boolean; pom?: boolean; scarf?: string; bag?: string; pack?: string; balloon?: string; hold?: boolean; book?: boolean;
  small?: boolean; dress?: boolean; belt?: boolean; print?: 'stripe' | 'dot' | 'check'; glasses?: boolean; beard?: boolean;
};

/** a visitor, drawn at 240 × 480 with the feet at the bottom middle; a side view faces right */
export function person(p: Person, k: Ink, seed: number) {
  return cut(240, 480, seed, (g) => {
    const s = (p.small ? 0.66 : 1) * 1.5, side = p.view === 'side', sit = p.view === 'sit', back = p.view === 'back', st = p.stride ?? 0, hs = p.style ?? 0;
    const shade = (f: () => void, a = 0.14) => { g.fillStyle = `rgba(20,14,10,${a})`; f(); };
    const poly = (pts: number[]) => { g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.closePath(); g.fill(); };
    const line = (pts: number[], w: number, col: string) => { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.stroke(); };
    const dark = 'rgba(20,14,10,0.3)';
    g.translate(120, 468); g.scale(s, s);

    /* legs: trousers that narrow to the ankle, or stockings under a dress; shoes with a sole */
    const shoe = (x: number, y: number, toe: number) => { g.fillStyle = k.ink; g.beginPath(); g.roundRect(x - 8 - (toe < 0 ? 9 : 0), y - 9, 16 + Math.abs(toe) * 9, 10, [6, 6, 2, 2]); g.fill(); g.fillStyle = k.cream; g.fillRect(x - 8 - (toe < 0 ? 9 : 0), y - 1, 16 + Math.abs(toe) * 9, 2.2); };
    const leg = (dx: number, len: number, lift: number) => {
      g.fillStyle = p.dress ? p.skin : p.legs;
      if (p.dress) poly([dx - 5.5, -len, dx + 5.5, -len, dx + 4.5, -8 - lift, dx - 4.5, -8 - lift]);
      else { poly([dx - 10, -len, dx + 10, -len, dx + 7, -9 - lift, dx - 7, -9 - lift]); shade(() => g.fillRect(dx - 7.5, -15 - lift, 15, 3), 0.2); }
      shoe(dx, -lift, back ? 0 : 0.25 * Math.sign(dx));
    };
    if (side) {
      const A = st === 1 ? [-0.36, 0.34] : st === 2 ? [0.34, -0.36] : [0.05, -0.05];
      A.forEach((a, j) => {
        g.save(); g.translate(j ? 1 : -1, -106); g.rotate(a);
        g.fillStyle = p.dress ? p.skin : p.legs;
        if (p.dress) poly([-5, 0, 6, 0, 4.5, 98, -4.5, 98]); else poly([-10, 0, 10, 0, 7, 97, -6.5, 97]);
        if (!j) shade(() => (p.dress ? poly([-5, 0, 6, 0, 4.5, 98, -4.5, 98]) : poly([-10, 0, 10, 0, 7, 97, -6.5, 97])), 0.22);
        shoe(0, 106, 1); g.restore();
      });
    } else if (sit) { leg(-12, 80, 0); leg(12, 80, 0); g.fillStyle = p.dress ? p.coat : p.legs; g.beginPath(); g.roundRect(-27, -106, 54, 32, 11); g.fill(); shade(() => g.fillRect(-1, -100, 2, 24), 0.2); }
    else { leg(-11, 108, st === 1 ? 9 : 0); leg(11, 108, st === 2 ? 9 : 0); }
    if (sit) g.translate(0, 27);

    /* sleeves: narrow to a cuff, then a hand with a thumb */
    const arm = (x: number, a: number, far: boolean) => {
      g.save(); g.translate(x, -201); g.rotate(a);
      g.fillStyle = p.coat; poly([-7.5, 0, 7.5, 0, 6, 77, -6, 77]); shade(() => poly([-7.5, 0, 7.5, 0, 6, 77, -6, 77]), far ? 0.26 : 0.1);
      shade(() => g.fillRect(-6.3, 70, 12.6, 7), 0.22);
      g.fillStyle = p.skin; g.beginPath(); g.ellipse(0, 84, 5.8, 7.5, 0, 0, TAU); g.fill(); disc(g, side ? 4.5 : Math.sign(-x) * 4.5, 81, 2.6);
      g.restore();
    };
    const swing = st === 1 ? 0.42 : st === 2 ? -0.42 : 0.06;
    if (p.pack && side) { g.fillStyle = p.pack; g.beginPath(); g.roundRect(-34, -204, 22, 56, 9); g.fill(); shade(() => g.fillRect(-34, -172, 22, 4), 0.2); }
    if (side) arm(-1, swing, true); else { arm(-28, 0.1, false); arm(28, p.balloon || p.hold ? -0.62 : -0.1, false); }

    /* the coat: shoulders, a waist, a hem; then what is sewn on it */
    const n = side ? 0.68 : 1, hemY = p.dress ? -62 : sit ? -100 : -82, hemW = (p.dress ? 43 : sit ? 27 : 32) * n, sh = 28 * n, wa = (p.dress ? 21 : 25) * n, fw = side ? 5 : 0;
    const body = () => { g.beginPath(); g.moveTo(-13 * n, -211); g.lineTo(13 * n, -211); g.quadraticCurveTo(sh - 1, -209, sh, -196); g.quadraticCurveTo(wa + fw + 3, -172, wa + fw, -150); g.lineTo(hemW + fw, hemY); g.quadraticCurveTo(0, hemY + 9, -hemW, hemY); g.lineTo(-wa, -150); g.quadraticCurveTo(-wa - 3, -172, -sh, -196); g.quadraticCurveTo(-sh + 1, -209, -13 * n, -211); g.closePath(); };
    g.fillStyle = p.coat; body(); g.fill();
    g.save(); body(); g.clip();
    if (p.print === 'stripe') { g.fillStyle = 'rgba(255,248,232,0.5)'; for (let y = -206; y < hemY + 8; y += 13) g.fillRect(-50, y, 100, 4.5); }
    if (p.print === 'dot') { g.fillStyle = 'rgba(255,248,232,0.62)'; for (let y = -200, r = 0; y < hemY + 8; y += 13, r++) for (let x = -42 + (r % 2) * 7; x < 46; x += 14) disc(g, x, y, 2.3); }
    if (p.print === 'check') { g.fillStyle = 'rgba(20,14,10,0.16)'; for (let x = -44; x < 46; x += 14) g.fillRect(x, -214, 5, 160); for (let y = -206; y < hemY + 8; y += 14) g.fillRect(-50, y, 100, 5); }
    shade(() => g.fillRect(side ? -40 : 9, -214, 50, 170), 0.1);                    // the side away from the light
    shade(() => g.fillRect(-50, hemY - 7, 100, 3), 0.2);                              // the hem
    g.restore();
    if (back) { line([-22, -188, 0, -182, 22, -188], 1.6, dark); line([0, -182, 0, hemY + 2], 1.6, dark); shade(() => { g.beginPath(); g.roundRect(-13, -154, 26, 7, 2); g.fill(); }, 0.25); }
    else if (!side) {
      g.fillStyle = k.cream; poly([-8, -211, 8, -211, 0, -190]);                         // a shirt at the throat
      shade(() => { poly([-13, -211, -8, -211, 0, -190, -5, -176]); poly([13, -211, 8, -211, 0, -190, 5, -176]); }, 0.24); // lapels
      line([0, -186, 0, hemY + 3], 1.5, dark);
      g.fillStyle = k.cream; for (const y of [-170, -152, -134]) if (y < hemY - 8) disc(g, 5, y, 2.1);
      for (const x of [-17, 17]) shade(() => { g.beginPath(); g.roundRect(x - 7, -126, 14, 4, 2); g.fill(); }, 0.28);
    } else { line([9, -206, 12, -186, 10, hemY + 2], 1.5, dark); shade(() => { g.beginPath(); g.roundRect(-2, -128, 12, 4, 2); g.fill(); }, 0.28); }
    if (p.belt && !back) { shade(() => g.fillRect(-wa - 1, -153, wa * 2 + fw + 2, 7), 0.42); g.fillStyle = k.ochre; g.fillRect(side ? 10 : -4, -154.5, 8, 10); }
    if (p.pack && back) { g.fillStyle = p.pack; g.beginPath(); g.roundRect(-19, -204, 38, 58, 10); g.fill(); shade(() => { g.beginPath(); g.roundRect(-13, -172, 26, 20, 5); g.fill(); g.fillRect(-19, -182, 38, 3); }, 0.2); }
    if (p.pack && !back && !side) { line([-15, -208, -17, -150], 5, p.pack); line([15, -208, 17, -150], 5, p.pack); }
    if (side) arm(2, -swing, false);
    if (p.bag) { const bx = side ? -4 : sh - 3; line([side ? 6 : sh - 12, -207, bx + 12, -132], 3.2, p.bag); g.fillStyle = p.bag; g.beginPath(); g.roundRect(bx, -134, 27, 32, 4); g.fill(); shade(() => g.fillRect(bx, -134, 27, 5), 0.2); g.fillStyle = k.cream; disc(g, bx + 13.5, -114, 5); }
    if (p.book) { g.save(); g.translate(side ? 22 : 30, -128); g.rotate(-0.25); g.fillStyle = k.cream; g.beginPath(); g.roundRect(-13, -17, 26, 34, 2); g.fill(); line([-7, -8, 7, -8], 1.6, dark); line([-7, -1, 7, -1], 1.6, dark); line([-7, 6, 3, 6], 1.6, dark); g.restore(); }

    /* neck, ears, head */
    const hx = side ? 4 : 0, hy = -236;
    g.fillStyle = p.skin; g.beginPath(); g.roundRect(hx - 6.5 - (side ? 3 : 0), -219, 13, 14, 3); g.fill(); shade(() => g.fillRect(hx - 6.5 - (side ? 3 : 0), -214, 13, 4), 0.16);
    g.fillStyle = p.skin; if (!side) { disc(g, -18.5, hy + 1, 4); disc(g, 18.5, hy + 1, 4); }
    g.beginPath(); g.ellipse(hx, hy, 18, 20, 0, 0, TAU); g.fill();
    if (side) { poly([hx + 16, hy - 4, hx + 23.5, hy + 3, hx + 16, hy + 6]); disc(g, hx - 3, hy + 1, 4); shade(() => disc(g, hx - 3, hy + 1, 2), 0.2); }

    /* the face */
    if (!back) {
      const ex = side ? [hx + 10] : [-7.2, 7.2];
      g.fillStyle = k.rose; g.globalAlpha = 0.6; for (const x of side ? [hx + 8] : [-11.5, 11.5]) disc(g, x, hy + 8, 4.2); g.globalAlpha = 1;
      g.fillStyle = k.ink; for (const x of ex) { disc(g, x, hy - 1, 2.1, 2.5); line([x - 3.6, hy - 7.5, x + 3.6, hy - 8.2], 1.5, p.beard || hs === 5 ? p.hair : k.ink); }
      if (side) line([hx + 12, hy + 12, hx + 17, hy + 11], 1.6, k.ink); else { line([0, hy + 1, 1.6, hy + 6, -0.6, hy + 6.6], 1.3, dark); g.strokeStyle = k.ink; g.lineWidth = 1.6; g.beginPath(); g.arc(0, hy + 8, 5.2, 0.18 * Math.PI, 0.82 * Math.PI); g.stroke(); }
      if (p.beard) { g.fillStyle = p.hair; g.beginPath(); if (side) g.ellipse(hx + 6, hy + 13, 12, 9, 0.2, 0, Math.PI); else g.ellipse(0, hy + 9, 15.5, 13, 0, 0.06 * Math.PI, 0.94 * Math.PI); g.fill(); if (!side) { g.fillStyle = p.skin; disc(g, 0, hy + 9.5, 4.5, 1.8); } }
      if (p.glasses) { g.strokeStyle = k.ink; g.lineWidth = 1.5; for (const x of ex) { g.beginPath(); g.arc(x, hy - 1, 5.6, 0, TAU); g.stroke(); } if (!side) line([-1.6, hy - 1, 1.6, hy - 1], 1.5, k.ink); else line([hx + 4.5, hy - 2, hx - 4, hy - 1], 1.5, k.ink); }
    }

    /* hair, six ways */
    g.fillStyle = p.hair;
    const curls = (pts: number[]) => { for (let i = 0; i < pts.length; i += 2) disc(g, pts[i], pts[i + 1], 6.8); };
    if (back) {
      if (hs === 5) { g.beginPath(); g.roundRect(-18.5, hy - 2, 37, 17, 8); g.fill(); }
      else { g.beginPath(); g.ellipse(0, hy - 1, 19.2, 20.5, 0, 0, TAU); g.fill(); }
      if (hs === 1) { g.beginPath(); g.roundRect(-21, hy - 6, 42, 33, 11); g.fill(); }
      if (hs === 2) { g.beginPath(); g.roundRect(-21, hy - 6, 42, 60, 13); g.fill(); shade(() => { g.fillRect(-7, hy + 14, 1.6, 36); g.fillRect(6, hy + 14, 1.6, 36); }, 0.2); }
      if (hs === 3) { disc(g, 0, hy - 24, 9.5); shade(() => disc(g, 0, hy - 17, 9, 2), 0.2); }
      if (hs === 4) curls([-17, hy - 12, -19, hy, -16, hy + 12, -6, hy - 20, 6, hy - 20, 17, hy - 12, 19, hy, 16, hy + 12, 0, hy + 17, -9, hy + 16, 9, hy + 16]);
    } else if (side) {
      if (hs !== 5) { g.beginPath(); g.arc(hx - 1.5, hy - 2, 20.5, 0.74 * Math.PI, 1.9 * Math.PI); g.closePath(); g.fill(); }
      else { g.beginPath(); g.roundRect(hx - 19, hy - 3, 13, 16, 6); g.fill(); }
      if (hs === 1) { g.beginPath(); g.roundRect(hx - 22, hy - 8, 17, 33, 8); g.fill(); }
      if (hs === 2) { g.beginPath(); g.roundRect(hx - 22, hy - 8, 17, 58, 8); g.fill(); }
      if (hs === 3) disc(g, hx - 19, hy - 14, 8.5);
      if (hs === 4) curls([hx - 18, hy - 10, hx - 20, hy + 2, hx - 17, hy + 13, hx - 9, hy - 19, hx + 2, hy - 22, hx + 12, hy - 18]);
    } else {
      if (hs !== 5) { g.beginPath(); g.ellipse(0, hy - 5, 19.6, 16.5, 0, Math.PI * 0.97, Math.PI * 2.03); g.quadraticCurveTo(8, hy - 13, -2, hy - 9); g.quadraticCurveTo(-12, hy - 6, -19.5, hy - 4); g.fill(); }
      else { disc(g, -18, hy - 4, 4.5, 7); disc(g, 18, hy - 4, 4.5, 7); }
      if (hs === 1 || hs === 2) { const l = hs === 1 ? 27 : 52; g.beginPath(); g.roundRect(-22.5, hy - 8, 8.5, l, 4); g.fill(); g.beginPath(); g.roundRect(14, hy - 8, 8.5, l, 4); g.fill(); }
      if (hs === 3) disc(g, 0, hy - 24, 9);
      if (hs === 4) curls([-18, hy - 6, -15, hy - 15, -7, hy - 21, 2, hy - 23, 11, hy - 19, 17, hy - 11, 19, hy - 2, -19.5, hy + 3]);
    }

    /* hat, scarf, balloon */
    if (p.hat) {
      g.fillStyle = p.hat;
      if (p.brim) { g.beginPath(); g.ellipse(hx, hy - 13, 31, 6.5, 0, 0, TAU); g.fill(); g.beginPath(); g.roundRect(hx - 15.5, hy - 31, 31, 20, [9, 9, 2, 2]); g.fill(); shade(() => g.fillRect(hx - 15.5, hy - 18, 31, 5), 0.3); }
      else if (p.pom) { g.beginPath(); g.ellipse(hx, hy - 9, 20.5, 17, 0, Math.PI, TAU); g.fill(); g.beginPath(); g.roundRect(hx - 21, hy - 12, 42, 8, 4); g.fill(); shade(() => { for (let x = -18; x < 20; x += 6) g.fillRect(hx + x, hy - 12, 2, 8); }, 0.22); g.fillStyle = k.cream; disc(g, hx, hy - 28, 6); }
      else { g.beginPath(); g.ellipse(hx - (side ? 4 : 2), hy - 15, 23.5, 9.5, side ? -0.15 : -0.1, 0, TAU); g.fill(); disc(g, hx - (side ? 4 : 2), hy - 25, 2.6); }
    }
    if (p.scarf) {
      const tx = back ? -15 : side ? -14 : 5;
      g.fillStyle = p.scarf; g.beginPath(); g.roundRect(-18 * n - (side ? 1 : 0), -218, 36 * n + (side ? 5 : 0), 13.5, 6.5); g.fill();
      g.beginPath(); g.roundRect(tx, -211, 12, 40, 3); g.fill();
      shade(() => { g.fillRect(tx, -196, 12, 3); g.fillRect(tx, -186, 12, 3); g.fillRect(-18 * n, -208, 36 * n, 2); }, 0.22);
      for (let x = 0; x < 12; x += 4) line([tx + x + 2, -171, tx + x + 2, -166], 1.8, p.scarf);
    }
    if (p.balloon) {
      line([70, -176, 66, -230, 74, -296], 1.3, k.ink);
      g.fillStyle = p.balloon; g.beginPath(); g.ellipse(74, -334, 30, 37, 0, 0, TAU); g.fill(); poly([74, -299, 68, -290, 80, -290]);
      g.fillStyle = 'rgba(255,255,255,0.4)'; g.beginPath(); g.ellipse(63, -349, 7, 12, 0.3, 0, TAU); g.fill();
    }
  }, 4, k.bark);
}

/** a painting; the ten are all different. Returns the canvas and whether it hangs upright. */
export function painting(kind: number, k: Ink, seed: number) {
  const tall = [5, 7].includes(kind % 10), w = tall ? 240 : 300, h = tall ? 300 : 240;
  const c = sheet(w, h), g = c.getContext('2d')!, r = rng(seed);
  const bg = (col: string) => { g.fillStyle = col; g.fillRect(0, 0, w, h); };
  const hill = (col: string, y: number, amp: number, f: number, ph: number) => { g.fillStyle = col; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 6) g.lineTo(x, y - amp * Math.sin(x * f + ph) - amp * 0.4 * Math.sin(x * f * 2.3 + ph * 2)); g.lineTo(w, h); g.fill(); };
  switch (kind % 10) {
    case 0: // hills under a low sun
      bg(k.cream); g.fillStyle = k.rose; g.fillRect(0, 0, w, 96); g.fillStyle = k.ochre; disc(g, 208, 84, 34);
      hill(k.sage, 132, 20, 0.018, 0.4); hill(k.teal, 168, 16, 0.024, 2); hill(k.terra, 208, 12, 0.03, 4.2); break;
    case 1: { // sound: one wave over another
      bg(k.night);
      [k.teal, k.rose, k.ochre, k.cream].forEach((col, i) => { g.strokeStyle = col; g.lineWidth = 9 - i * 1.5; g.lineCap = 'round'; g.beginPath(); for (let x = 14; x <= w - 14; x += 3) { const y = 52 + i * 46 + 20 * Math.sin(x * (0.022 + i * 0.013) + i) * Math.exp(-(((x - w / 2) / 150) ** 2)); if (x === 14) g.moveTo(x, y); else g.lineTo(x, y); } g.stroke(); });
      break; }
    case 2: { // a web of pages
      bg(k.cream); const P = Array.from({ length: 9 }, () => [30 + r() * (w - 60), 30 + r() * (h - 60), 9 + r() * 15] as const);
      g.strokeStyle = k.ink; g.lineWidth = 2.5;
      P.forEach((a, i) => P.forEach((b, j) => { if (j > i && Math.hypot(a[0] - b[0], a[1] - b[1]) < 135) { g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); } }));
      P.forEach((a, i) => { g.fillStyle = [k.terra, k.teal, k.ochre, k.sage][i % 4]; disc(g, a[0], a[1], a[2]); });
      break; }
    case 3: { // layers, each thinner than the last
      bg(k.teal); let y = 22; [56, 38, 26, 18, 12, 8, 5].forEach((t, i) => { g.fillStyle = [k.terra, k.ochre, k.rose, k.cream][i % 4]; g.fillRect(26, y, w - 52, t); y += t + 9; });
      break; }
    case 4: // a valley in contour lines
      bg(k.sage); g.lineWidth = 4;
      for (let i = 7; i >= 1; i--) { g.strokeStyle = i % 2 ? k.cream : k.night; g.beginPath(); g.ellipse(132 + i * 5, 128 - i * 2, i * 19, i * 13, -0.35, 0, TAU); g.stroke(); }
      g.fillStyle = k.terra; disc(g, 136, 127, 7); break;
    case 5: { // a vase of flowers
      bg(k.rose); g.fillStyle = k.kraft; g.fillRect(0, 216, w, 84);
      g.strokeStyle = k.sage; g.lineWidth = 5; const F = [[70, 84], [120, 52], [172, 90], [98, 120], [150, 130]];
      F.forEach(([x, y]) => { g.beginPath(); g.moveTo(120, 190); g.quadraticCurveTo(120, y + 40, x, y); g.stroke(); });
      F.forEach(([x, y], i) => { g.fillStyle = [k.terra, k.ochre, k.cream, k.night, k.terra][i]; for (let a = 0; a < 6; a++) disc(g, x + 15 * Math.cos(a * 1.047), y + 15 * Math.sin(a * 1.047), 10); g.fillStyle = k.ochre; disc(g, x, y, 7); });
      g.fillStyle = k.teal; g.beginPath(); g.moveTo(96, 176); g.lineTo(144, 176); g.quadraticCurveTo(172, 222, 146, 252); g.lineTo(94, 252); g.quadraticCurveTo(68, 222, 96, 176); g.fill();
      g.fillStyle = k.cream; g.fillRect(84, 206, 72, 9); break; }
    case 6: // a mountain under the moon
      bg(k.night); g.fillStyle = k.cream; disc(g, 84, 70, 36); g.fillStyle = k.night; disc(g, 98, 62, 30);
      g.fillStyle = k.cream; for (let i = 0; i < 26; i++) disc(g, r() * w, r() * 130, 1 + r() * 1.6);
      g.fillStyle = k.teal; g.beginPath(); g.moveTo(40, h); g.lineTo(178, 78); g.lineTo(w + 20, h); g.fill();
      g.fillStyle = k.cream; g.beginPath(); g.moveTo(178, 78); g.lineTo(152, 116); g.lineTo(170, 108); g.lineTo(184, 122); g.lineTo(198, 106); g.lineTo(212, 116); g.fill();
      hill(k.sage, 214, 10, 0.03, 1); break;
    case 7: // a sitter in a hat
      bg(k.ochre); g.fillStyle = k.teal; g.beginPath(); g.moveTo(30, h); g.quadraticCurveTo(40, 190, 120, 186); g.quadraticCurveTo(200, 190, 210, h); g.fill();
      g.fillStyle = k.rose; pill(g, 106, 150, 28, 46, 8); disc(g, 120, 122, 44, 50);
      g.fillStyle = k.night; g.beginPath(); g.arc(120, 112, 47, Math.PI, TAU); g.fill(); disc(g, 120, 80, 74, 13);
      g.fillStyle = k.terra; g.fillRect(74, 84, 92, 10); break;
    case 8: { // quarter circles, turned at random
      bg(k.cream); const n = 5, q = w / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < Math.ceil(h / q); j++) { g.fillStyle = [k.terra, k.teal, k.ochre, k.night, k.sage][Math.floor(r() * 5)]; const cx = (i + (r() < 0.5 ? 0 : 1)) * q, cy = (j + (r() < 0.5 ? 0 : 1)) * q; g.save(); g.beginPath(); g.rect(i * q, j * q, q, q); g.clip(); disc(g, cx, cy, q * 0.96); g.restore(); }
      break; }
    default: // a boat
      bg(k.cream); g.fillStyle = k.ochre; disc(g, 70, 62, 26);
      [k.teal, k.night, k.teal].forEach((col, i) => hill(col, 150 + i * 30, 6, 0.06, i * 2));
      g.fillStyle = k.terra; g.beginPath(); g.moveTo(170, 46); g.lineTo(170, 140); g.lineTo(226, 140); g.fill();
      g.fillStyle = k.cream; g.beginPath(); g.moveTo(162, 62); g.lineTo(162, 140); g.lineTo(120, 140); g.fill();
      g.fillStyle = k.bark; g.beginPath(); g.moveTo(110, 146); g.lineTo(236, 146); g.lineTo(216, 168); g.lineTo(128, 168); g.fill();
      hill(k.teal, 182, 5, 0.07, 1.3);
  }
  g.globalCompositeOperation = 'source-over'; fleck(g, w, h, r, (w * h) / 14);
  return { canvas: c, tall };
}

/** a tree for a pot: the same on both sides of its trunk, so two cards can slot together */
export function tree(k: Ink, seed: number, autumn: boolean) {
  return cut(240, 300, seed, (g, r) => {
    g.fillStyle = k.bark; g.beginPath(); g.moveTo(112, 300); g.lineTo(116, 150); g.lineTo(124, 150); g.lineTo(128, 300); g.fill();
    const body = autumn ? k.ochre : k.sage, deep = autumn ? k.terra : k.teal;
    const B: [number, number, number][] = [[120, 96, 78], [72, 132, 50], [168, 132, 50], [90, 70, 44], [150, 70, 44], [120, 172, 46]];
    g.fillStyle = body; B.forEach(([x, y, q]) => disc(g, x, y, q));
    g.strokeStyle = k.bark; g.lineWidth = 5; g.lineCap = 'round';
    for (const sx of [-1, 1]) { g.beginPath(); g.moveTo(120, 200); g.lineTo(120, 60); g.moveTo(120, 170); g.lineTo(120 + sx * 44, 128); g.moveTo(120, 128); g.lineTo(120 + sx * 34, 84); g.stroke(); }
    for (let i = 0; i < 46; i++) { const a = r() * TAU, d = Math.sqrt(r()) * 86, x = Math.abs(Math.cos(a)) * d, y = 106 + Math.sin(a) * d * 0.95, t = r() * 3; g.fillStyle = r() < 0.22 ? k.cream : deep; for (const sx of [-1, 1]) { g.beginPath(); g.ellipse(120 + sx * x, y, 9, 4.5, sx * t, 0, TAU); g.fill(); } }
  }, 5, k.bark);
}

/** a hanging banner with a swallow tail; the mark on it is one of four */
export function banner(col: string, k: Ink, mark: number, seed: number) {
  return cut(110, 330, seed, (g) => {
    g.fillStyle = col; g.beginPath(); g.moveTo(8, 6); g.lineTo(102, 6); g.lineTo(102, 322); g.lineTo(55, 284); g.lineTo(8, 322); g.fill();
    g.strokeStyle = g.fillStyle = k.cream; g.lineWidth = 3; g.strokeRect(18, 16, 74, 250);
    g.lineWidth = 6; g.lineCap = 'round';
    if (mark === 0) for (let i = 0; i < 3; i++) { g.beginPath(); for (let x = 30; x <= 80; x += 2) { const y = 72 + i * 24 + 7 * Math.sin((x - 30) * (0.16 + i * 0.1)); if (x === 30) g.moveTo(x, y); else g.lineTo(x, y); } g.stroke(); } // a sound, wave by wave
    else if (mark === 1) { g.lineWidth = 3; const P = [[36, 70], [76, 82], [54, 104], [34, 132], [78, 128]]; for (const [i, j] of [[0, 2], [1, 2], [2, 3], [2, 4], [0, 1]]) { g.beginPath(); g.moveTo(P[i][0], P[i][1]); g.lineTo(P[j][0], P[j][1]); g.stroke(); } P.forEach(([x, y], i) => disc(g, x, y, i === 2 ? 11 : 6.5)); } // pages and their links
    else if (mark === 2) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { g.globalAlpha = 1 - 0.28 * Math.max(i, j); g.fillRect(31 + i * 17, 70 + j * 17, 14, 14); g.globalAlpha = 1; } // a picture, most of it in a few squares
    else if (mark === 3) { g.lineWidth = 4; for (const q of [1, 0.62]) { g.beginPath(); g.ellipse(55, 100, 30 * q, 17 * q, -0.5, 0, TAU); g.stroke(); } disc(g, 55, 100, 5.5); } // where it probably is
    else { g.lineWidth = 5; g.beginPath(); for (let x = 28; x <= 82; x += 2) { const y = 76 + 0.07 * (x - 60) * (x - 60); if (x === 28) g.moveTo(x, y); else g.lineTo(x, y); } g.stroke(); disc(g, 42, 86, 7); } // downhill to the bottom
    g.fillRect(34, 170, 42, 5); g.fillRect(34, 186, 42, 5);
  }, 3);
}

const stroke = (g: G, pts: number[], w: number, col: string) => { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.stroke(); };
const shape = (g: G, pts: number[]) => { g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.closePath(); g.fill(); };
const DARK = 'rgba(20,14,10,0.26)';

/** the museum cat, 200 × 160, facing right: sitting, purring, or one of two steps of a walk */
export function cat(pose: 'sit' | 'happy' | 'walk1' | 'walk2', k: Ink) {
  return cut(200, 160, 5, (g) => {
    const fur = k.zinc, walk = pose === 'walk1' || pose === 'walk2';
    const head = (x: number, y: number, r: number) => {
      g.fillStyle = fur; shape(g, [x - r * 0.86, y - r * 0.42, x - r * 0.66, y - r * 1.5, x - r * 0.1, y - r * 0.84]); shape(g, [x + r * 0.1, y - r * 0.84, x + r * 0.66, y - r * 1.5, x + r * 0.86, y - r * 0.42]);
      g.fillStyle = k.rose; shape(g, [x - r * 0.68, y - r * 0.62, x - r * 0.6, y - r * 1.2, x - r * 0.3, y - r * 0.82]); shape(g, [x + r * 0.3, y - r * 0.82, x + r * 0.6, y - r * 1.2, x + r * 0.68, y - r * 0.62]);
      g.fillStyle = fur; disc(g, x, y, r, r * 0.9);
      for (const d of [-0.28, 0, 0.28]) stroke(g, [x + d * r, y - r * 0.82, x + d * r * 0.8, y - r * 0.5], 2.4, DARK);
      g.fillStyle = k.cream; disc(g, x, y + r * 0.36, r * 0.46, r * 0.34);
      if (pose === 'happy') { g.strokeStyle = k.ink; g.lineWidth = 2.4; g.lineCap = 'round'; for (const sx of [-1, 1]) { g.beginPath(); g.arc(x + sx * r * 0.42, y - r * 0.02, r * 0.2, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); } g.fillStyle = k.rose; g.globalAlpha = 0.7; disc(g, x - r * 0.62, y + r * 0.28, r * 0.17); disc(g, x + r * 0.62, y + r * 0.28, r * 0.17); g.globalAlpha = 1; }
      else for (const sx of [-1, 1]) { g.fillStyle = k.ochre; disc(g, x + sx * r * 0.42, y - r * 0.06, r * 0.2, r * 0.24); g.fillStyle = k.ink; disc(g, x + sx * r * 0.42, y - r * 0.06, r * 0.07, r * 0.2); }
      g.fillStyle = k.rose; shape(g, [x - r * 0.1, y + r * 0.2, x + r * 0.1, y + r * 0.2, x, y + r * 0.33]);
      stroke(g, [x, y + r * 0.33, x - r * 0.12, y + r * 0.47], 1.6, k.ink); stroke(g, [x, y + r * 0.33, x + r * 0.12, y + r * 0.47], 1.6, k.ink);
      for (const sx of [-1, 1]) for (const dy of [-0.06, 0.1]) stroke(g, [x + sx * r * 0.5, y + r * (0.36 + dy), x + sx * r * 1.25, y + r * (0.3 + dy * 2.4)], 1.2, k.cream);
    };
    g.fillStyle = fur;
    if (walk) {
      const a = pose === 'walk1' ? 1 : -1;
      stroke(g, [46, 86, 22, 74, 20, 40, 30, 30], 10, fur);
      ([[60, a], [76, -a], [122, -a], [138, a]] as const).forEach(([x, d], i) => { g.save(); g.translate(x, 100); g.rotate(d * 0.36); g.fillStyle = fur; pill(g, -5.5, 0, 11, 42, 5); if (i % 2) { g.fillStyle = DARK; pill(g, -5.5, 0, 11, 42, 5); } g.fillStyle = k.cream; pill(g, -5.5, 34, 11, 8, 4); g.restore(); });
      g.fillStyle = fur; disc(g, 98, 90, 54, 24);
      for (const x of [70, 86, 102, 118]) stroke(g, [x, 68, x - 4, 82], 3, DARK);
      head(150, 70, 24);
    } else {
      stroke(g, [66, 142, 30, 150, 22, 122, 36, 108], 11, fur);
      disc(g, 84, 116, 40, 36); disc(g, 110, 98, 26, 44);
      for (const x of [66, 80, 94]) stroke(g, [x, 86, x - 5, 104], 3, DARK);
      g.fillStyle = k.cream; disc(g, 114, 98, 11, 20);
      g.fillStyle = fur; pill(g, 104, 112, 12, 42, 6); pill(g, 119, 112, 12, 42, 6);
      g.fillStyle = k.cream; pill(g, 104, 146, 12, 8, 4); pill(g, 119, 146, 12, 8, 4);
      head(118, 54, 27);
    }
  }, 3, k.bark);
}

/** a pigeon, 120 × 90, facing right: standing, or wings up, or wings down */
export function pigeon(pose: 'stand' | 'up' | 'down', k: Ink) {
  return cut(120, 90, 9, (g) => {
    if (pose === 'stand') { stroke(g, [56, 64, 54, 80], 2.4, k.terra); stroke(g, [66, 64, 68, 80], 2.4, k.terra); }
    g.fillStyle = k.zinc; shape(g, [28, 54, 6, 62, 30, 44]); disc(g, 58, 50, 30, 17); disc(g, 88, 36, 12);
    g.fillStyle = k.teal; disc(g, 82, 46, 9, 7);
    g.fillStyle = k.night;
    if (pose === 'stand') { g.beginPath(); g.ellipse(50, 50, 22, 10, 0.2, 0, TAU); g.fill(); }
    else if (pose === 'up') shape(g, [40, 44, 34, 4, 72, 42]); else shape(g, [40, 52, 30, 88, 72, 54]);
    g.fillStyle = k.ochre; shape(g, [98, 33, 110, 37, 98, 41]);
    g.fillStyle = k.ink; disc(g, 91, 33, 2.2);
  }, 3, k.bark);
}

export const heart = (col: string) => cut(64, 64, 2, (g) => { g.fillStyle = col; g.beginPath(); g.moveTo(32, 56); g.bezierCurveTo(2, 34, 8, 8, 32, 22); g.bezierCurveTo(56, 8, 62, 34, 32, 56); g.fill(); }, 3);

export const balloon = (col: string, k: Ink) => cut(90, 120, 3, (g) => { g.fillStyle = col; disc(g, 45, 52, 34, 42); shape(g, [45, 92, 38, 104, 52, 104]); g.fillStyle = 'rgba(255,255,255,0.4)'; g.beginPath(); g.ellipse(32, 36, 8, 14, 0.3, 0, TAU); g.fill(); }, 3, k.bark);

/** a toy sailing boat for the basin */
export const boat = (sail: string, k: Ink) => cut(120, 120, 4, (g) => {
  stroke(g, [60, 12, 60, 92], 3, k.bark);
  g.fillStyle = sail; shape(g, [64, 16, 64, 84, 108, 84]); g.fillStyle = k.cream; shape(g, [56, 26, 56, 84, 22, 84]);
  g.fillStyle = k.bark; shape(g, [14, 90, 106, 90, 92, 110, 28, 110]); g.fillStyle = k.cream; g.fillRect(22, 95, 76, 3);
}, 3, k.bark);

/** a park chair, the kind anyone may carry to the water's edge */
export const chair = (k: Ink, col: string) => cut(90, 110, 6, (g) => {
  for (const x of [22, 34, 46, 58]) stroke(g, [x, 12, x + 2, 52], 5, col);
  stroke(g, [18, 10, 62, 10], 5, col); stroke(g, [16, 56, 74, 56], 7, col); stroke(g, [74, 56, 80, 62], 6, col);
  stroke(g, [20, 58, 14, 102], 4.5, col); stroke(g, [72, 60, 80, 102], 4.5, col); stroke(g, [50, 58, 48, 96], 4, col);
}, 3, k.bark);

/** the front of a Paris building, 512 square: a shop floor, four floors of tall windows, two with a long balcony */
export function facade(style: number, k: Ink, wall: string) {
  const c = sheet(512, 512), g = c.getContext('2d')!, r = rng(60 + style), bays = style === 1 ? 6 : 5, bw = 512 / bays;
  g.fillStyle = wall; g.fillRect(0, 0, 512, 512);
  g.fillStyle = 'rgba(90,60,30,0.07)'; for (let y = 0; y < 400; y += 16) g.fillRect(0, y, 512, 1.5);     // courses of stone
  for (let f = 0; f < 4; f++) {
    const y0 = 22 + f * 94, tall = f === 0 || f === 3;
    for (let b = 0; b < bays; b++) {
      const x = b * bw + bw / 2, ww = bw * 0.44, wh = 66;
      g.fillStyle = k.cream; g.fillRect(x - ww / 2 - 5, y0 - 5, ww + 10, wh + 9);
      g.fillStyle = r() < 0.22 ? k.ochre : k.night; g.globalAlpha = 0.86; g.fillRect(x - ww / 2, y0, ww, wh); g.globalAlpha = 1;
      g.fillStyle = k.cream; g.fillRect(x - 1.5, y0, 3, wh); g.fillRect(x - ww / 2, y0 + wh * 0.36, ww, 2.5);
      if (r() < 0.3) { g.fillStyle = [k.terra, k.sage, k.zinc][Math.floor(r() * 3)]; g.fillRect(x - ww / 2 - 12, y0, 11, wh); g.fillRect(x + ww / 2 + 1, y0, 11, wh); } // shutters
      if (!tall) { g.strokeStyle = k.ink; g.lineWidth = 2; g.strokeRect(x - ww / 2 - 3, y0 + wh - 20, ww + 6, 20); for (let q = -ww / 2; q <= ww / 2; q += 7) { g.beginPath(); g.moveTo(x + q, y0 + wh - 20); g.lineTo(x + q, y0 + wh); g.stroke(); } }
    }
    if (tall) { // the long balcony
      g.fillStyle = k.kraft; g.fillRect(0, y0 + 68, 512, 7);
      g.strokeStyle = k.ink; g.lineWidth = 2; g.beginPath(); g.moveTo(0, y0 + 44); g.lineTo(512, y0 + 44); for (let x = 4; x < 512; x += 8) { g.moveTo(x, y0 + 44); g.lineTo(x, y0 + 68); } g.stroke();
    } else { g.fillStyle = 'rgba(90,60,30,0.16)'; g.fillRect(0, y0 + 78, 512, 3); }
  }
  // the shops
  g.fillStyle = k.kraft; g.fillRect(0, 398, 512, 8);
  const shops = style === 2 ? 2 : 3, sw = 512 / shops;
  for (let i = 0; i < shops; i++) {
    const x = i * sw, col = [k.terra, k.teal, k.ochre, k.sage, k.night][(i + style * 2) % 5];
    g.fillStyle = col; g.fillRect(x + 8, 408, sw - 16, 104);
    g.fillStyle = k.night; g.globalAlpha = 0.8; g.fillRect(x + 20, 440, sw - 40, 60); g.globalAlpha = 1;
    g.fillStyle = k.cream; g.fillRect(x + 22, 414, sw - 44, 14); g.fillRect(x + sw / 2 - 1.5, 440, 3, 60);
    for (let q = 0; q < 7; q++) { g.fillStyle = q % 2 ? k.cream : col; shape(g, [x + 14 + (q * (sw - 28)) / 7, 432, x + 14 + ((q + 1) * (sw - 28)) / 7, 432, x + 10 + ((q + 1) * (sw - 20)) / 7, 452, x + 10 + (q * (sw - 20)) / 7, 452]); }
  }
  fleck(g, 512, 512, r, 9000);
  return c;
}

/** one side of a zinc roof: three dormer windows */
export function roof(k: Ink) {
  const c = sheet(256, 96), g = c.getContext('2d')!, r = rng(77);
  g.fillStyle = k.zinc; g.fillRect(0, 0, 256, 96);
  g.fillStyle = 'rgba(20,14,10,0.1)'; for (let x = 0; x < 256; x += 18) g.fillRect(x, 0, 1.5, 96);
  for (const x of [44, 128, 212]) { g.fillStyle = k.cream; g.beginPath(); g.roundRect(x - 17, 30, 34, 50, [14, 14, 0, 0]); g.fill(); g.fillStyle = k.night; g.beginPath(); g.roundRect(x - 11, 38, 22, 42, [9, 9, 0, 0]); g.fill(); g.fillStyle = k.cream; g.fillRect(x - 1, 38, 2, 42); }
  fleck(g, 256, 96, r, 900);
  return c;
}

/** a paper scroll with one line of mathematics on it; `^` raises what follows up to the next space */
export function scroll(text: string, k: Ink) {
  const c = sheet(760, 200), g = c.getContext('2d')!, r = rng(text.length);
  g.fillStyle = k.cream; g.fillRect(0, 0, 760, 200);
  g.fillStyle = k.terra; g.fillRect(0, 0, 760, 14); g.fillRect(0, 186, 760, 14);
  const parts = text.split(/(\^\S+)/).filter(Boolean).map((t) => (t[0] === '^' ? { t: t.slice(1), up: true } : { t, up: false }));
  const font = (up: boolean) => `italic 600 ${up ? 70 : 116}px "KaTeX_Main", "Cambria Math", Georgia, "Times New Roman", serif`;
  let wd = 0; for (const q of parts) { g.font = font(q.up); wd += g.measureText(q.t).width; }
  const fit = Math.min(1, 690 / wd); g.translate(380, 110); g.scale(fit, fit); g.translate(-380, -110); // a long line is set smaller, never cut
  let x = 380 - wd / 2; g.fillStyle = k.ink; g.textBaseline = 'alphabetic';
  for (const q of parts) { g.font = font(q.up); g.fillText(q.t, x, q.up ? 88 : 140); x += g.measureText(q.t).width; }
  g.setTransform(1, 0, 0, 1, 0, 0); fleck(g, 760, 200, r, 5000);
  return c;
}

/** a line as a hand rules it: nearly straight, never quite */
const wob = (g: G, pts: number[], r: () => number, j = 3) => { g.beginPath(); for (let i = 0; i < pts.length; i += 2) { const x = pts[i] + (r() - 0.5) * 2 * j, y = pts[i + 1] + (r() - 0.5) * 2 * j; if (i) g.lineTo(x, y); else g.moveTo(x, y); } g.closePath(); };

/** a Paris building as a stage flat: the front, a zinc mansard with dormers, chimney pots, cut out by hand along the roofline */
export function block(style: number, k: Ink, wall: string, seed: number) {
  const front = facade(style, k, wall);
  return cut(512, 700, seed, (g, r) => {
    const lean = (r() - 0.5) * 14;
    g.save(); wob(g, [4, 700, 8 + lean, 196, 504 + lean, 190, 508, 700], r, 4); g.clip(); g.drawImage(front, 0, 190, 512, 512); g.restore();
    g.fillStyle = k.zinc; wob(g, [2 + lean, 198, 34 + lean, 92, 478 + lean, 88, 510 + lean, 196], r, 5); g.fill();
    g.fillStyle = 'rgba(20,14,10,0.12)'; for (let x = 30; x < 500; x += 22) g.fillRect(x + lean + (r() - 0.5) * 4, 96, 2, 98);
    const n = style === 1 ? 4 : 3;
    for (let i = 0; i < n; i++) { const x = 256 + lean + (i - (n - 1) / 2) * (360 / n); g.fillStyle = k.cream; g.beginPath(); g.roundRect(x - 26, 112, 52, 82, [22, 22, 0, 0]); g.fill(); g.fillStyle = k.night; g.beginPath(); g.roundRect(x - 16, 126, 32, 68, [14, 14, 0, 0]); g.fill(); g.fillStyle = k.cream; g.fillRect(x - 1.5, 126, 3, 68); }
    for (const [cx, cw] of [[96 + r() * 50, 46], [330 + r() * 80, 58]]) {
      g.fillStyle = k.terra; wob(g, [cx + lean, 96, cx + lean + 3, 34, cx + lean + cw - 3, 30, cx + lean + cw, 96], r, 3); g.fill();
      g.fillStyle = k.bark; for (let q = 0; q < cw - 14; q += 16) g.fillRect(cx + lean + 6 + q, 10 + r() * 8, 9, 26);
      g.fillStyle = k.cream; g.fillRect(cx + lean - 2, 38, cw + 4, 7);
    }
    g.strokeStyle = k.ink; g.lineWidth = 3.2; g.lineJoin = 'round'; wob(g, [4, 698, 8 + lean, 196, 2 + lean, 198, 34 + lean, 92, 478 + lean, 88, 510 + lean, 196, 504 + lean, 190, 508, 698], r, 2.5); g.stroke();
  }, 3);
}

/** a car or a bus in profile, as a child cuts one from a cereal box */
export function car(bus: boolean, col: string, k: Ink, seed: number) {
  const W = bus ? 560 : 400;
  return cut(W, 250, seed, (g, r) => {
    g.fillStyle = col;
    if (bus) { g.beginPath(); g.roundRect(14, 40, W - 28, 150, [44, 30, 14, 14]); g.fill(); }
    else { g.beginPath(); g.moveTo(16, 186); g.bezierCurveTo(10, 130, 40, 118, 92, 112); g.bezierCurveTo(118, 62, 150, 44, 212, 44); g.bezierCurveTo(268, 44, 292, 70, 312, 112); g.bezierCurveTo(360, 118, 388, 132, 384, 186); g.closePath(); g.fill(); }
    g.fillStyle = k.cream;
    if (bus) for (let x = 40; x < W - 90; x += 78) { g.beginPath(); g.roundRect(x, 62, 62, 52, 8); g.fill(); }
    else { g.beginPath(); g.moveTo(112, 112); g.bezierCurveTo(128, 76, 150, 62, 196, 60); g.lineTo(196, 112); g.fill(); g.beginPath(); g.moveTo(210, 60); g.bezierCurveTo(254, 60, 272, 78, 290, 112); g.lineTo(210, 112); g.fill(); }
    if (bus) { g.fillStyle = k.cream; g.fillRect(14, 132, W - 28, 9); g.fillStyle = k.night; g.beginPath(); g.roundRect(W - 78, 62, 46, 110, 6); g.fill(); }
    g.strokeStyle = k.ink; g.lineWidth = 3; g.lineCap = 'round';
    if (!bus) { g.beginPath(); g.moveTo(203, 60 + r() * 3); g.lineTo(204, 182); g.moveTo(96, 150); g.lineTo(300, 148 + r() * 3); g.stroke(); }
    g.fillStyle = k.ochre; disc(g, bus ? W - 22 : 372, bus ? 160 : 150, 9, 7);
    for (const x of bus ? [110, W - 130] : [100, 304]) { g.fillStyle = k.ink; disc(g, x, 192, 40); g.fillStyle = k.zinc; disc(g, x, 192, 19); g.fillStyle = k.ink; disc(g, x, 192, 5); g.strokeStyle = k.ink; g.lineWidth = 2.5; for (let a = 0; a < 5; a++) { g.beginPath(); g.moveTo(x, 192); g.lineTo(x + 18 * Math.cos(a * 1.257 + r()), 192 + 18 * Math.sin(a * 1.257 + r())); g.stroke(); } }
  }, 4, k.ink);
}

/** a street lamp: a thin post, a curled bracket, a lantern with its little roof */
export function lamp(k: Ink, iron: string) {
  return cut(150, 520, 5, (g, r) => {
    g.strokeStyle = iron; g.lineCap = 'round'; g.lineWidth = 11; g.beginPath(); g.moveTo(75, 516); g.quadraticCurveTo(72 + r() * 6, 300, 75, 128); g.stroke();
    g.lineWidth = 18; g.beginPath(); g.moveTo(75, 516); g.lineTo(75, 452); g.stroke();
    g.lineWidth = 5; for (const sx of [-1, 1]) { g.beginPath(); g.moveTo(75, 190); g.bezierCurveTo(75 + sx * 44, 190, 75 + sx * 46, 150, 75 + sx * 22, 150); g.stroke(); }
    g.fillStyle = k.ochre; shape(g, [48, 126, 102, 126, 96, 60, 54, 60]);
    g.strokeStyle = iron; g.lineWidth = 4; g.beginPath(); g.moveTo(75, 60); g.lineTo(75, 126); g.moveTo(48, 126); g.lineTo(102, 126); g.stroke();
    g.fillStyle = iron; shape(g, [40, 62, 110, 62, 84, 26, 66, 26]); disc(g, 75, 20, 8);
  }, 3, k.ink);
}

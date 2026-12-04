/* A tiny network 2 → H → 1 (tanh hidden, sigmoid out) or, with H = 0, logistic regression.
   Parameters live in one flat array so the same code serves training, the loss landscape and
   the Hessian. Layout, H > 0: W1 (2H, row k = unit k), b1 (H), w2 (H), b2 (1). H = 0: w (2), b (1). */
import { rng } from '../../lib/num';

export type Pt = { x: number; y: number; c: 0 | 1 };
export const sig = (z: number) => 1 / (1 + Math.exp(-z));
export const nParams = (H: number) => (H === 0 ? 3 : 4 * H + 1);
const xent = (p: number, c: number) => -(c ? Math.log(Math.max(p, 1e-12)) : Math.log(Math.max(1 - p, 1e-12)));

export class Net {
  H: number; p: Float64Array; hid: Float64Array;
  constructor(H: number, p: Float64Array) { this.H = H; this.p = p; this.hid = new Float64Array(Math.max(1, H)); }
  static init(H: number, scale = 1, seed = 5) {
    const r = rng(seed), p = new Float64Array(nParams(H));
    if (H === 0) { p[0] = r.gauss() * 0.3 * scale; p[1] = r.gauss() * 0.3 * scale; return new Net(0, p); }
    for (let k = 0; k < H; k++) { p[2 * k] = r.gauss() * scale; p[2 * k + 1] = r.gauss() * scale; }
    for (let k = 0; k < H; k++) p[2 * H + k] = r.gauss() * 0.4 * scale;
    for (let k = 0; k < H; k++) p[3 * H + k] = (r.gauss() / Math.sqrt(H)) * scale;
    return new Net(H, p);
  }
  /** Weights (not biases) carry the L2 penalty. */
  isWeight(i: number) { const H = this.H; return H === 0 ? i < 2 : i < 2 * H || (i >= 3 * H && i < 4 * H); }
  predict(x: number, y: number) {
    const p = this.p, H = this.H;
    if (H === 0) return sig(p[0] * x + p[1] * y + p[2]);
    let z = p[4 * H];
    for (let k = 0; k < H; k++) { const h = Math.tanh(p[2 * k] * x + p[2 * k + 1] * y + p[2 * H + k]); this.hid[k] = h; z += p[3 * H + k] * h; }
    return sig(z);
  }
}

/** Mean cross-entropy plus (l2/2)·Σw² over the weights. */
export function objective(net: Net, pts: Pt[], l2 = 0) {
  let L = 0;
  for (const q of pts) L += xent(net.predict(q.x, q.y), q.c);
  L = pts.length ? L / pts.length : 0;
  if (l2) for (let i = 0; i < net.p.length; i++) if (net.isWeight(i)) L += 0.5 * l2 * net.p[i] ** 2;
  return L;
}

/** Exact gradient of the objective by backpropagation, written into g; returns the objective. */
export function grad(net: Net, pts: Pt[], l2: number, g: Float64Array) {
  const H = net.H, p = net.p, n = pts.length;
  g.fill(0);
  let L = 0;
  for (const q of pts) {
    const pr = net.predict(q.x, q.y), d = pr - q.c; // dL/dz for sigmoid + cross-entropy
    L += xent(pr, q.c);
    if (H === 0) { g[0] += d * q.x; g[1] += d * q.y; g[2] += d; continue; }
    g[4 * H] += d;
    for (let k = 0; k < H; k++) {
      const h = net.hid[k], dz = d * p[3 * H + k] * (1 - h * h);
      g[3 * H + k] += d * h; g[2 * k] += dz * q.x; g[2 * k + 1] += dz * q.y; g[2 * H + k] += dz;
    }
  }
  if (n) { for (let i = 0; i < g.length; i++) g[i] /= n; L /= n; }
  if (l2) for (let i = 0; i < p.length; i++) if (net.isWeight(i)) { g[i] += l2 * p[i]; L += 0.5 * l2 * p[i] ** 2; }
  return L;
}

export function evaluate(net: Net, pts: Pt[]) {
  let loss = 0, ok = 0;
  for (const q of pts) { const pr = net.predict(q.x, q.y); loss += xent(pr, q.c); if ((pr > 0.5 ? 1 : 0) === q.c) ok++; }
  return { loss: pts.length ? loss / pts.length : 0, acc: pts.length ? ok / pts.length : 0 };
}

export type Opts = { eta: number; beta: number; batch: number; l2: number };
/** Gradient descent with heavy-ball momentum, full batch (batch = 0) or mini-batch. */
export class Trainer {
  net: Net; v: Float64Array; g: Float64Array; rnd = rng(11); steps = 0;
  constructor(net: Net) { this.net = net; this.v = new Float64Array(net.p.length); this.g = new Float64Array(net.p.length); }
  step(pts: Pt[], o: Opts) {
    if (!pts.length) return 0;
    let use = pts;
    if (o.batch > 0 && o.batch < pts.length) {
      const idx = pts.map((_, i) => i);
      for (let i = 0; i < o.batch; i++) { const j = i + Math.floor(this.rnd() * (idx.length - i)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
      use = idx.slice(0, o.batch).map((i) => pts[i]);
    }
    const L = grad(this.net, use, o.l2, this.g), p = this.net.p;
    for (let i = 0; i < p.length; i++) { this.v[i] = o.beta * this.v[i] + this.g[i]; p[i] -= o.eta * this.v[i]; }
    this.steps++;
    return L;
  }
}

/** Hessian-vector product by central differences of the exact gradient. */
export function hvp(net: Net, pts: Pt[], l2: number, v: Float64Array, eps = 1e-4) {
  const p = net.p, n = p.length, gp = new Float64Array(n), gm = new Float64Array(n), keep = p.slice();
  for (let i = 0; i < n; i++) p[i] = keep[i] + eps * v[i];
  grad(net, pts, l2, gp);
  for (let i = 0; i < n; i++) p[i] = keep[i] - eps * v[i];
  grad(net, pts, l2, gm);
  p.set(keep);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = (gp[i] - gm[i]) / (2 * eps);
  return out;
}

/** Largest Hessian eigenvalue (in magnitude) by power iteration on Hessian-vector products. */
export function lambdaMax(net: Net, pts: Pt[], l2: number, iters = 40, seed = 3) {
  const r = rng(seed), n = net.p.length;
  let v = new Float64Array(n).map(() => r.gauss()), lam = 0;
  const norm = (a: Float64Array) => Math.sqrt(a.reduce((s, x) => s + x * x, 0)) || 1;
  let nv = norm(v); v = v.map((x) => x / nv);
  for (let k = 0; k < iters; k++) {
    const w = hvp(net, pts, l2, v);
    lam = v.reduce((s, x, i) => s + x * w[i], 0); // Rayleigh quotient
    nv = norm(w); v = w.map((x) => x / nv);
  }
  return lam;
}

/** Two random directions, each scaled block by block to the norm of the weights it moves
    (filter normalisation), so a unit step means the same everywhere in the network. */
export function directions(net: Net, seed: number): [Float64Array, Float64Array] {
  const r = rng(seed), H = net.H, n = net.p.length;
  const blocks: number[][] = H === 0 ? [[0, 1, 2]] : [...Array.from({ length: H }, (_, k) => [2 * k, 2 * k + 1, 2 * H + k]), [...Array.from({ length: H }, (_, k) => 3 * H + k), 4 * H]];
  const make = () => {
    const d = new Float64Array(n).map(() => r.gauss());
    for (const b of blocks) {
      const dn = Math.sqrt(b.reduce((s, i) => s + d[i] ** 2, 0)) || 1, wn = Math.sqrt(b.reduce((s, i) => s + net.p[i] ** 2, 0));
      for (const i of b) d[i] *= Math.max(wn, 0.5) / dn; // a floor, so a unit whose weights are near zero still moves
    }
    return d;
  };
  return [make(), make()];
}

/** One row j of the slice grid, written into out (G×G); weights are taken from base, net is scratch. */
export function sliceRow(base: Float64Array, net: Net, pts: Pt[], l2: number, d1: Float64Array, d2: Float64Array, G: number, j: number, out: Float64Array, range = 1) {
  const b = -range + (2 * range * j) / (G - 1);
  for (let i = 0; i < G; i++) {
    const a = -range + (2 * range * i) / (G - 1);
    for (let k = 0; k < base.length; k++) net.p[k] = base[k] + a * d1[k] + b * d2[k];
    out[j * G + i] = objective(net, pts, l2);
  }
}

/** The objective on a G×G grid through the current weights: p + a·d1 + b·d2, a, b ∈ [−range, range]. */
export function slice(net: Net, pts: Pt[], l2: number, d1: Float64Array, d2: Float64Array, G = 15, range = 1) {
  const keep = net.p.slice(), out = new Float64Array(G * G);
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const a = -range + (2 * range * i) / (G - 1), b = -range + (2 * range * j) / (G - 1);
    for (let k = 0; k < keep.length; k++) net.p[k] = keep[k] + a * d1[k] + b * d2[k];
    out[j * G + i] = objective(net, pts, l2);
  }
  net.p.set(keep);
  return out;
}

/* ---- data ---- */
export function preset(name: 'blobs' | 'ring' | 'spiral', seed = 3): Pt[] {
  const r = rng(seed), pts: Pt[] = [];
  if (name === 'blobs') {
    for (let i = 0; i < 40; i++) pts.push({ x: -0.42 + r.gauss() * 0.2, y: -0.25 + r.gauss() * 0.2, c: 0 });
    for (let i = 0; i < 40; i++) pts.push({ x: 0.4 + r.gauss() * 0.2, y: 0.3 + r.gauss() * 0.2, c: 1 });
  } else if (name === 'ring') {
    for (let i = 0; i < 44; i++) { const a = r() * 2 * Math.PI, d = 0.28 * Math.sqrt(r()); pts.push({ x: d * Math.cos(a), y: d * Math.sin(a), c: 1 }); }
    for (let i = 0; i < 56; i++) { const a = r() * 2 * Math.PI, d = 0.62 + r.gauss() * 0.06; pts.push({ x: d * Math.cos(a), y: d * Math.sin(a), c: 0 }); }
  } else {
    for (let k = 0; k < 2; k++) for (let i = 0; i < 55; i++) {
      const t = 0.15 + (i / 55) * 2.6, a = t * 2.2 + k * Math.PI, d = t * 0.31;
      pts.push({ x: d * Math.cos(a) + r.gauss() * 0.025, y: d * Math.sin(a) + r.gauss() * 0.025, c: k as 0 | 1 });
    }
  }
  return pts;
}

/** Marching squares on a (n×n) corner grid of p over [0, size]²: segments of the p = ½ line. */
export function contour(P: Float32Array | Float64Array, n: number, size: number) {
  const s = size / (n - 1), lerp = (a: number, b: number) => (0.5 - a) / (b - a || 1e-9);
  let d = '';
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = P[j * n + i], b = P[j * n + i + 1], c = P[(j + 1) * n + i + 1], e = P[(j + 1) * n + i];
    const q: number[][] = [];
    if ((a > 0.5) !== (b > 0.5)) q.push([(i + lerp(a, b)) * s, j * s]);
    if ((b > 0.5) !== (c > 0.5)) q.push([(i + 1) * s, (j + lerp(b, c)) * s]);
    if ((e > 0.5) !== (c > 0.5)) q.push([(i + lerp(e, c)) * s, (j + 1) * s]);
    if ((a > 0.5) !== (e > 0.5)) q.push([i * s, (j + lerp(a, e)) * s]);
    for (let k = 0; k + 1 < q.length; k += 2) d += `M${q[k][0].toFixed(3)} ${q[k][1].toFixed(3)}L${q[k + 1][0].toFixed(3)} ${q[k + 1][1].toFixed(3)}`;
  }
  return d;
}

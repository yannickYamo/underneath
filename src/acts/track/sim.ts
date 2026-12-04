/* A constant-velocity Kalman filter tracking a walker from radar. Like a real radar, it measures
   range better than bearing: the noise is an ellipse whose long axis lies across the line of sight.
   The filter knows that shape, linearised at its predicted position. */
import { rng } from '../../lib/num';

export const WX = 24, WY = 16, DT = 0.1; // street in metres, radar at 10 Hz by default
export const BUS = { x0: 13.5, x1: 22.5, y0: 5.3, y1: 7.6, z0: 0.3, z1: 2.5 };
export const SENSOR: [number, number] = [6.4, 9.3];
export const K95 = Math.sqrt(5.991); // 2.448: the 95% point of χ² with two degrees of freedom, square-rooted

export type M = number[][];
type V2 = [number, number];
const mul = (A: M, B: M) => A.map((r) => B[0].map((_, j) => r.reduce((s, v, k) => s + v * B[k][j], 0)));
const tr = (A: M) => A[0].map((_, j) => A.map((r) => r[j]));
const add = (A: M, B: M) => A.map((r, i) => r.map((v, j) => v + B[i][j]));
const mv = (A: M, x: number[]) => A.map((r) => r.reduce((s, v, k) => s + v * x[k], 0));
export const Fm = (dt: number): M => [[1, 0, dt, 0], [0, 1, 0, dt], [0, 0, 1, 0], [0, 0, 0, 1]];
// white-acceleration noise: q is the spectral density of the walker's random acceleration (m²/s³)
export const Qm = (q: number, dt: number): M => { const a = (q * dt ** 3) / 3, b = (q * dt ** 2) / 2, c = q * dt; return [[a, 0, b, 0], [0, a, 0, b], [b, 0, c, 0], [0, b, 0, c]]; };

/** Eigen-decomposition of a symmetric 2×2 (the position block of P): eigenvalues l1 ≥ l2 and the
    angle th of the first eigenvector (cos th, sin th); the second is (−sin th, cos th). */
export const ell = (P: M) => { const a = P[0][0], b = P[0][1], c = P[1][1], m = (a + c) / 2, d = Math.hypot((a - c) / 2, b); return { l1: m + d, l2: Math.max(1e-12, m - d), th: 0.5 * Math.atan2(2 * b, a - c) }; };

/** Along- and across-ray standard deviations for overall σ and shape ρ = across/along, keeping
    the total variance at 2σ² so the raw distance error stays σ√2. */
export const sigmas = (sigma: number, rho: number) => { const a = sigma * Math.sqrt(2 / (1 + rho * rho)); return { along: a, across: rho * a }; };
/** The measurement covariance at bearing phi. */
export function Rmat(sigma: number, rho: number, phi: number): M {
  const { along, across } = sigmas(sigma, rho), c = Math.cos(phi), s = Math.sin(phi), A = along ** 2, C = across ** 2;
  return [[c * c * A + s * s * C, c * s * (A - C)], [c * s * (A - C), s * s * A + c * c * C]];
}
export const bearing = (p: number[]) => Math.atan2(p[1] - SENSOR[1], p[0] - SENSOR[0]);

/** Kalman correction of (x, P) by report z with 2×2 covariance R. */
function correct(x: number[], P: M, z: number[], R: M) {
  const a = P[0][0] + R[0][0], b = P[0][1] + R[0][1], c = P[1][1] + R[1][1], det = a * c - b * b;
  const Si = [[c / det, -b / det], [-b / det, a / det]];
  const K = mul(P.map((r) => [r[0], r[1]]), Si), y = [z[0] - x[0], z[1] - x[1]];
  const x2 = x.map((v, i) => v + K[i][0] * y[0] + K[i][1] * y[1]);
  const KHP = mul(K, [P[0], P[1]]);
  let P2 = P.map((r, i) => r.map((v, j) => v - KHP[i][j]));
  P2 = P2.map((r, i) => r.map((v, j) => (v + P2[j][i]) / 2));
  return { x: x2, P: P2, K };
}

/** One covariance step for a seen walker: predict, then correct. Returns P and the gain K (4×2). */
export function riccatiStep(P: M, q: number, R: M, dt: number) {
  const F = Fm(dt), Pp = add(mul(mul(F, P), tr(F)), Qm(q, dt));
  const r = correct([0, 0, 0, 0], Pp, [0, 0], R);
  return { P: r.P, K: r.K };
}
/** The fixed point of the Riccati recursion for a fixed R, found by iterating until P stops moving. */
export function steadyState(q: number, R: M, dt: number, p0 = 1) {
  let P: M = [[p0 * p0, 0, 0, 0], [0, p0 * p0, 0, 0], [0, 0, 4, 0], [0, 0, 0, 4]], K: M = [[0, 0], [0, 0]], it = 0;
  for (; it < 20000; it++) {
    const r = riccatiStep(P, q, R, dt), f = P.flat();
    const ch = Math.max(...r.P.flat().map((v, i) => Math.abs(v - f[i])));
    P = r.P; K = r.K;
    if (ch < 1e-13) break;
  }
  return { P, K, iters: it + 1 };
}
/** The gain's 2×2 position block projected on direction phi: how far a report off along it moves the guess along it. */
export const gainAlong = (K: M, phi: number) => { const c = Math.cos(phi), s = Math.sin(phi); return c * (K[0][0] * c + K[0][1] * s) + s * (K[1][0] * c + K[1][1] * s); };

export class TrackSim {
  noise = 1; rho = 3; q = 0.3; rA = 1; dt = DT; drop = 0; p0 = 1;
  rTouched = false; bus = false; auto = true; dragging = false;
  target: V2 | null = null; t = 0; n = 0; truth: V2 = [9, 4];
  meas: { p: V2; t: number }[] = []; trail: V2[] = []; avgTrail: V2[] = []; estTrail: V2[] = [];
  est: number[] | null = null; P: M | null = null; K: M = [[0, 0], [0, 0]]; avg: V2 | null = null;
  hidden = false; hiddenFor = 0; err: { raw: number | null; avg: number | null; kf: number | null }[] = [];
  cov: boolean[] = []; // was the truth inside the 95% region, per tick (last 600)
  rnd = rng(42);
  constructor(seed = 42) { this.rnd = rng(seed); }

  coverage() { return this.cov.length ? this.cov.filter(Boolean).length / this.cov.length : NaN; }
  /** Start the filter again from the next report, with initial position σ p0 (m). */
  resetFilter() { this.est = null; this.P = null; this.estTrail = []; this.err = []; this.cov = []; }
  /** The covariance the filter assumes for a report at the given position. */
  assumedR(p: number[]) { return Rmat(this.rA, this.rho, bearing(p)); }
  path(t: number): V2 { return [12 + 9 * Math.sin(0.1 * t), 8 + 5.5 * Math.sin(0.21 * t + 0.6)]; }
  inBus(x: number, y: number) { return x > BUS.x0 && x < BUS.x1 && y > BUS.y0 && y < BUS.y1; }
  occluded(p: V2) {
    if (!this.bus) return false;
    for (let k = 1; k < 40; k++) { const u = k / 40; if (this.inBus(SENSOR[0] + (p[0] - SENSOR[0]) * u, SENSOR[1] + (p[1] - SENSOR[1]) * u)) return true; }
    return false;
  }
  /** One radar tick. */
  step() {
    const dt = this.dt;
    this.t += dt; this.n++;
    const target = this.dragging ? this.target : this.auto ? this.path(this.t) : null;
    if (target) {
      const dx = target[0] - this.truth[0], dy = target[1] - this.truth[1], d = Math.hypot(dx, dy), vmax = this.dragging ? 3 : 1.8;
      if (d > 1e-6) { const m = Math.min(d, vmax * dt); this.truth = [this.truth[0] + (dx / d) * m, this.truth[1] + (dy / d) * m]; }
    }
    this.hidden = this.occluded(this.truth);
    this.hiddenFor = this.hidden ? this.hiddenFor + dt : 0;
    let z: V2 | null = null;
    if (!this.hidden && this.rnd() >= this.drop) {
      const phi = bearing(this.truth), { along, across } = sigmas(this.noise, this.rho), a = along * this.rnd.gauss(), b = across * this.rnd.gauss();
      z = [this.truth[0] + a * Math.cos(phi) - b * Math.sin(phi), this.truth[1] + a * Math.sin(phi) + b * Math.cos(phi)];
      this.meas.push({ p: z, t: this.t });
    }
    this.meas = this.meas.filter((m) => this.t - m.t < 3);
    // moving average of the last 1.5 s of reports
    const recent = this.meas.filter((m) => this.t - m.t < 1.5);
    if (recent.length) this.avg = [recent.reduce((s, m) => s + m.p[0], 0) / recent.length, recent.reduce((s, m) => s + m.p[1], 0) / recent.length];
    // Kalman: predict, then correct when a report arrives
    if (!this.est || !this.P) {
      if (z) { const v0 = this.p0 * this.p0; this.est = [z[0], z[1], 0, 0]; this.P = [[v0, 0, 0, 0], [0, v0, 0, 0], [0, 0, 4, 0], [0, 0, 0, 4]]; }
    } else {
      const F = Fm(dt);
      this.est = mv(F, this.est); this.P = add(mul(mul(F, this.P), tr(F)), Qm(this.q, dt));
      if (z) { const r = correct(this.est, this.P, z, this.assumedR(this.est)); this.est = r.x; this.P = r.P; this.K = [r.K[0], r.K[1]]; }
      else this.K = [[0, 0], [0, 0]];
    }
    if (this.est && this.P) {
      const P = this.P, dx = this.truth[0] - this.est[0], dy = this.truth[1] - this.est[1], det = P[0][0] * P[1][1] - P[0][1] ** 2;
      this.cov.push((P[1][1] * dx * dx - 2 * P[0][1] * dx * dy + P[0][0] * dy * dy) / det < 5.991);
      if (this.cov.length > 600) this.cov.shift();
    }
    const d2 = (p: number[] | null) => (p ? (p[0] - this.truth[0]) ** 2 + (p[1] - this.truth[1]) ** 2 : null);
    this.err.push({ raw: d2(z), avg: d2(this.avg), kf: d2(this.est) }); if (this.err.length > 200) this.err.shift();
    this.trail.push([...this.truth]); if (this.trail.length > 60) this.trail.shift();
    if (this.avg) { this.avgTrail.push([...this.avg]); if (this.avgTrail.length > 40) this.avgTrail.shift(); }
    if (this.est) { this.estTrail.push([this.est[0], this.est[1]]); if (this.estTrail.length > 40) this.estTrail.shift(); }
  }
  rms(k: 'raw' | 'avg' | 'kf') { const v = this.err.map((e) => e[k]).filter((x): x is number => x != null); return v.length ? Math.sqrt(v.reduce((s, x) => s + x, 0) / v.length) : NaN; }
  /** Prediction n ticks ahead: mean and covariance. */
  ahead(n: number) {
    if (!this.est || !this.P) return null;
    const F = Fm(n * this.dt);
    return { x: mv(F, this.est), P: add(mul(mul(F, this.P), tr(F)), Qm(this.q, n * this.dt)) };
  }
}

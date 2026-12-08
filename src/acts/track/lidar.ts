/* A roadside lidar on a pole, scanning the street in horizontal rows, and a Kalman filter that
   follows a walker from its detections. A detection needs at least three rows on the walker; a
   bus can hide some or all of them; the sensor's processor can aim a dense region of rows at the
   filter's prediction. All lengths in metres, angles in radians. */
import { rng } from '../../lib/num';

export const DEG = Math.PI / 180;
/* Two streets crossing in front of the pole; the sensor looks down the diagonal between them. */
export const RANGE = 92;                     // metres drawn
export const ROAD = { a: 27, b: 39 };        // each street spans this band, along x and along y
export const BUS = { x0: 44, x1: 56, y0: 33.2, y1: 35.8, h: 3.1 };
export const WALKER_H = 1.7, WALKER_R = 0.3;
export const AZ = 30 * DEG;                 // half the horizontal field of view (60° in all)
export const AZC = 45 * DEG;                // where the sensor looks: down the diagonal
export const EL_TOP = 2 * DEG, EL_BOT = 32 * DEG; // rows from 2° to 32° below the horizon
export const BUDGET = 600_000;              // points a second the sensor can fire
export const MIN_ROWS = 3;                  // rows on a person needed for a detection
export const RR = 0.1 * DEG;                // row spacing inside the aimed window
export const CONF = 0.95;                   // the ring holds the walker with this probability
export const K95 = Math.sqrt(-2 * Math.log(1 - CONF)); // its radius in standard deviations (2 degrees of freedom)
export const DROP = 400;                    // m²: a track whose position variance (trace) outgrows this is dropped
/** while hidden, the walker may carry on, stop, or turn back: three guesses, as multiples of the last velocity */
export const GUESSES = [{ s: 1, name: 'carried on' }, { s: 0, name: 'stopped' }, { s: -1, name: 'turned back' }] as const;
export const REACQ = 0.2;                   // seconds unseen after which a detection is a return, to be matched to the ID

export type M = number[][];
type V2 = [number, number];
const mul = (A: M, B: M) => A.map((r) => B[0].map((_, j) => r.reduce((s, v, k) => s + v * B[k][j], 0)));
const tr = (A: M) => A[0].map((_, j) => A.map((r) => r[j]));
const add = (A: M, B: M) => A.map((r, i) => r.map((v, j) => v + B[i][j]));
const mv = (A: M, x: number[]) => A.map((r) => r.reduce((s, v, k) => s + v * x[k], 0));
export const Fm = (dt: number): M => [[1, 0, dt, 0], [0, 1, 0, dt], [0, 0, 1, 0], [0, 0, 0, 1]];
export const Qm = (q: number, dt: number): M => { const a = (q * dt ** 3) / 3, b = (q * dt ** 2) / 2, c = q * dt; return [[a, 0, b, 0], [0, a, 0, b], [b, 0, c, 0], [0, b, 0, c]]; };
/** Eigenvalues l1 ≥ l2 of the 2×2 position block and the angle of the first eigenvector. */
export const ell = (P: M) => { const a = P[0][0], b = P[0][1], c = P[1][1], m = (a + c) / 2, d = Math.hypot((a - c) / 2, b); return { l1: m + d, l2: Math.max(1e-12, m - d), th: 0.5 * Math.atan2(2 * b, a - c) }; };

/* Depth is time: a shot's echo returns after t = 2d/c, so d = ct/2, and the next shot must wait for it.
   Waiting for echoes from D_MAX metres caps the sensor at c/(2·D_MAX) shots a second: that is the budget. */
export const C_LIGHT = 299_792_458, D_MAX = 250;
export const shotsFor = (dMax: number) => C_LIGHT / (2 * dMax);

/** The angle a person spans when their feet are seen at depression el from a pole of height h. */
export const spanAt = (el: number, h: number) => el - Math.atan2(h - WALKER_H, h / Math.tan(el));
/** The same number of rows as the even scan, respaced so that a person holds k rows at every distance:
    the gap at each angle is a k-th of what a person spans there, with k = R / ∫ dθ / L(θ). `n` is the
    number of rows a far person then holds, the same at every distance. */
export function matchedRows(f: number, h: number) {
  const R = (EL_BOT - EL_TOP) / uniformRes(f), M = 2000, dθ = (EL_BOT - EL_TOP) / M;
  const cum = [0]; for (let i = 0; i < M; i++) cum.push(cum[i] + dθ / spanAt(EL_TOP + (i + 0.5) * dθ, h));
  const k = R / cum[M], rows: number[] = [];
  // row i sits where k·∫dθ/L reaches i: equal steps in "rows on a person", not in angle
  for (let i = 0, j = 0; i <= Math.floor(R + 1e-9); i++) {
    while (j < M && k * cum[j + 1] < i) j++;
    if (j >= M) break;
    rows.push(EL_TOP + (j + (i / k - cum[j]) / (cum[j + 1] - cum[j])) * dθ);
  }
  // a person's head is seen at a flatter angle than their feet, where the rows are denser: far away they hold k·(h/H)·ln(h/(h−H)) rows
  return { rows, k, n: k * (h / WALKER_H) * Math.log(h / (h - WALKER_H)) };
}

/** Finest uniform resolution the budget allows over the whole field at frame rate f. */
export const uniformRes = (f: number) => Math.sqrt((2 * AZ * (EL_BOT - EL_TOP)) / (BUDGET / f));

/** The angular window (azimuth and depression) covering the 95% region of a ground estimate. */
export function roiOf(m: number[], P: M, h: number) {
  const e = ell(P), a = K95 * Math.sqrt(e.l1) + WALKER_R, r = Math.hypot(m[0], m[1]);
  const az = Math.atan2(m[1], m[0]), daz = Math.min(AZ, Math.atan2(a, Math.max(r, 1)) + 0.5 * DEG);
  const near = Math.max(1, r - a), far = r + a;
  // the window is capped at 4° × 4°: past that the doubt is too wide for aiming to pay
  let el0 = Math.atan2(h - WALKER_H - 0.3, far), el1 = Math.atan2(h, near);
  const mid = (el0 + el1) / 2, cap = 2 * DEG;
  if (el1 - el0 > 2 * cap) { el0 = mid - cap; el1 = mid + cap; }
  return { az0: az - Math.min(daz, cap), az1: az + Math.min(daz, cap), el0, el1 };
}
export type Roi = ReturnType<typeof roiOf>;
/** Points a second used by a scan with base resolution rb everywhere and rr inside the window. */
export function pointsPerSecond(f: number, rb: number, roi: Roi | null, rr: number) {
  const whole = 2 * AZ * (EL_BOT - EL_TOP);
  if (!roi) return (f * whole) / (rb * rb);
  const w = (roi.az1 - roi.az0) * (roi.el1 - roi.el0);
  return f * ((whole - w) / (rb * rb) + w / (rr * rr));
}

/** Does the ray from the sensor (0,0,h) to the point (x,y,z) pass through the bus? */
export function blocked(x: number, y: number, z: number, h: number) {
  // walk along the ground track of the ray and test the height of the ray over the bus footprint
  for (let k = 1; k < 80; k++) {
    const u = k / 80, gx = x * u, gy = y * u;
    if (gx > BUS.x0 && gx < BUS.x1 && gy > BUS.y0 && gy < BUS.y1 && h + (z - h) * u < BUS.h) return true;
  }
  return false;
}

/** The depression angles of the rows that cross a walker at ground point p, and which of them the bus hides. */
export function rowsOn(p: V2, h: number, res: (az: number, el: number) => number, fixed?: number[]) {
  const d = Math.hypot(p[0], p[1]), az = Math.atan2(p[1], p[0]);
  const out: { el: number; z: number; hidden: boolean }[] = [];
  if (Math.abs(az - AZC) > AZ || d < 1) return out;
  const top = Math.atan2(h - WALKER_H, d), bot = Math.atan2(h, d); // depression to the head and to the feet
  if (fixed) { for (const e of fixed) if (e >= top - 1e-12 && e <= Math.min(bot, EL_BOT) + 1e-12) { const z = h - d * Math.tan(e); out.push({ el: e, z, hidden: blocked(p[0], p[1], z, h) }); } return out; }
  let el = Math.max(EL_TOP, top);
  // the rows sit on a lattice of the local resolution, counted from the top of the field
  const r0 = res(az, el); el = EL_TOP + Math.ceil((el - EL_TOP) / r0 - 1e-9) * r0;
  while (el <= Math.min(bot, EL_BOT) + 1e-12) {
    const z = h - d * Math.tan(el);
    out.push({ el, z, hidden: blocked(p[0], p[1], z, h) });
    el += res(az, el);
  }
  return out;
}

export class LidarTrack {
  h = 6; f = 100; q = 0.4; sz = 0.25; steer = false; matched = false; bus = true; dragging = false;
  private mKey = ''; private mRows: number[] = []; mK = 0;
  /** the distance-matched rows, when that pattern is on and the rows are not being aimed */
  pattern() { if (!this.matched || this.steer) return undefined; const key = `${this.f}|${this.h}`; if (key !== this.mKey) { const m = matchedRows(this.f, this.h); this.mKey = key; this.mRows = m.rows; this.mK = m.n; } return this.mRows; }
  target: V2 | null = null; t = 0; truth: V2 = [22, 40.5]; seen = 0;
  est: number[] | null = null; P: M | null = null; K = 0; last: ReturnType<typeof rowsOn> = [];
  meas: { p: V2; t: number }[] = []; trail: V2[] = []; estTrail: V2[] = []; lostFor = 0; err: number[] = [];
  /** the ID on the track, the next one to give, and the last return: how long unseen, how many standard deviations out, kept or not */
  id = 0; nextId = 1; back: { gap: number; m: number; kept: boolean; guess: number } | null = null; lastZ = -Infinity;
  /** the estimate at the last detection: where the three guesses start from */
  seenAt: { p: V2; v: V2 } | null = null;
  rnd = rng(7);
  get dt() { return 1 / this.f; }
  /** Base resolution: what the budget leaves for the rest of the field once the window takes its share. */
  baseRes(roi: Roi | null, rr = RR) {
    if (!roi) return uniformRes(this.f);
    const whole = 2 * AZ * (EL_BOT - EL_TOP), w = (roi.az1 - roi.az0) * (roi.el1 - roi.el0);
    const left = BUDGET / this.f - w / (rr * rr);
    return left > 0 ? Math.sqrt((whole - w) / left) : 2 * DEG;
  }
  roi() { return this.steer && this.est && this.P ? roiOf(this.est, this.P, this.h) : null; }
  resAt(roi: Roi | null) {
    const rb = Math.max(this.baseRes(roi), uniformRes(this.f)), rr = RR;
    return (az: number, el: number) => (roi && az >= roi.az0 && az <= roi.az1 && el >= roi.el0 && el <= roi.el1 ? rr : rb);
  }
  path(t: number): V2 { return [50 + 32 * Math.sin(0.07 * t - 0.9), 40.6 + 0.6 * Math.sin(0.31 * t)]; }
  /** drop the track: the next detection starts a new one, with a new ID */
  drop() { this.est = null; this.P = null; this.estTrail = []; this.lostFor = 0; this.seenAt = null; }
  reset() { this.drop(); this.err = []; this.id = 0; this.nextId = 1; this.back = null; }
  /** count IDs afresh from the track there is now */
  renumber() { this.nextId = this.est ? 2 : 1; this.id = this.est ? 1 : 0; this.back = null; }
  private start(z: V2) {
    this.est = [z[0], z[1], 0, 0]; this.P = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 4, 0], [0, 0, 0, 4]];
    this.id = this.nextId++; this.lostFor = 0; this.estTrail = []; this.seenAt = { p: [z[0], z[1]], v: [0, 0] };
  }
  step() {
    const dt = this.dt; this.t += dt;
    const goal = this.dragging ? this.target : this.path(this.t);
    if (goal) {
      const dx = goal[0] - this.truth[0], dy = goal[1] - this.truth[1], d = Math.hypot(dx, dy), vmax = this.dragging ? 4 : 2.2;
      if (d > 1e-6) { const m = Math.min(d, vmax * dt); this.truth = [this.truth[0] + (dx / d) * m, this.truth[1] + (dy / d) * m]; }
    }
    const roi = this.roi();
    this.last = rowsOn(this.truth, this.h, this.resAt(roi), this.pattern()).map((r) => (this.bus ? r : { ...r, hidden: false }));
    this.seen = this.last.filter((r) => !r.hidden).length;
    let z: V2 | null = null;
    if (this.seen >= MIN_ROWS) {
      // the cluster's centre: closer for more rows, noise σ / √(rows/3)
      const s = this.sz / Math.sqrt(this.seen / MIN_ROWS);
      z = [this.truth[0] + s * this.rnd.gauss(), this.truth[1] + s * this.rnd.gauss()];
      this.meas.push({ p: z, t: this.t });
    }
    this.meas = this.meas.filter((m) => this.t - m.t < 2.5);
    const gap = this.t - this.lastZ;
    if (z) this.lastZ = this.t;
    if (!this.est || !this.P) {
      if (z) { if (this.id) this.back = { gap, m: Infinity, kept: false, guess: -1 }; this.start(z); }
    } else {
      const F = Fm(dt);
      this.est = mv(F, this.est); this.P = add(mul(mul(F, this.P), tr(F)), Qm(this.q, dt));
      if (z) {
        const s = this.sz / Math.sqrt(this.seen / MIN_ROWS), R = s * s, P = this.P;
        const a = P[0][0] + R, b = P[0][1], c = P[1][1] + R, det = a * c - b * b, Si = [[c / det, -b / det], [-b / det, a / det]];
        const y = [z[0] - this.est[0], z[1] - this.est[1]];
        // a return after being unseen is the same person only if it lands inside the gate: a Mahalanobis test on
        // S = P + R0, with R0 the noise of a detection that just clears the bar of MIN_ROWS rows (the gate drawn in the scene)
        const R0 = this.sz * this.sz, ga = P[0][0] + R0, gc = P[1][1] + R0, gd = ga * gc - b * b;
        const back = gap > REACQ;
        let m = 0;
        if (back) {
          // each guess moves the last estimate on by s·v for the time unseen; the return is matched to the nearest
          const mah = (u: number[]) => Math.sqrt((gc * u[0] * u[0] - 2 * b * u[0] * u[1] + ga * u[1] * u[1]) / gd);
          const A = this.seenAt ?? { p: [this.est[0], this.est[1]] as V2, v: [this.est[2], this.est[3]] as V2 };
          let best = 0; m = Infinity;
          GUESSES.forEach((g, i) => {
            const q = [A.p[0] + g.s * A.v[0] * gap, A.p[1] + g.s * A.v[1] * gap], mi = mah([z[0] - q[0], z[1] - q[1]]);
            if (mi < m) { m = mi; best = i; }
          });
          const g = GUESSES[best];
          if (m <= K95 && g.s !== 1) { // that guess becomes the estimate the detection corrects
            this.est = [A.p[0] + g.s * A.v[0] * gap, A.p[1] + g.s * A.v[1] * gap, g.s * A.v[0], g.s * A.v[1]];
            y[0] = z[0] - this.est[0]; y[1] = z[1] - this.est[1];
          }
          this.back = { gap, m, kept: m <= K95, guess: best };
        }
        if (back && m > K95) { this.start(z); this.K = 0; } else {
          const K = mul(P.map((r) => [r[0], r[1]]), Si);
          this.est = this.est.map((v, i) => v + K[i][0] * y[0] + K[i][1] * y[1]);
          const KHP = mul(K, [P[0], P[1]]);
          const P2 = P.map((r, i) => r.map((v, j) => v - KHP[i][j]));
          this.P = P2.map((r, i) => r.map((v, j) => (v + P2[j][i]) / 2));
          this.K = (K[0][0] + K[1][1]) / 2; this.lostFor = 0;
          this.seenAt = { p: [this.est[0], this.est[1]], v: [this.est[2], this.est[3]] };
        }
      } else { this.K = 0; this.lostFor += dt; }
      // a track whose doubt outgrows the street is dropped and found again from scratch
      if (this.P && this.P[0][0] + this.P[1][1] > DROP) this.drop();
    }
    if (this.est) { this.err.push(Math.hypot(this.est[0] - this.truth[0], this.est[1] - this.truth[1])); if (this.err.length > 100) this.err.shift(); }
    this.trail.push([...this.truth]); if (this.trail.length > 50) this.trail.shift();
    if (this.est) { this.estTrail.push([this.est[0], this.est[1]]); if (this.estTrail.length > 50) this.estTrail.shift(); }
  }
  rms() { return this.err.length ? Math.sqrt(this.err.reduce((s, e) => s + e * e, 0) / this.err.length) : NaN; }
}

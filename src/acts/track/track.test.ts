/* Run: npx tsx src/acts/track/track.test.ts */
import { assert } from './check';
import { TrackSim, ell, steadyState, K95, gainAlong, bearing, Rmat, riccatiStep } from './sim';
import { rng } from '../../lib/num';

let n = 0;
const ok = (name: string, f: () => void) => { f(); n++; console.log('ok', name); };

const spd = (P: number[][]) => {
  // symmetric, and positive-definite by Cholesky
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if (Math.abs(P[i][j] - P[j][i]) > 1e-9) return false;
  const L = P.map(() => [0, 0, 0, 0]);
  for (let i = 0; i < 4; i++) for (let j = 0; j <= i; j++) {
    let s = P[i][j];
    for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
    if (i === j) { if (s <= 0) return false; L[i][i] = Math.sqrt(s); } else L[i][j] = s / L[j][j];
  }
  return true;
};

ok('P stays symmetric positive-definite (walk, bus, dropouts, odd tuning)', () => {
  for (const [q, rA, drop, rate] of [[0.3, 1, 0, 10], [10, 0.1, 0.5, 20], [0.03, 3, 0.2, 2]]) {
    const S = new TrackSim(7); S.q = q; S.rA = rA; S.drop = drop; S.dt = 1 / rate; S.bus = true;
    for (let i = 0; i < 3000; i++) { S.step(); if (S.P) assert.ok(spd(S.P), `step ${i}`); }
  }
});

ok('filter RMS beats raw RMS on a seeded walk', () => {
  for (const noise of [0.5, 1, 2]) {
    const S = new TrackSim(3); S.noise = noise; S.rA = noise; S.rho = 1; // raw σ√2 holds for any ρ; ρ = 1 keeps the check exact
    for (let i = 0; i < 2000; i++) S.step();
    const raw = S.rms('raw'), kf = S.rms('kf');
    assert.ok(kf < 0.8 * raw, `σ=${noise}: filter ${kf} vs raw ${raw}`);
    // and raw RMS distance is σ√2 for two-dimensional Gaussian noise
    assert.ok(Math.abs(raw / (noise * Math.SQRT2) - 1) < 0.15, `raw ${raw} vs σ√2 ${noise * Math.SQRT2}`);
  }
});

ok('the 95% ellipse (2.448·√λ along the eigenvectors) holds about 95% of samples', () => {
  const r = rng(5);
  for (const P of [[[2, 0.9], [0.9, 1]], [[0.3, -0.2], [-0.2, 0.5]], [[4, 0], [0, 0.04]]]) {
    const e = ell(P);
    // eigenvectors really are eigenvectors: P v = λ v
    const v1 = [Math.cos(e.th), Math.sin(e.th)], v2 = [-Math.sin(e.th), Math.cos(e.th)];
    for (const [v, l] of [[v1, e.l1], [v2, e.l2]] as const) {
      const Pv = [P[0][0] * v[0] + P[0][1] * v[1], P[1][0] * v[0] + P[1][1] * v[1]];
      assert.ok(Math.hypot(Pv[0] - l * v[0], Pv[1] - l * v[1]) < 1e-12);
    }
    // sample N(0, P) via its eigenvectors, count those inside the ellipse
    let inside = 0; const N = 40000;
    for (let i = 0; i < N; i++) {
      const a = Math.sqrt(e.l1) * r.gauss(), b = Math.sqrt(e.l2) * r.gauss();
      const x = a * v1[0] + b * v2[0], y = a * v1[1] + b * v2[1];
      const u = (x * v1[0] + y * v1[1]) / (K95 * Math.sqrt(e.l1)), w = (x * v2[0] + y * v2[1]) / (K95 * Math.sqrt(e.l2));
      if (u * u + w * w < 1) inside++;
    }
    assert.ok(Math.abs(inside / N - 0.95) < 0.006, `coverage ${inside / N}`);
  }
  // and on the live filter: truth falls inside the 95% region about 95% of the time
  const S = new TrackSim(11); S.auto = true; let hit = 0, tot = 0;
  for (let i = 0; i < 6000; i++) {
    S.step();
    if (i < 100 || !S.P || !S.est) continue;
    const P = S.P, dx = S.truth[0] - S.est[0], dy = S.truth[1] - S.est[1], det = P[0][0] * P[1][1] - P[0][1] ** 2;
    const d2 = (P[1][1] * dx * dx - 2 * P[0][1] * dx * dy + P[0][0] * dy * dy) / det;
    tot++; if (d2 < 5.991) hit++;
  }
  assert.ok(hit / tot > 0.92, `live coverage ${hit / tot}`);
  // the sim's own running count agrees
  assert.ok(Math.abs(S.coverage() - hit / tot) < 0.02, `sim coverage ${S.coverage()}`);
});

ok('steady state: a still walker\'s gain settles on the Riccati fixed point', () => {
  const S = new TrackSim(2); S.auto = false; S.truth = [14, 4];
  // the filter linearises R at its own noisy estimate, so the live gain jitters around the fixed point: compare its average
  const Kavg = [[0, 0], [0, 0]];
  for (let i = 0; i < 1500; i++) { S.step(); if (i >= 1000) for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) Kavg[a][b] += S.K[a][b] / 500; }
  const ss = steadyState(S.q, Rmat(S.rA, S.rho, bearing(S.truth)), S.dt);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) assert.ok(Math.abs(Kavg[i][j] - ss.K[i][j]) < 0.01, `K[${i}][${j}] live mean ${Kavg[i][j]} vs fixed point ${ss.K[i][j]}`);
  // with R held exactly fixed, the recursion lands on the fixed point to machine precision
  let P = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 4, 0], [0, 0, 0, 4]], K = P;
  for (let i = 0; i < 3000; i++) { const r = riccatiStep(P, S.q, Rmat(S.rA, S.rho, bearing(S.truth)), S.dt); P = r.P; K = r.K; }
  assert.ok(Math.abs(K[0][0] - ss.K[0][0]) < 1e-9 && Math.abs(K[1][1] - ss.K[1][1]) < 1e-9);
  // the fixed point really is fixed
  const again = steadyState(S.q, Rmat(S.rA, S.rho, bearing(S.truth)), S.dt, 3);
  assert.ok(Math.abs(again.K[0][0] - ss.K[0][0]) < 1e-9, 'independent of P0');
  const al = gainAlong(ss.K, bearing(S.est!)), ac = gainAlong(ss.K, bearing(S.est!) + Math.PI / 2);
  assert.ok(al > ac && al < 1 && ac > 0, `trusts the report more along the ray (${al}) than across (${ac})`);
});

ok('the pool is long across the line of sight, where the radar is vaguest', () => {
  const S = new TrackSim(4); S.auto = false; S.truth = [18, 4];
  for (let i = 0; i < 600; i++) S.step();
  const e = ell(S.P!), phi = bearing(S.est!), across = phi + Math.PI / 2;
  const ang = Math.abs(Math.atan2(Math.sin(e.th - across), Math.cos(e.th - across)));
  assert.ok(Math.min(ang, Math.PI - ang) < 0.1, `long axis ${e.th} vs across-ray ${across}`);
  assert.ok(e.l1 > 2 * e.l2, `λ1 ${e.l1} λ2 ${e.l2}`);
});

console.log(`${n} checks passed`);

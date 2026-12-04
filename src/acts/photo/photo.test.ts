/* Run: npx tsx src/acts/photo/photo.test.ts */
const assert = { ok(c: boolean, msg: string) { if (!c) throw new Error(`check failed: ${msg}`); } };
import { breakEven, cost, energy, frob, frobDiff, layerCrop, rebuild, share, smaller, svd, symEig, symmetricPart, tail } from './svd';

let checks = 0;
const ok = (c: boolean, msg: string) => { assert.ok(c, msg); checks++; };
const close = (a: number, b: number, tol: number, msg: string) => ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);

let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
// a smooth "photo" plus noise, and a pure random matrix, at the page's size and a small one
const photo = (m: number, n: number) => Float64Array.from({ length: m * n }, (_, p) => { const i = (p / n) | 0, j = p % n; return 0.5 + 0.3 * Math.sin(i / 9) * Math.cos(j / 13) + 0.15 * (i > m / 2 && j < n / 3 ? 1 : 0) + 0.05 * rnd(); });
const random = (m: number, n: number) => Float64Array.from({ length: m * n }, () => rnd());
const cases: [string, Float64Array, number, number][] = [['photo 72×96', photo(72, 96), 72, 96], ['random 9×13', random(9, 13), 9, 13], ['random 20×20', random(20, 20), 20, 20]];

for (const [name, A, m, n] of cases) {
  const L = svd(A, m, n);
  // sorted, nonnegative
  for (let i = 1; i < L.length; i++) ok(L[i - 1].s >= L[i].s && L[i].s >= 0, `${name} σ sorted`);
  // reconstruction
  ok(frobDiff(A, rebuild(L, L.length, m, n)) <= 1e-6, `${name} Σσuvᵀ = A`);
  // U and V orthonormal (all m pairs)
  for (let a = 0; a < L.length; a++) for (let b = a; b < L.length; b++) {
    const uu = L[a].u.reduce((s, x, i) => s + x * L[b].u[i], 0), vv = L[a].v.reduce((s, x, i) => s + x * L[b].v[i], 0);
    close(uu, a === b ? 1 : 0, 1e-9, `${name} uᵀu`);
    if (L[a].s > 1e-9 && L[b].s > 1e-9) close(vv, a === b ? 1 : 0, 1e-9, `${name} vᵀv`);
  }
  // u_i = A v_i / σ_i
  for (const l of L) if (l.s > 1e-9) for (let i = 0; i < m; i++) { let s = 0; for (let j = 0; j < n; j++) s += A[i * n + j] * l.v[j]; close(s / l.s, l.u[i], 1e-8, `${name} u = Av/σ`); }
  // rank-k error = √(Σ tail σ²), and energy adds up
  for (const k of [1, 2, 4, Math.min(10, m), m]) {
    close(frobDiff(A, rebuild(L, k, m, n)), tail(L, k), 1e-8, `${name} ‖A−A_k‖_F = √Σσ² (k=${k})`);
    close(energy(L, k), 1 - (tail(L, k) / frob(A)) ** 2, 1e-9, `${name} energy (k=${k})`);
  }
  // eigenvalues of AᵀA are σ² (with eigenvectors v), and those of AAᵀ match σ² exactly
  for (const l of L) {
    const Av = new Float64Array(m); for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) Av[i] += A[i * n + j] * l.v[j];
    const AtAv = new Float64Array(n); for (let j = 0; j < n; j++) for (let i = 0; i < m; i++) AtAv[j] += A[i * n + j] * Av[i];
    const r = Math.sqrt(AtAv.reduce((s, x, j) => s + (x - l.s * l.s * l.v[j]) ** 2, 0));
    ok(r <= 1e-8 * Math.max(1, L[0].s ** 2), `${name} AᵀA v = σ² v`);
  }
  const AAt = new Float64Array(m * m);
  for (let i = 0; i < m; i++) for (let k = 0; k < m; k++) { let s = 0; for (let j = 0; j < n; j++) s += A[i * n + j] * A[k * n + j]; AAt[i * m + k] = s; }
  const ev = symEig(AAt, m).values.slice().sort((a, b) => b - a);
  ev.forEach((x, i) => close(x, L[i].s ** 2, 1e-8, `${name} eig(AAᵀ) = σ²`));
  // ‖A‖_F² = Σ σ², the shares of the single layers add up to the share kept, and they fall
  close(frob(A) ** 2, L.reduce((s, l) => s + l.s * l.s, 0), 1e-9, `${name} ‖A‖_F² = Σσ²`);
  { let acc = 0; for (let i = 0; i < L.length; i++) { acc += share(L, i); if (i) ok(share(L, i) <= share(L, i - 1) + 1e-12, `${name} shares fall`); close(share(L, i), L[i].s ** 2 / frob(A) ** 2, 1e-9, `${name} share = σ²/Σσ²`); } close(acc, 1, 1e-9, `${name} shares sum to 1`); close(acc, energy(L, L.length), 1e-9, `${name} shares = energy`); }
  // a layer is an outer product: the crop's entries are σ·u_p·v_q, and the crops of all layers add up to A
  { const i0 = 1, j0 = 2, h = 4, w = 5, sum = Array.from({ length: h }, () => new Float64Array(w));
    for (const l of L) { const C = layerCrop(l, i0, j0, h, w); for (let p = 0; p < h; p++) for (let q = 0; q < w; q++) { sum[p][q] += C[p][q]; if (l === L[0]) close(C[p][q], l.s * l.u[i0 + p] * l.v[j0 + q], 1e-12, `${name} crop entry`); } }
    for (let p = 0; p < h; p++) for (let q = 0; q < w; q++) close(sum[p][q], A[(i0 + p) * n + j0 + q], 1e-8, `${name} layers add up to the pixel`);
    // rank one: every 2×2 minor of a layer vanishes
    const C = layerCrop(L[0], i0, j0, h, w); for (let p = 1; p < h; p++) for (let q = 1; q < w; q++) ok(Math.abs(C[0][0] * C[p][q] - C[0][q] * C[p][0]) <= 1e-9 * L[0].s ** 2, `${name} layer is rank one`); }
  // storage: the ratio k(m+n+1)/(mn) passes 1 exactly at the break-even k
  { const kb = breakEven(m, n); ok(cost(Math.floor(kb), m, n) <= m * n && cost(Math.floor(kb) + 1, m, n) > m * n, `${name} break-even k`); }
  // spectral norm of the error is the first dropped weight: ‖A − A_k‖₂ = σ_{k+1}
  for (const k of [1, 3, Math.min(7, m - 1)]) {
    const Rk = rebuild(L, k, m, n), E = Float64Array.from(A, (x, p) => x - Rk[p]);
    close(svd(E, m, n)[0].s, L[k].s, 1e-7, `${name} ‖A−A_k‖₂ = σ_{k+1} (k=${k})`);
  }
  // any rank-k B: the i-th weight of A − B is at least σ_{k+i}, so ‖A − B‖_F ≥ √(Σ_{i>k} σ²) (Eckart–Young)
  if (m <= 20) for (const k of [1, 3]) for (let trial = 0; trial < 4; trial++) {
    const B = new Float64Array(m * n);
    for (let l = 0; l < k; l++) { const x = Array.from({ length: m }, () => rnd() - 0.5), y = Array.from({ length: n }, () => rnd() - 0.5); for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) B[i * n + j] += 3 * x[i] * y[j]; }
    // start from A_k and move away, so the test is tight near the optimum too
    const Rk = rebuild(L, k, m, n), near = Float64Array.from(Rk, (x, p) => (trial % 2 ? x * 0.9 : B[p]));
    const sv = svd(Float64Array.from(A, (x, p) => x - near[p]), m, n);
    for (let i = 0; i + k < L.length; i++) ok(sv[i].s >= L[k + i].s - 1e-9, `${name} σ_i(A−B) ≥ σ_{k+i}`);
    ok(frobDiff(A, near) >= tail(L, k) - 1e-9, `${name} no rank-${k} B is closer`);
  }
  // a lower-rank reference never beats A_k (Eckart–Young), e.g. the smaller-photo route at the same budget is rank ≤ min(w,h)
  for (const k of [2, 4, 8]) {
    if (k > m) continue;
    const sm = smaller(A, m, n, cost(k, m, n));
    const rk = svd(sm.img, m, n).filter((x) => x.s > 1e-9 * L[0].s).length;
    if (rk <= k) ok(frobDiff(A, sm.img) >= tail(L, k) - 1e-9, `${name} Eckart–Young vs a rank-${rk} picture`);
  }
}

// symmetric part: real eigenvalues, may be negative; singular values are their absolute values
{
  const A = photo(72, 96), { S, s } = symmetricPart(A, 72, 96);
  for (let i = 0; i < s; i++) for (let j = 0; j < s; j++) ok(S[i * s + j] === S[j * s + i], 'S symmetric');
  const { values, vectors } = symEig(S, s);
  ok(values.some((x) => x < -1e-6), 'S has a negative eigenvalue');
  const sv = svd(S, s, s).map((l) => l.s);
  values.forEach((x, i) => close(Math.abs(x), sv[i], 1e-8, 'σ(S) = |λ(S)|'));
  for (let a = 0; a < s; a += 7) {
    for (let b = a; b < s; b += 5) close(vectors[a].reduce((t, x, i) => t + x * vectors[b][i], 0), a === b ? 1 : 0, 1e-9, 'eigenvectors orthonormal');
    const Sv = new Float64Array(s); for (let i = 0; i < s; i++) for (let j = 0; j < s; j++) Sv[i] += S[i * s + j] * vectors[a][j];
    ok(Math.sqrt(Sv.reduce((t, x, i) => t + (x - values[a] * vectors[a][i]) ** 2, 0)) < 1e-8, 'S v = λ v');
  }
}
(globalThis as { console: { log: (s: string) => void } }).console.log(`photo: ${checks} checks passed`);

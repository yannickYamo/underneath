/* Singular value decomposition by one-sided Jacobi, and a symmetric eigen solver (cyclic Jacobi).
   A is m×n, row-major. Pure functions, no DOM, so the tests can run them in node. */
export type Layer = { s: number; u: Float64Array; v: Float64Array }; // A = Σ s u vᵀ, |u| = |v| = 1

/** One-sided Jacobi on the rows of A: rotate rows until they are mutually orthogonal.
    Then Aᵀ V = W with V orthogonal, so A = V Wᵀ = Σ σ_i u_i v_iᵀ, u_i = V_i, v_i = W_i / σ_i.
    Requires m ≤ n. Sorted by σ, largest first. */
export function svd(A: ArrayLike<number>, m: number, n: number): Layer[] {
  const g = svdSteps(A, m, n);
  for (;;) { const r = g.next(); if (r.done) return r.value; }
}

/** The same SVD, yielding after every sweep so a page can spread the work over several tasks. */
export function* svdSteps(A: ArrayLike<number>, m: number, n: number): Generator<number, Layer[]> {
  const W = Array.from({ length: m }, (_, i) => Float64Array.from({ length: n }, (_, j) => A[i * n + j]));
  const V = Array.from({ length: m }, (_, i) => { const v = new Float64Array(m); v[i] = 1; return v; });
  for (let sweep = 0; sweep < 40; sweep++) {
    let rot = 0;
    for (let p = 0; p < m - 1; p++) for (let q = p + 1; q < m; q++) {
      const a = W[p], b = W[q];
      let al = 0, be = 0, ga = 0;
      for (let i = 0; i < n; i++) { al += a[i] * a[i]; be += b[i] * b[i]; ga += a[i] * b[i]; }
      if (ga === 0 || Math.abs(ga) <= 1e-15 * Math.sqrt(al * be)) continue;
      rot++;
      const z = (be - al) / (2 * ga), t = Math.sign(z || 1) / (Math.abs(z) + Math.sqrt(1 + z * z)), c = 1 / Math.sqrt(1 + t * t), s = c * t;
      for (let i = 0; i < n; i++) { const x = a[i], y = b[i]; a[i] = c * x - s * y; b[i] = s * x + c * y; }
      const u = V[p], w = V[q];
      for (let i = 0; i < m; i++) { const x = u[i], y = w[i]; u[i] = c * x - s * y; w[i] = s * x + c * y; }
    }
    if (!rot) break;
    yield sweep;
  }
  // V accumulated the same row rotations R that turned A into W = RA, so A = Rᵀ W and u_p is row p of R
  const out = W.map((w, p) => {
    let s = 0; for (const x of w) s += x * x; s = Math.sqrt(s);
    const u = Float64Array.from({ length: m }, (_, i) => V[p][i]);
    return { s, u, v: w.map((x) => (s > 1e-300 ? x / s : 0)) };
  });
  return out.sort((a, b) => b.s - a.s);
}

/** Σ_{l<k} σ_l u_l v_lᵀ */
export function rebuild(L: Layer[], k: number, m: number, n: number) {
  const R = new Float64Array(m * n);
  for (let l = 0; l < Math.min(k, L.length); l++) {
    const { s, u, v } = L[l];
    for (let i = 0; i < m; i++) { const su = s * u[i]; if (!su) continue; const o = i * n; for (let j = 0; j < n; j++) R[o + j] += su * v[j]; }
  }
  return R;
}
export const frob = (X: ArrayLike<number>) => { let s = 0; for (let i = 0; i < X.length; i++) s += X[i] * X[i]; return Math.sqrt(s); };
export const frobDiff = (X: ArrayLike<number>, Y: ArrayLike<number>) => { let s = 0; for (let i = 0; i < X.length; i++) s += (X[i] - Y[i]) ** 2; return Math.sqrt(s); };
/** √(Σ_{i≥k} σ_i²): the error of the best rank-k picture (Eckart–Young) */
export const tail = (L: Layer[], k: number) => Math.sqrt(L.slice(k).reduce((a, x) => a + x.s * x.s, 0));
/** share of the energy kept by the first k layers: Σ_{i<k} σ_i² / Σ σ_i² */
export const energy = (L: Layer[], k: number) => { const t = L.reduce((a, x) => a + x.s * x.s, 0); return t > 0 ? L.slice(0, k).reduce((a, x) => a + x.s * x.s, 0) / t : 1; };
/** numbers stored by k layers: one column (m), one row (n), one weight */
export const cost = (k: number, m: number, n: number) => k * (m + n + 1);
/** share of the energy carried by layer i alone (0-based): σ_i² / Σ σ² */
export const share = (L: Layer[], i: number) => energy(L, i + 1) - energy(L, i);
/** the k below which k layers store fewer numbers than the photo itself: mn / (m + n + 1) */
export const breakEven = (m: number, n: number) => (m * n) / (m + n + 1);
/** a crop of one layer σ u vᵀ, an outer product: entry (p, q) is σ·u_p·v_q; rows i0.., columns j0.. */
export const layerCrop = (l: Layer, i0: number, j0: number, h: number, w: number) =>
  Array.from({ length: h }, (_, p) => Array.from({ length: w }, (_, q) => l.s * l.u[i0 + p] * l.v[j0 + q]));

/** Eigen-decomposition of a symmetric n×n matrix (row-major) by cyclic Jacobi rotations.
    Returns eigenvalues (sorted by |λ|, largest first) and their orthonormal eigenvectors. */
export function symEig(S: ArrayLike<number>, n: number) {
  const a = Float64Array.from(S), V = new Float64Array(n * n);
  for (let i = 0; i < n; i++) V[i * n + i] = 1;
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p * n + q] ** 2;
    if (off < 1e-26) break;
    for (let p = 0; p < n - 1; p++) for (let q = p + 1; q < n; q++) {
      const apq = a[p * n + q];
      if (Math.abs(apq) < 1e-300) continue;
      const th = (a[q * n + q] - a[p * n + p]) / (2 * apq), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { // columns p, q
        const x = a[k * n + p], y = a[k * n + q];
        a[k * n + p] = c * x - s * y; a[k * n + q] = s * x + c * y;
      }
      for (let k = 0; k < n; k++) { // rows p, q
        const x = a[p * n + k], y = a[q * n + k];
        a[p * n + k] = c * x - s * y; a[q * n + k] = s * x + c * y;
      }
      for (let k = 0; k < n; k++) { const x = V[k * n + p], y = V[k * n + q]; V[k * n + p] = c * x - s * y; V[k * n + q] = s * x + c * y; }
    }
  }
  const idx = Array.from({ length: n }, (_, i) => i).sort((i, j) => Math.abs(a[j * n + j]) - Math.abs(a[i * n + i]));
  return { values: idx.map((i) => a[i * n + i]), vectors: idx.map((i) => Float64Array.from({ length: n }, (_, k) => V[k * n + i])) };
}

/** the symmetric part (B + Bᵀ)/2 of the centred square crop of A */
export function symmetricPart(A: ArrayLike<number>, m: number, n: number) {
  const s = Math.min(m, n), oi = (m - s) >> 1, oj = (n - s) >> 1, S = new Float64Array(s * s);
  for (let i = 0; i < s; i++) for (let j = 0; j < s; j++) S[i * s + j] = 0.5 * (A[(oi + i) * n + oj + j] + A[(oi + j) * n + oj + i]);
  return { S, s };
}

/** the same storage spent on a smaller photo (block average), scaled back up bilinearly */
export function smaller(A: ArrayLike<number>, m: number, n: number, budget: number) {
  const MN = m * n;
  if (budget >= MN) return { img: Float64Array.from(A), w: n, h: m };
  const f = Math.sqrt(MN / budget);
  let w = Math.max(1, Math.floor(n / f)), h = Math.max(1, Math.floor(m / f));
  while (w * h > budget) { if (w > (h * 4) / 3) w--; else h--; }
  const sm = new Float64Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i0 = Math.floor((y * m) / h), i1 = Math.floor(((y + 1) * m) / h), j0 = Math.floor((x * n) / w), j1 = Math.floor(((x + 1) * n) / w);
    let s = 0, c = 0; for (let i = i0; i < i1; i++) for (let j = j0; j < j1; j++) { s += A[i * n + j]; c++; }
    sm[y * w + x] = s / Math.max(1, c);
  }
  const img = new Float64Array(MN);
  for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) {
    const fy = Math.max(0, Math.min(h - 1, ((i + 0.5) * h) / m - 0.5)), fx = Math.max(0, Math.min(w - 1, ((j + 0.5) * w) / n - 0.5));
    const y0 = Math.floor(fy), x0 = Math.floor(fx), y1 = Math.min(h - 1, y0 + 1), x1 = Math.min(w - 1, x0 + 1), ty = fy - y0, tx = fx - x0;
    img[i * n + j] = (1 - ty) * ((1 - tx) * sm[y0 * w + x0] + tx * sm[y0 * w + x1]) + ty * ((1 - tx) * sm[y1 * w + x0] + tx * sm[y1 * w + x1]);
  }
  return { img, w, h };
}

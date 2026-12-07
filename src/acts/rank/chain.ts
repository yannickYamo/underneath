/* The web as a Markov chain: the link table, the matrix with jumps, power iteration. */
export const NAMES = ['home', 'news', 'wiki', 'shop', 'blog', 'forum', 'docs', 'maps', 'mail', 'tips'];
export const n = NAMES.length, TRAP = 9, SHOP = 3;
// the trap starts with no links: a dead end
export const BASE = [[1, 2, 3, 4], [0, 2, 5], [6, 0, 7], [0, 8], [1, 5, 9], [4, 2], [2, 0], [0, 8], [0], []];
// tower centres on the city floor (world units)
export const POS: [number, number][] = [[4.6, 4.6], [1.4, 1.2], [7.4, 1.3], [9.4, 4.8], [1.4, 7.4], [5.6, 8.0], [9.4, 8.6], [1.2, 4.4], [4.4, 0.9], [2.4, 10.4]];

export type Links = number[][];
/** a round that moves the shares by less than this (in the 1-norm) counts as settled */
export const SETTLE = 1e-6;
export const eff = (links: Links, i: number, trapOn: boolean) => (i === TRAP && trapOn ? [TRAP] : links[i]);

/** The surfer's transition matrix, one row per page (rows sum to 1). With alpha < 1 the surfer
    follows a link with probability alpha and otherwise teleports, by default uniformly
    (v = 1/n), or to the pages of a personal teleport vector v:  G = alpha P + (1 - alpha) 1 v^T. */
export function matrix(links: Links, trapOn: boolean, alpha: number, v?: ArrayLike<number>): Float64Array[] {
  return Array.from({ length: n }, (_, i) => {
    const out = eff(links, i, trapOn), row = new Float64Array(n);
    if (out.length) for (const j of out) row[j] += 1 / out.length; else row.fill(1 / n); // no links: jump anywhere
    if (alpha < 1) for (let j = 0; j < n; j++) row[j] = alpha * row[j] + (1 - alpha) * (v ? v[j] : 1 / n);
    return row;
  });
}
/** teleport vector: uniform, or all of it to one page */
export const teleport = (to: number) => Float64Array.from({ length: n }, (_, j) => (to < 0 ? 1 / n : j === to ? 1 : 0));
export function mult(pi: Float64Array, M: Float64Array[]) {
  const o = new Float64Array(n);
  for (let i = 0; i < n; i++) if (pi[i]) for (let j = 0; j < n; j++) o[j] += pi[i] * M[i][j];
  return o;
}
export const l1 = (a: Float64Array, b: Float64Array) => { let s = 0; for (let i = 0; i < n; i++) s += Math.abs(a[i] - b[i]); return s; };
export function settle(M: Float64Array[]) {
  let pi = new Float64Array(n).fill(1 / n);
  const avg = new Float64Array(n); // time average: the long-run share of visits even when the crowd keeps swinging
  for (let k = 1; k <= 3000; k++) {
    const nx = mult(pi, M);
    if (l1(nx, pi) < SETTLE) return { pi: nx, steps: k };
    for (let i = 0; i < n; i++) avg[i] += nx[i] / 3000;
    pi = nx;
  }
  return { pi: avg, steps: Infinity };
}
export const argmax = (a: ArrayLike<number>) => { let b = 0; for (let i = 1; i < a.length; i++) if (a[i] > a[b]) b = i; return b; };
/** draw the next page from a row of the matrix */
export function sample(row: Float64Array) { let r = Math.random(), j = 0; for (; j < n - 1; j++) { r -= row[j]; if (r <= 0) break; } return j; }

/** Power iteration from even shares, kept round by round: out[k] = r_k with r_0 = 1/n and
    r_{k+1} = r_k M. Stops when a round moves the shares by less than SETTLE, or at `cap` rounds. */
export function rounds(M: Float64Array[], cap = 120): Float64Array[] {
  const out = [new Float64Array(n).fill(1 / n)];
  for (let k = 1; k <= cap; k++) {
    const nx = mult(out[k - 1], M);
    out.push(nx);
    if (l1(nx, out[k - 1]) < SETTLE) break;
  }
  return out;
}
/** The ranking without iterating: r = (1 - alpha) v^T (I - alpha P)^-1, solved by elimination
    on the transposed system (I - alpha P)^T r^T = (1 - alpha) v. P is the link matrix (alpha = 1). */
export function closed(P: ArrayLike<number>[], alpha: number, v: ArrayLike<number>): Float64Array {
  const A = Array.from({ length: n }, (_, i) => Array.from({ length: n + 1 }, (_, j) => (j === n ? (1 - alpha) * v[i] : (i === j ? 1 : 0) - alpha * P[j][i])));
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[p], A[c]] = [A[c], A[p]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      if (f) for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k];
    }
  }
  return Float64Array.from({ length: n }, (_, i) => A[i][n] / A[i][i]);
}
/** The fewest rounds k with alpha^k <= eps: k >= ln eps / ln alpha. */
export const roundsFor = (eps: number, alpha: number) => Math.ceil(Math.log(eps) / Math.log(alpha) - 1e-9);

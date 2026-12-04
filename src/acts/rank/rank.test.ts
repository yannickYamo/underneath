/* Run: npx tsx src/acts/rank/rank.test.ts */
const assert = { ok(c: boolean, msg: string) { if (!c) throw new Error(`check failed: ${msg}`); } };
import { BASE, SHOP, TRAP, closed, l1, matrix, mult, n, rounds, roundsFor, settle, teleport, type Links } from './chain';
import { eigenvalues, lambda2, mod, type Cx } from './eig';

let checks = 0;
const ok = (c: boolean, m: string) => { assert.ok(c, m); checks++; };
const close = (a: number, b: number, tol: number, m: string) => ok(Math.abs(a - b) <= tol, `${m}: ${a} vs ${b}`);

const farm: Links = BASE.map((r) => r.slice());
for (const i of [1, 2, 4, 5, 6, 7, 8]) if (!farm[i].includes(SHOP)) farm[i].push(SHOP);
farm[SHOP] = [8, 1];
const webs: [string, Links][] = [['base', BASE], ['farm', farm], ['sparse', [[1], [2], [0], [], [5], [4], [7], [8], [6], []]]];

// complex helpers for det(M - λI) via Gaussian elimination with partial pivoting
function charDet(M: Float64Array[], lam: Cx): number {
  const A: Cx[][] = M.map((row, i) => Array.from(row, (v, j) => [v - (i === j ? lam[0] : 0), i === j ? -lam[1] : 0] as Cx));
  let det: Cx = [1, 0];
  const mul = (a: Cx, b: Cx): Cx => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
  const div = (a: Cx, b: Cx): Cx => { const d = b[0] ** 2 + b[1] ** 2; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; };
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (mod(A[r][c]) > mod(A[p][c])) p = r;
    if (mod(A[p][c]) < 1e-300) return 0;
    if (p !== c) { [A[p], A[c]] = [A[c], A[p]]; det = [-det[0], -det[1]]; }
    det = mul(det, A[c][c]);
    for (let r = c + 1; r < n; r++) {
      const f = div(A[r][c], A[c][c]);
      for (let k = c; k < n; k++) { const t = mul(f, A[c][k]); A[r][k] = [A[r][k][0] - t[0], A[r][k][1] - t[1]]; }
    }
  }
  return mod(det);
}

for (const [name, links] of webs) for (const alpha of [1, 0.85, 0.6]) for (const to of [-1, 0, TRAP]) for (const trapOn of [false, true]) {
  if (alpha === 1 && to >= 0) continue;
  const v = teleport(to), G = matrix(links, trapOn, alpha, v), tag = `${name} α=${alpha} v=${to} trap=${trapOn}`;
  // G is row-stochastic: nonnegative rows that sum to 1
  for (const row of G) { close(row.reduce((a, b) => a + b, 0), 1, 1e-12, `${tag} row sum`); ok(row.every((x) => x >= 0), `${tag} nonnegative`); }
  const ev = eigenvalues(G);
  // the spectrum: trace, and every eigenvalue is a root of det(G - λI)
  const tr = G.reduce((s, row, i) => s + row[i], 0);
  close(ev.reduce((s, c) => s + c[0], 0), tr, 1e-8, `${tag} Σλ = trace`);
  close(ev.reduce((s, c) => s + c[1], 0), 0, 1e-8, `${tag} Σ Im λ = 0`);
  for (const c of ev) ok(charDet(G, c) < 1e-9 * Math.max(1e-3, ...ev.filter((e) => e !== c).map((e) => Math.hypot(e[0] - c[0], e[1] - c[1]))) / 1e-3, `${tag} det(G-λI)=0 at ${c}`);
  close(mod(ev[0]), 1, 1e-8, `${tag} spectral radius 1`);
  ok(ev.some((c) => Math.abs(c[0] - 1) < 1e-8 && Math.abs(c[1]) < 1e-8), `${tag} λ = 1 present`);
  if (alpha < 1) {
    const l2 = lambda2(ev);
    ok(l2 <= alpha + 1e-9, `${tag} |λ2| = ${l2} ≤ α`);
    // eigenvalues of G are 1 and α times those of P (other than one 1)
    const Pev = eigenvalues(matrix(links, trapOn, 1));
    const num = (u: number, w: number) => u - w;
    const a = ev.map(mod).slice(1).sort(num), b = Pev.map(mod).slice(1).map((x) => alpha * x).sort(num);
    a.forEach((x, i) => close(x, b[i], 1e-6, `${tag} |λ(G)| = α|λ(P)|`));
    // the ranking: r sums to 1 and is a fixed point, r = rG
    const { pi, steps } = settle(G);
    ok(Number.isFinite(steps), `${tag} settles`);
    close(pi.reduce((s, x) => s + x, 0), 1, 1e-9, `${tag} Σr = 1`);
    const piG = mult(pi, G);
    for (let j = 0; j < n; j++) close(piG[j], pi[j], 1e-6, `${tag} rG = r`);
    // geometric convergence: ‖r_k − r‖₁ ≤ α^k ‖r_0 − r‖₁
    let r = new Float64Array(n).fill(1 / n); const e0 = r.reduce((s, x, j) => s + Math.abs(x - pi[j]), 0);
    for (let k = 1; k <= 30; k++) { r = mult(r, G); const e = r.reduce((s, x, j) => s + Math.abs(x - pi[j]), 0); ok(e <= alpha ** k * e0 + 2e-6, `${tag} contraction at k=${k}`); }
    // the closed form r = (1−α) vᵀ (I − αP)⁻¹ is the same ranking
    const rc = closed(matrix(links, trapOn, 1), alpha, v);
    close(rc.reduce((s, x) => s + x, 0), 1, 1e-12, `${tag} closed form sums to 1`);
    const rcG = mult(rc, G);
    for (let j = 0; j < n; j++) { close(rcG[j], rc[j], 1e-12, `${tag} closed form is fixed`); close(rc[j], pi[j], 1e-5, `${tag} closed form = power iteration`); }
    // the kept rounds: r_0 even, r_{k+1} = r_k G, ending where settle ends
    const tr2 = rounds(G, 3000);
    ok(tr2[0].every((x) => x === 1 / n), `${tag} r_0 even`);
    for (let k = 1; k < tr2.length; k++) ok(l1(tr2[k], mult(tr2[k - 1], G)) === 0, `${tag} r_k = r_{k-1}G`);
    ok(tr2.length - 1 === steps && l1(tr2[tr2.length - 1], pi) === 0, `${tag} rounds end at settle`);
    ok(rounds(G, 5).length <= 6, `${tag} rounds capped`);
    for (let k = 0; k < tr2.length; k++) ok(l1(tr2[k], rc) <= 2 * alpha ** k + 1e-12, `${tag} ‖r_k − r‖₁ ≤ 2α^k`);
    // contraction for any two share rows: ‖(x − y)G‖₁ ≤ α‖x − y‖₁ (the 1vᵀ part cancels)
    let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const share = () => { const x = Float64Array.from({ length: n }, () => rnd() ** 3); const s = x.reduce((a, b) => a + b, 0); return x.map((q) => q / s); };
    for (let t = 0; t < 20; t++) { const x = share(), y = share(); ok(l1(mult(x, G), mult(y, G)) <= alpha * l1(x, y) + 1e-12, `${tag} ‖(x−y)G‖₁ ≤ α‖x−y‖₁`); }
    // rounds for a precision: the least k with α^k ≤ ε
    for (const d of [1, 3, 6, 9]) { const k = roundsFor(10 ** -d, alpha); ok(alpha ** k <= 10 ** -d * (1 + 1e-9) && alpha ** (k - 1) > 10 ** -d, `${tag} roundsFor 1e-${d}`); }
  }
}
(globalThis as { console: { log: (s: string) => void } }).console.log(`rank: ${checks} checks passed`);

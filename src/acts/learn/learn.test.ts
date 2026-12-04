/* Run: npx tsx src/acts/learn/learn.test.ts */
import { assert } from '../track/check';
import { Net, Trainer, evaluate, grad, lambdaMax, objective, preset, nParams, directions, slice, type Pt } from './net';
import { rng } from '../../lib/num';
import { addGrad, momentumRate, pass, weightNorm2 } from './pass';

let n = 0;
const ok = (name: string, f: () => void) => { f(); n++; console.log('ok', name); };

// 1. backprop matches central finite differences of the objective, to 1e-5 relative
ok('backprop gradient = finite differences (H = 0, 4, 16; with L2)', () => {
  for (const [H, l2] of [[0, 0], [4, 0], [16, 0.01], [4, 0.05]] as const) {
    const net = Net.init(H, 1, 7), pts = preset('ring'), g = new Float64Array(nParams(H));
    grad(net, pts, l2, g);
    const eps = 1e-6;
    for (let i = 0; i < net.p.length; i++) {
      const k = net.p[i];
      net.p[i] = k + eps; const a = objective(net, pts, l2);
      net.p[i] = k - eps; const b = objective(net, pts, l2);
      net.p[i] = k;
      const fd = (a - b) / (2 * eps), rel = Math.abs(fd - g[i]) / Math.max(1e-8, Math.abs(fd) + Math.abs(g[i]));
      assert.ok(rel < 1e-5 || Math.abs(fd - g[i]) < 1e-9, `H=${H} param ${i}: backprop ${g[i]} vs fd ${fd} (rel ${rel})`);
    }
  }
});

// 2. the loss goes down on two piles, and they end up separated
ok('loss decreases on Two piles', () => {
  const net = Net.init(0), pts = preset('blobs'), t = new Trainer(net);
  const L0 = objective(net, pts);
  let prev = L0;
  for (let s = 0; s < 300; s++) { t.step(pts, { eta: 1, beta: 0, batch: 0, l2: 0 }); const L = objective(net, pts); assert.ok(L <= prev + 1e-12, `loss rose at step ${s}`); prev = L; }
  assert.ok(prev < 0.3 * L0, `loss ${prev} vs start ${L0}`);
  assert.ok(evaluate(net, pts).acc >= 0.97);
});

// 3. lambdaMax (power iteration on finite-difference Hessian-vector products) matches the
//    analytic Hessian of logistic regression: (1/n) Σ p(1−p) x̃x̃ᵀ + l2·diag(1,1,0)
ok('λ_max by power iteration = direct Hessian (logistic regression)', () => {
  for (const l2 of [0, 0.1]) {
    const net = Net.init(0, 3, 9), pts = preset('ring');
    const Hm = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (const q of pts) {
      const p = net.predict(q.x, q.y), w = p * (1 - p), x = [q.x, q.y, 1];
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) Hm[i][j] += (w * x[i] * x[j]) / pts.length;
    }
    Hm[0][0] += l2; Hm[1][1] += l2;
    // direct: largest eigenvalue of the explicit symmetric 3×3 by many power steps
    let v = [1, 0.3, 0.2], lam = 0;
    for (let k = 0; k < 500; k++) { const w = Hm.map((r) => r.reduce((s, a, j) => s + a * v[j], 0)); const nn = Math.hypot(...w); lam = w.reduce((s, a, i) => s + a * v[i], 0); v = w.map((a) => a / nn); }
    const est = lambdaMax(net, pts, l2, 60);
    assert.ok(Math.abs(est - lam) / lam < 1e-4, `power-iteration ${est} vs direct ${lam}`);
  }
});

// 4. gradient descent on a quadratic: η just below 2/λ converges, just above diverges
ok('GD on a quadratic: stable iff η < 2/λ_max', () => {
  const lam = [4, 0.5]; // f = ½ Σ λ_i x_i²
  const run = (eta: number) => { let x = [1, 1]; for (let k = 0; k < 400; k++) x = x.map((v, i) => v - eta * lam[i] * v); return Math.hypot(...x); };
  assert.ok(run(0.98 * 2 / 4) < 1e-2, 'just below should converge');
  assert.ok(run(1.02 * 2 / 4) > 1e2, 'just above should diverge');
  // and with heavy-ball momentum β the bound becomes 2(1+β)/λ
  const runM = (eta: number, beta: number) => { let x = 1, v = 0; for (let k = 0; k < 2000; k++) { v = beta * v + 4 * x; x -= eta * v; } return Math.abs(x); };
  assert.ok(runM(0.98 * 2 * 1.5 / 4, 0.5) < 1e-2 && runM(1.02 * 2 * 1.5 / 4, 0.5) > 1e2, 'momentum bound');
});

// 5. near a trained minimum the real network obeys the same rule
ok('network: η above 2/λ_max blows the loss up, below it settles', () => {
  const pts = preset('blobs'), base = Net.init(0, 1, 5), t = new Trainer(base);
  for (let s = 0; s < 400; s++) t.step(pts, { eta: 1, beta: 0, batch: 0, l2: 0.05 });
  const lam = lambdaMax(base, pts, 0.05), bound = 2 / lam;
  const after = (eta: number) => { const net = new Net(0, base.p.slice()), tr = new Trainer(net), p0 = net.p.slice(); for (let s = 0; s < 200; s++) tr.step(pts, { eta, beta: 0, batch: 0, l2: 0.05 }); return Math.hypot(...net.p.map((v, i) => v - p0[i])); };
  assert.ok(after(0.9 * bound) < 0.05, `below: moved ${after(0.9 * bound)}`);
  assert.ok(after(1.3 * bound) > 1, `above: moved ${after(1.3 * bound)}`);
  // and the loss itself: it settles below the bound and ends higher above it
  const loss = (eta: number) => { const net = new Net(0, base.p.slice()), tr = new Trainer(net); for (let s = 0; s < 200; s++) tr.step(pts, { eta, beta: 0, batch: 0, l2: 0.05 }); return objective(net, pts, 0.05); };
  const L0 = objective(base, pts, 0.05);
  assert.ok(loss(0.9 * bound) <= L0 + 1e-6, `below: loss ${loss(0.9 * bound)} vs ${L0}`);
  assert.ok(loss(1.3 * bound) > L0 + 1e-3, `above: loss ${loss(1.3 * bound)} vs ${L0}`);
});

// 6. the landscape slice passes through the current loss at its centre
ok('slice centre = current objective', () => {
  const net = Net.init(4), pts: Pt[] = preset('ring'), [d1, d2] = directions(net, 1), G = 15;
  const s = slice(net, pts, 0.01, d1, d2, G);
  assert.ok(Math.abs(s[7 * G + 7] - objective(net, pts, 0.01)) < 1e-12);
  void rng;
});

// 7. two spirals with 16 units reach high accuracy with the page's defaults
ok('16 units learn two spirals', () => {
  const net = Net.init(16), pts = preset('spiral'), t = new Trainer(net);
  for (let s = 0; s < 8000; s++) t.step(pts, { eta: 10 ** 0.3, beta: 0, batch: 0, l2: 0 });
  const acc = evaluate(net, pts).acc;
  assert.ok(acc >= 0.95, `accuracy ${acc}`);
});

// 8. the single-example pass (forward, then the error back) is the same maths as predict and grad
ok('pass: p = predict, and (1/N) Σ per-example gradients + λW = grad', () => {
  for (const [H, l2] of [[0, 0.01], [4, 0.001], [16, 0.02]] as const) {
    const net = Net.init(H, 1, 7), pts = preset('ring'), g = new Float64Array(nParams(H)), s = new Float64Array(nParams(H));
    const L = grad(net, pts, l2, g);
    let xe = 0;
    for (const q of pts) {
      const r = pass(net, q.x, q.y, q.c);
      assert.ok(Math.abs(r.p - net.predict(q.x, q.y)) < 1e-14);
      assert.ok(Math.abs(r.d - (r.p - q.c)) < 1e-15);
      // σ' = σ(1 − σ), by central differences in f
      const e = 1e-6, sg = (z: number) => 1 / (1 + Math.exp(-z));
      assert.ok(Math.abs((sg(r.f + e) - sg(r.f - e)) / (2 * e) - r.p * (1 - r.p)) < 1e-8);
      xe += -(q.c ? Math.log(r.p) : Math.log(1 - r.p));
      addGrad(net, q.x, q.y, r, s);
    }
    for (let i = 0; i < s.length; i++) {
      const full = s[i] / pts.length + (net.isWeight(i) ? l2 * net.p[i] : 0);
      assert.ok(Math.abs(full - g[i]) < 1e-12, `H=${H} param ${i}: ${full} vs ${g[i]}`);
    }
    // the loss splits as the derivation says: cross-entropy + (λ/2)‖W‖²
    assert.ok(Math.abs(xe / pts.length + 0.5 * l2 * weightNorm2(net) - L) < 1e-12);
    assert.ok(Math.abs(L - objective(net, pts, l2)) < 1e-12);
    assert.ok(nParams(H) === (H === 0 ? 3 : 2 * H + H + H + 1));
  }
});

// 9. the two-term recursion c(t+1) = (1 + β − ηλ) c(t) − β c(t−1) is what the trainer does on a
//    quadratic, and its roots leave the unit circle exactly at η = 2(1 + β)/λ
ok('momentum: two-term recursion, roots inside the unit circle iff η < 2(1+β)/λ', () => {
  for (const [eta, beta, lam] of [[0.3, 0.5, 4], [0.1, 0.9, 2.5], [0.7, 0, 1.3]]) {
    let x = 1, v = 0; const xs = [x];
    for (let k = 0; k < 12; k++) { v = beta * v + lam * x; x -= eta * v; xs.push(x); }
    for (let k = 1; k < 12; k++) assert.ok(Math.abs(xs[k + 1] - ((1 + beta - eta * lam) * xs[k] - beta * xs[k - 1])) < 1e-9 * Math.max(1, Math.abs(xs[k + 1])));
  }
  for (const beta of [0, 0.25, 0.5, 0.9, 0.95]) for (const lam of [0.3, 4, 37]) {
    const bound = (2 * (1 + beta)) / lam;
    assert.ok(momentumRate(0.98 * bound, beta, lam) < 1, `β=${beta} λ=${lam}: below the bound`);
    assert.ok(momentumRate(1.02 * bound, beta, lam) > 1, `β=${beta} λ=${lam}: above the bound`);
  }
});

console.log(`${n} checks passed`);

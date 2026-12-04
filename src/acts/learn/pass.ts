/* One example through the network, forward and back: every number the derivation names.
   Same layout and formulas as net.ts (grad); the test checks that summing these gives grad(). */
import { Net, sig } from './net';

export type Pass = {
  /** hidden pre-activations a = W1 x + b1, and outputs h = tanh(a) (empty when H = 0) */
  a: number[]; h: number[];
  /** score f, probability p = σ(f), error at the output δ = p − y */
  f: number; p: number; d: number;
  /** error at the hidden layer, δ_h = (w2 δ) ⊙ (1 − h²) */
  dh: number[];
};

export function pass(net: Net, x: number, y: number, c: number): Pass {
  const p = net.p, H = net.H, a: number[] = [], h: number[] = [], dh: number[] = [];
  let f: number;
  if (H === 0) f = p[0] * x + p[1] * y + p[2];
  else {
    f = p[4 * H];
    for (let k = 0; k < H; k++) { a[k] = p[2 * k] * x + p[2 * k + 1] * y + p[2 * H + k]; h[k] = Math.tanh(a[k]); f += p[3 * H + k] * h[k]; }
  }
  const pr = sig(f), d = pr - c;
  for (let k = 0; k < H; k++) dh[k] = p[3 * H + k] * d * (1 - h[k] * h[k]);
  return { a, h, f, p: pr, d, dh };
}

/** One example's gradient ∂ℓ/∂θ from its pass, added into g (no 1/N, no weight decay). */
export function addGrad(net: Net, x: number, y: number, q: Pass, g: Float64Array) {
  const H = net.H;
  if (H === 0) { g[0] += q.d * x; g[1] += q.d * y; g[2] += q.d; return; }
  g[4 * H] += q.d;
  for (let k = 0; k < H; k++) { g[3 * H + k] += q.d * q.h[k]; g[2 * k] += q.dh[k] * x; g[2 * k + 1] += q.dh[k] * y; g[2 * H + k] += q.dh[k]; }
}

/** ‖W‖²: the sum of squares of the weights that carry the decay (not the offsets). */
export function weightNorm2(net: Net) {
  let s = 0;
  for (let i = 0; i < net.p.length; i++) if (net.isWeight(i)) s += net.p[i] ** 2;
  return s;
}

/** The largest root, in size, of r² − (1 + β − ηλ) r + β = 0: the factor by which one eigen-direction
    of a quadratic grows or shrinks per step of gradient descent with momentum. */
export function momentumRate(eta: number, beta: number, lam: number) {
  const b = 1 + beta - eta * lam, disc = b * b - 4 * beta;
  if (disc < 0) return Math.sqrt(beta); // complex pair: |r|² = β
  const s = Math.sqrt(disc);
  return Math.max(Math.abs((b + s) / 2), Math.abs((b - s) / 2));
}

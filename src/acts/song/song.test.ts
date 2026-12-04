/* Run: npx tsx src/acts/song/song.test.ts — plain asserts, exits non-zero on failure. */
import { DEFAULTS, NAMES, SR, TUNE_S, binGainDb, chancePerBin, frameOf, hashes, hitsOf, isClear, library, makeFFT, makeSnippet, slice, votesUpTo, zoneOf, type Params } from './dsp';
import { rng } from '../../lib/num';

/* a tiny assert, so the test needs no node typings */
const assert = {
  ok(c: unknown, msg = 'failed'): void { if (!c) throw new Error(msg); },
  equal(a: unknown, b: unknown, msg = '') { if (a !== b) throw new Error(`${msg}: ${String(a)} !== ${String(b)}`); },
};
let n = 0;
const ok = (name: string, f: () => void) => { f(); n++; console.log('ok', name); };

ok('FFT equals a direct DFT on random input (N = 256, 512, 1024)', () => {
  const r = rng(11);
  for (const N of [256, 512, 1024]) {
    const x = Float32Array.from({ length: N }, () => r() * 2 - 1);
    const re = Float32Array.from(x), im = new Float32Array(N);
    makeFFT(N)(re, im);
    let err = 0, mag = 0;
    for (let k = 0; k < N; k += 7) {
      let a = 0, b = 0;
      for (let t = 0; t < N; t++) { const w = (-2 * Math.PI * k * t) / N; a += x[t] * Math.cos(w); b += x[t] * Math.sin(w); }
      err = Math.max(err, Math.hypot(re[k] - a, im[k] - b)); mag = Math.max(mag, Math.hypot(a, b));
    }
    assert.ok(err < 1e-3 * Math.max(1, mag), `N=${N}: max error ${err}`);
  }
});

const starts = (P: Params) => [0, 3.1, 7.4, 12.2, TUNE_S - P.snipS - 0.2].map((s) => Math.round((s * SR) / P.hop) * P.hop);

ok('a clean snippet names the right tune at the right offset', () => {
  for (let t = 0; t < NAMES.length; t++) for (const st of starts(DEFAULTS)) {
    const s = makeSnippet(t, st, 0);
    assert.equal(s.winner, t, `${NAMES[t]} @${st}: got ${NAMES[s.winner]}`);
    assert.equal(s.res[t].at * DEFAULTS.hop, st, `${NAMES[t]}: offset`);
    assert.ok(isClear(s), `${NAMES[t]} @${st}: not clear (${s.res[t].best}:${s.runnerUp})`);
  }
});

ok('the match holds at the default bar noise (35%)', () => {
  for (let t = 0; t < NAMES.length; t++) for (const st of starts(DEFAULTS)) {
    const s = makeSnippet(t, st, 0.35);
    assert.equal(s.winner, t, `${NAMES[t]} @${st}: got ${NAMES[s.winner]}`);
    assert.equal(s.res[t].at * DEFAULTS.hop, st);
    assert.ok(isClear(s), `${NAMES[t]} @${st}: ${s.res[t].best}:${s.runnerUp}`);
  }
});

ok('other windows and hops still find the clean tune', () => {
  for (const P of [{ ...DEFAULTS, N: 256, hop: 128 }, { ...DEFAULTS, N: 1024, hop: 512 }, { ...DEFAULTS, N: 512, hop: 128 }]) {
    const st = Math.round((6 * SR) / P.hop) * P.hop, s = makeSnippet(2, st, 0, P);
    assert.equal(s.winner, 2, `N=${P.N} hop=${P.hop}`);
    assert.equal(s.res[2].at * P.hop, st);
  }
});

ok('stars per second is honoured', () => {
  const s = makeSnippet(0, 8000, 0.35);
  assert.ok(Math.abs(s.pk.length / DEFAULTS.snipS - DEFAULTS.perSec) <= 1.5, `${s.pk.length} stars`);
});

ok('votes counted up to the playhead grow to the full count, and match it at the end', () => {
  for (let t = 0; t < NAMES.length; t++) {
    const s = makeSnippet(t, 24000, 0.35), H = hitsOf(s), full = votesUpTo(H, Infinity);
    for (let j = 0; j < NAMES.length; j++) { assert.equal(full.res[j].best, s.res[j].best, `${NAMES[j]} best`); assert.equal(full.res[j].mp.size, s.res[j].mp.size, `${NAMES[j]} shifts`); }
    assert.equal(full.w, s.winner); assert.equal(full.clear, isClear(s));
    let prev = 0; for (let m = 0; m <= s.sp.M; m += 10) { const b = votesUpTo(H, m).res[t].best; assert.ok(b >= prev, 'votes never fall as the playhead moves on'); prev = b; }
    assert.equal(votesUpTo(H, -1).res[t].best, 0, 'nothing heard, no votes');
  }
});

ok('a tone on bin k peaks at bin k with |X_k| = A·N/4; white noise sits at σ·√(3N/8); the gap is 10·log10(N/6) dB', () => {
  const r = rng(5);
  for (const N of [256, 512, 1024]) {
    const k0 = N / 8, A = 0.5, sig = 0.3;
    const tone = Float32Array.from({ length: N }, (_, i) => A * Math.sin((2 * Math.PI * k0 * i) / N));
    const db = slice(tone, 0, N); let top = 0; for (let k = 1; k < N / 2; k++) if (db[k] > db[top]) top = k;
    assert.equal(top, k0, `N=${N}: peak bin`);
    assert.ok(Math.abs(db[k0] - 20 * Math.log10((A * N) / 4)) < 0.1, `N=${N}: tone height ${db[k0]}`);
    let e = 0, c = 0;
    for (let rep = 0; rep < 40; rep++) { const d = slice(Float32Array.from({ length: N }, () => sig * r.gauss()), 0, N); for (let k = 4; k < N / 2 - 4; k++) { e += 10 ** (d[k] / 10); c++; } }
    const noiseDb = 10 * Math.log10(e / c);
    assert.ok(Math.abs(noiseDb - 20 * Math.log10(sig * Math.sqrt((3 * N) / 8))) < 0.5, `N=${N}: noise floor ${noiseDb}`);
    assert.ok(Math.abs(db[k0] - noiseDb - (20 * Math.log10(A / sig) + binGainDb(N))) < 0.6, `N=${N}: gain`);
  }
});

ok('frameOf is the slice the transform sees: window zero at the ends, one in the middle, win = raw × w', () => {
  const s = makeSnippet(1, 8192, 0.35), f = frameOf(s.x, 1.5, 512);
  assert.equal(f.raw.length, 512); assert.ok(Math.abs(f.w[0]) < 1e-6 && Math.abs(f.w[511]) < 1e-6 && Math.abs(f.w[255] - 1) < 1e-4, 'Hann shape');
  for (let i = 0; i < 512; i += 13) assert.ok(Math.abs(f.win[i] - f.raw[i] * f.w[i]) < 1e-7, 'product');
  const re = Float32Array.from(f.win), im = new Float32Array(512); makeFFT(512)(re, im);
  const db = slice(s.x, 1.5, 512);
  for (let k = 0; k < 256; k += 9) assert.ok(Math.abs(db[k] - 20 * Math.log10(Math.hypot(re[k], im[k]) + 1e-6)) < 1e-4, 'same spectrum');
});

ok('every fingerprint lies inside the counted space K·(2B+1)·T, and the true shift holds all the true votes', () => {
  for (const P of [DEFAULTS, { ...DEFAULTS, N: 256, hop: 128 }, { ...DEFAULTS, N: 1024, hop: 512 }]) {
    const st = Math.round((6 * SR) / P.hop) * P.hop, s = makeSnippet(3, st, 0, P), Z = zoneOf(P), K = P.N / 2;
    for (const h of hashes(s.pk, P)) {
      const dt = h.b.m - h.a.m, dk = h.b.k - h.a.k;
      assert.ok(dt >= 1 && dt <= Z.dt && Math.abs(dk) <= Z.dk && h.a.k < K && h.b.k < K, 'inside the zone');
      assert.equal(h.h, h.a.k * 2 ** 20 + h.b.k * 2 ** 10 + dt, 'packing');
    }
    assert.ok(s.hs.length <= s.pk.length * P.fan, 'at most fan pairs per star');
    assert.equal(s.res[3].at, st / P.hop, 'the winning shift is the start, in frames');
    const F = K * (2 * Z.dk + 1) * Z.dt, bins = NAMES.length * (library(P).frames - s.sp.M + 1);
    assert.ok(chancePerBin(s.hs.length, library(P).size, F, bins) < 0.05, 'chance level per bin is far below one vote');
  }
});

console.log(`${n} checks passed`);

/* The song machine's maths: spectrogram peaks → pair hashes → time-offset votes (the constellation method).
   Ported unchanged from the reviewed version. */
import { rng } from '../../lib/num';

export const SR = 8000, TUNE_S = 20;

/** Every knob of the method. Defaults are the reviewed ones: a 512-sample window every 256 samples,
    stars = maxima of ±7 bins × ±4 frames, ~24 stars a second, 5 pairs per anchor, a 5-second snippet. */
export type Params = { N: number; hop: number; dk: number; dm: number; perSec: number; fan: number; snipS: number };
export const DEFAULTS: Params = { N: 512, hop: 256, dk: 7, dm: 4, perSec: 24, fan: 5, snipS: 5 };
/** The pairing zone in real units, so it means the same at any window: 1.28 s ahead, ±1 kHz. */
export const ZONE_S = 1.28, ZONE_HZ = 1000;
/** Summits this far under the loudest cell never count (dB); a clear answer needs MIN_VOTES in one shift and LEAD times the runner-up. */
export const FLOOR_DB = 60, MIN_VOTES = 5, LEAD = 2;
export const NAMES = ['Lantern', 'Tidewater', 'Copper Kite', 'Slow Orbit'];

/* radix-2 FFT, X_k = Σ x_n e^{-2πikn/N}, in place */
export function makeFFT(n: number) {
  const lev = Math.log2(n) | 0, rev = new Uint32Array(n), c = new Float32Array(n / 2), s = new Float32Array(n / 2);
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < lev; b++) r |= ((i >> b) & 1) << (lev - 1 - b); rev[i] = r; }
  for (let i = 0; i < n / 2; i++) { c[i] = Math.cos((2 * Math.PI * i) / n); s[i] = -Math.sin((2 * Math.PI * i) / n); }
  return (re: Float32Array, im: Float32Array) => {
    for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let size = 2; size <= n; size *= 2) {
      const half = size / 2, step = n / size;
      for (let i = 0; i < n; i += size) for (let j = 0; j < half; j++) {
        const k = j * step, a = i + j, b = a + half;
        const tr = re[b] * c[k] - im[b] * s[k], ti = re[b] * s[k] + im[b] * c[k];
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  };
}
const ffts = new Map<number, ReturnType<typeof makeFFT>>(), hanns = new Map<number, Float32Array>();
const fftOf = (n: number) => { let f = ffts.get(n); if (!f) ffts.set(n, (f = makeFFT(n))); return f; };
const hannOf = (n: number) => { let w = hanns.get(n); if (!w) hanns.set(n, (w = Float32Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1))))); return w; };

/* the library: four procedural tunes */
function addNote(x: Float32Array, t: number, dur: number, f: number, amp: number) {
  const i0 = (t * SR) | 0, n = Math.min(x.length - i0, (dur * 1.3 * SR) | 0);
  for (let h = 1; h <= 4; h++) {
    if (f * h > 3800) break;
    // a decaying sine, a·e^(−i/τ)·sin(wi), stepped by one rotation and one decay per sample instead of exp and sin
    const a = amp / h ** 1.3, w = (2 * Math.PI * f * h) / SR, cw = Math.cos(w), sw = Math.sin(w), g = Math.exp(-1 / (dur * SR * 0.6));
    let sn = 0, cs = 1, env = a;
    for (let i = 0; i < n; i++) {
      x[i0 + i] += (i < 80 ? i / 80 : 1) * env * sn;
      const s2 = sn * cw + cs * sw; cs = cs * cw - sn * sw; sn = s2; env *= g;
    }
  }
}
function synth(k: number) {
  const r = rng(101 + 37 * k), x = new Float32Array(SR * TUNE_S), scale = [0, 2, 4, 7, 9];
  const base = [196, 220, 247, 262][k], beat = 0.2 + 0.05 * k;
  for (let t = 0; t < TUNE_S - 0.05;) {
    const deg = scale[(r() * 5) | 0] + 12 * ((r() * 2) | 0), dur = beat * (r() < 0.3 ? 2 : 1);
    addNote(x, t, dur, base * 2 ** (deg / 12), 0.5); t += dur;
  }
  for (let t = 0; t < TUNE_S - 0.05; t += beat * 4) addNote(x, t, beat * 4, (base / 2) * 2 ** (scale[(r() * 3) | 0] / 12), 0.35);
  return x;
}

export type Spec = { S: Float32Array; M: number; K: number; mx: number };
export type Peak = { m: number; k: number; v: number };
export type Hash = { h: number; t: number; a: Peak; b: Peak };
export type Vote = { mp: Map<number, number>; best: number; at: number };

/* spectrogram in dB: S(m,k) = 20 log10 |Σ x_{n+mH} w_n e^{-2πikn/N}| */
export function spectro(x: Float32Array, N: number, H: number): Spec {
  const K = N / 2, M = Math.floor((x.length - N) / H) + 1, S = new Float32Array(M * K), re = new Float32Array(N), im = new Float32Array(N);
  const fft = fftOf(N), w = hannOf(N);
  for (let m = 0; m < M; m++) {
    for (let i = 0; i < N; i++) { re[i] = x[m * H + i] * w[i]; im[i] = 0; }
    fft(re, im);
    for (let k = 0; k < K; k++) S[m * K + k] = 20 * Math.log10(Math.hypot(re[k], im[k]) + 1e-6);
  }
  let mx = -1e9; for (const v of S) if (v > mx) mx = v;
  return { S, M, K, mx };
}
/* a peak is the loudest point of its neighbourhood (±dk bins, ±dm frames); keep the strongest perSec per second */
function summits(sp: Spec, P: Params): Peak[] {
  const { S, M, K } = sp, { dk, dm } = P, row = new Float32Array(M * K), nb = new Float32Array(M * K), out: Peak[] = [];
  for (let m = 0; m < M; m++) for (let k = 0; k < K; k++) { let v = -1e9; for (let b = Math.max(0, k - dk); b <= Math.min(K - 1, k + dk); b++) v = Math.max(v, S[m * K + b]); row[m * K + k] = v; }
  for (let m = 0; m < M; m++) for (let k = 0; k < K; k++) { let v = -1e9; for (let a = Math.max(0, m - dm); a <= Math.min(M - 1, m + dm); a++) v = Math.max(v, row[a * K + k]); nb[m * K + k] = v; }
  for (let m = 0; m < M; m++) for (let k = 3; k < K - 1; k++) { const v = S[m * K + k]; if (v >= nb[m * K + k] && v > sp.mx - FLOOR_DB) out.push({ m, k, v }); }
  return out.sort((p, q) => q.v - p.v);
}
const keep = (cand: Peak[], M: number, P: Params) => cand.slice(0, Math.round((P.perSec * ((M - 1) * P.hop + P.N)) / SR)).sort((p, q) => p.m - q.m || p.k - q.k);
export const peaks = (sp: Spec, P: Params): Peak[] => keep(summits(sp, P), sp.M, P);
/* fingerprint: anchor → up to `fan` later stars within the zone (1.28 s, ±1 kHz); h = (f1, f2, Δt) packed in one integer */
export const zoneOf = (P: Params) => ({ dt: Math.max(1, Math.round((ZONE_S * SR) / P.hop)), dk: Math.round((ZONE_HZ * P.N) / SR) });
export function hashes(pk: Peak[], P: Params): Hash[] {
  const out: Hash[] = [], Z = zoneOf(P);
  for (let i = 0; i < pk.length; i++) {
    const a = pk[i];
    for (let j = i + 1, c = 0; j < pk.length && c < P.fan; j++) {
      const b = pk[j], dt = b.m - a.m;
      if (dt < 1) continue; if (dt > Z.dt) break; if (Math.abs(b.k - a.k) > Z.dk) continue;
      out.push({ h: a.k * 1048576 + b.k * 1024 + dt, t: a.m, a, b }); c++;
    }
  }
  return out;
}

/* the tunes are written the first time each is asked for; `warm` writes them one at a time while the browser is idle */
const written: Float32Array[] = [];
const tuneOf = (k: number) => (written[k] ??= synth(k));
export function warm() {
  const idle: (f: () => void) => void = typeof requestIdleCallback === 'function' ? (f) => requestIdleCallback(f) : (f) => setTimeout(f, 30);
  const next = (k: number) => { if (k < NAMES.length) idle(() => { tuneOf(k); next(k + 1); }); };
  next(0);
}
type Lib = { map: Map<number, { tune: number; t: number }[]>; frames: number; size: number };
const libs = new Map<string, Lib>(), specs = new Map<string, Spec>(), cands = new Map<string, Peak[]>(); // the tunes' summits do not depend on the star budget: found once per slice length
/** The fingerprint library of the four tunes, built with the same knobs as the snippet (cached per setting). */
export function library(P: Params): Lib {
  const key = [P.N, P.hop, P.dk, P.dm, P.perSec, P.fan].join(',');
  let L = libs.get(key);
  if (!L) {
    const map = new Map<number, { tune: number; t: number }[]>(); let frames = 0, size = 0;
    NAMES.map((_, k) => tuneOf(k)).forEach((x, tune) => {
      const sk = `${tune},${P.N},${P.hop}`; let sp = specs.get(sk); if (!sp) specs.set(sk, (sp = spectro(x, P.N, P.hop))); frames = sp.M;
      const ck = `${sk},${P.dk},${P.dm}`; let cd = cands.get(ck); if (!cd) cands.set(ck, (cd = summits(sp, P)));
      for (const f of hashes(keep(cd, sp.M, P), P)) { let a = map.get(f.h); if (!a) map.set(f.h, (a = [])); a.push({ tune, t: f.t }); size++; }
    });
    libs.set(key, (L = { map, frames, size }));
  }
  return L;
}
function match(hs: Hash[], P: Params): Vote[] {
  const LIB = library(P).map, votes = NAMES.map(() => new Map<number, number>());
  for (const x of hs) {
    const hits = LIB.get(x.h); if (!hits) continue;
    for (const y of hits) { const d = y.t - x.t; if (d >= 0) votes[y.tune].set(d, (votes[y.tune].get(d) || 0) + 1); }
  }
  return votes.map((mp) => { let best = 0, at = 0; for (const [d, c] of mp) if (c > best) { best = c; at = d; } return { mp, best, at }; });
}

export type Snippet = { P: Params; tune: number; start: number; noise: number; x: Float32Array; sp: Spec; pk: Peak[]; hs: Hash[]; res: Vote[]; survive: number; snr: number; winner: number; runnerUp: number; lookups: number };

/** `snipS` seconds of `tune` from sample `start`, mixed with bar noise (voices as broadband hiss, glasses as clinks). */
export function makeSnippet(tune: number, start: number, noise: number, P: Params = DEFAULTS): Snippet {
  const src = tuneOf(tune), n = P.snipS * SR, clean = src.slice(start, start + n);
  let e = 0; for (const v of clean) e += v * v; const rms = Math.sqrt(e / n);
  const r = rng(7 + start), x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = 0.7 * clean[i] + noise * 1.6 * rms * r.gauss();
  for (let c = 0; c < Math.round(noise * 14); c++) {
    const i0 = (r() * (n - 600)) | 0, f = 1500 + r() * 2000, w = (2 * Math.PI * f) / SR;
    for (let i = 0; i < 600; i++) x[i0 + i] += noise * 2 * rms * Math.exp(-i / 120) * Math.sin(w * i);
  }
  const sp = spectro(x, P.N, P.hop), pk = peaks(sp, P), hs = hashes(pk, P), res = match(hs, P);
  const cp = peaks(spectro(clean, P.N, P.hop), P), set = new Set(pk.map((p) => p.m * 1000 + p.k));
  const survive = cp.filter((p) => set.has(p.m * 1000 + p.k) || set.has(p.m * 1000 + p.k - 1) || set.has(p.m * 1000 + p.k + 1)).length / Math.max(1, cp.length);
  let e2 = 0; for (const v of x) e2 += v * v;
  const snr = noise === 0 ? Infinity : 10 * Math.log10((0.49 * e) / Math.max(1e-12, e2 - 0.49 * e));
  let winner = 0; res.forEach((v, i) => { if (v.best > res[winner].best) winner = i; });
  const runnerUp = Math.max(0, ...res.filter((_, i) => i !== winner).map((v) => v.best));
  const LIB = library(P).map; let lookups = 0; for (const h of hs) if (LIB.has(h.h)) lookups++;
  return { P, tune, start, noise, x, sp, pk, hs, res, survive, snr, winner, runnerUp, lookups };
}
/** A clear answer: enough votes in one shift, and well ahead of every other song. */
export const isClear = (s: Snippet) => s.res[s.winner].best >= MIN_VOTES && s.res[s.winner].best >= LEAD * s.runnerUp;

/** One N-sample slice from second `t`: magnitude in dB for bins 0..N/2−1 (f_k = k·f_s/N). */
export function slice(x: Float32Array, t: number, N: number): Float32Array {
  const i0 = Math.max(0, Math.min(x.length - N, Math.floor(t * SR))), re = new Float32Array(N), im = new Float32Array(N), w = hannOf(N);
  for (let i = 0; i < N; i++) re[i] = x[i0 + i] * w[i];
  fftOf(N)(re, im);
  const db = new Float32Array(N / 2);
  for (let k = 0; k < N / 2; k++) db[k] = 20 * Math.log10(Math.hypot(re[k], im[k]) + 1e-6);
  return db;
}

/** Every library hit of a snippet's fingerprints, as (song, time shift, snippet frame), in snippet time order. */
export function hitsOf(s: Snippet) {
  const LIB = library(s.P).map, out: { tune: number; d: number; t: number }[] = [];
  for (const x of s.hs) for (const y of LIB.get(x.h) ?? []) { const d = y.t - x.t; if (d >= 0) out.push({ tune: y.tune, d, t: x.t }); }
  return out.sort((a, b) => a.t - b.t);
}
/** Votes counted from the fingerprints heard up to frame `upTo`. */
export function votesUpTo(hits: { tune: number; d: number; t: number }[], upTo: number) {
  const mp = NAMES.map(() => new Map<number, number>());
  for (const h of hits) { if (h.t > upTo) break; mp[h.tune].set(h.d, (mp[h.tune].get(h.d) || 0) + 1); }
  const res = mp.map((m) => { let best = 0, at = 0; for (const [d, c] of m) if (c > best) { best = c; at = d; } return { mp: m, best, at }; });
  let w = 0; res.forEach((v, i) => { if (v.best > res[w].best) w = i; });
  const runner = Math.max(0, ...res.filter((_, i) => i !== w).map((v) => v.best));
  return { res, w, runner, clear: res[w].best >= MIN_VOTES && res[w].best >= LEAD * runner };
}

/** The N samples under second `t`, as the transform receives them: raw, and multiplied by the Hann window. */
export function frameOf(x: Float32Array, t: number, N: number) {
  const i0 = Math.max(0, Math.min(x.length - N, Math.floor(t * SR))), w = hannOf(N), raw = x.subarray(i0, i0 + N), win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = raw[i] * w[i];
  return { raw, win, w };
}
/** How far a steady tone stands above white noise in one bin, in dB, beyond their ratio in the samples:
    the tone's bin grows like N/4 (the window's sum over 2), the noise's like √(3N/8), so the gain is 10·log10(N/6). */
export const binGainDb = (N: number) => 10 * Math.log10(N / 6);
/** Chance votes one (song, shift) bin expects if n snippet fingerprints and L library ones fell evenly on F values. */
export const chancePerBin = (n: number, L: number, F: number, bins: number) => (n * L) / F / bins;

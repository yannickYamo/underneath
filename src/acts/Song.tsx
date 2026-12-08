/* Act 1. Name a song from five seconds of noise.
   The reader scrubs a playhead through the snippet and hears it. Behind the playhead the sound stands up as
   a hairline landscape (time along, frequency into the distance, loudness as height); the scene keeps its peaks,
   pairs them into fingerprints, and counts the votes the fingerprints cast up to the playhead.
   Every number on the page is computed from the snippet and the parameters. */
import { useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { Act, P as bind, type ParamDef, type Readout, type Step, type Outcome } from '../ui/Act';
import { Choice, Param } from '../ui/Param';
import { Box, Dot, IsoScene, Label, Plane, Wire } from '../iso/iso';
import { proj, toWorld, type P3 } from '../iso/space';
import { useEased, useFrame, useOnScreen } from '../lib/anim';
import { fmt, rng } from '../lib/num';
import { useSvgScale } from './rank/useSvgScale';
import { DEFAULTS, FLOOR_DB, LEAD, MIN_VOTES, NAMES, SR, TUNE_S, binGainDb, chancePerBin, frameOf, hitsOf, library, makeFFT, makeSnippet, slice, votesUpTo, zoneOf, type Params, type Peak, type Snippet } from './song/dsp';
import { SliceFig } from './song/SliceFig';
import { smooth } from '../lib/curve';
import '../styles/song.css';

const T = String.raw;
const TX = 10, TY = 5, RX = 44, RY = 48, HMAX = 1.25;
const xOf = (i: number) => ((i + 0.5) / RX) * TX;
const pick = rng(2024);
const align = (s: number, P: Params) => Math.max(0, Math.min(Math.floor(((TUNE_S - P.snipS) * SR) / P.hop) * P.hop, Math.round(s / P.hop) * P.hop));
const randomStart = (P: Params) => align(pick() * (TUNE_S - P.snipS) * SR, P);
const c01 = (v: number) => Math.max(0, Math.min(1, v));
const int = (x: number) => Math.round(x).toLocaleString('en-US');
const NB = 30; // time-shift bins on the vote board
const SPAN = 14; // slices a vote spends in the air before it lands
const START_STEP = 4096 / SR; // a whole number of slices at every slice length
const tx = (x: number) => int(x).replace(/,/g, '{,}');
const sci = (x: number) => { if (!(x > 0)) return '0'; const e = Math.floor(Math.log10(x)); return e >= -2 ? fmt(x, 3) : T`${fmt(x / 10 ** e, 1)}\times10^{${e}}`; };
/** three significant figures, in TeX */
const sig = (x: number) => { if (!(x > 0)) return '0'; const e = Math.floor(Math.log10(x)); return e >= -2 && e <= 3 ? fmt(x, Math.max(0, 2 - e)) : T`${fmt(x / 10 ** e, 2)}\times10^{${e}}`; };
/** log10 of v! */
const logFact = (v: number) => { let s = 0; for (let i = 2; i <= v; i++) s += Math.log10(i); return s; };

/** A loudness curtain: a line of points with a fill down to the floor, so nearer curtains hide farther ones. */
function Curtain({ pts, stroke, width = 0.8, opacity = 1 }: { pts: P3[]; stroke: string; width?: number; opacity?: number }) {
  const a = pts[0], b = pts[pts.length - 1];
  const line = smooth(pts.map((p) => proj(...p))), foot = [proj(b[0], b[1], 0), proj(a[0], a[1], 0)].map((q) => `L${q.join(',')}`).join('');
  return (
    <g opacity={opacity}>
      <path d={`${line}${foot}Z`} style={{ fill: 'var(--surface)', stroke: 'none' }} />
      <path d={line} style={{ fill: 'none', stroke, strokeWidth: width, vectorEffect: 'non-scaling-stroke', strokeLinejoin: 'round', strokeLinecap: 'round' }} />
    </g>
  );
}

export default function Song() {
  const reduce = !!useReducedMotion();
  const sceneRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const seen = useOnScreen(sceneRef);
  const { s: px, w: sw } = useSvgScale(svgRef);
  const narrow = sw < 600;

  const [step, setStepRaw] = useState(0);
  const [P, setP] = useState<Params>(DEFAULTS);
  const [tune, setTune] = useState(2);
  const [noise, setNoise] = useState(0.35);
  const [start, setStart] = useState(() => randomStart(DEFAULTS));
  const st = align(start, P);
  const sn: Snippet = useMemo(() => makeSnippet(tune, st, noise, P), [tune, st, noise, P]);
  const { M, K } = sn.sp;
  const lib = library(P), zone = zoneOf(P);
  const setParam = (q: Partial<Params>) => setP((o) => ({ ...o, ...q }));

  /* ---- the playhead: idles forward in the first step, sweeps once in the last, follows the reader's finger ---- */
  const [head, setHead] = useState(1.6);
  const touched = useRef(false), sweep = useRef(false), drag = useRef(false), acc = useRef(0);
  const acRef = useRef<AudioContext | null>(null);
  const [play, setPlay] = useState<{ t0: number; from: number } | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const setStep = (i: number) => {
    setStepRaw(i);
    if (i === 3) { sweep.current = !reduce; setHead(reduce ? P.snipS - 0.01 : 0); }
  };
  const idle = step === 0 && !touched.current && !reduce;
  useFrame((dt) => {
    acc.current += dt; if (acc.current < 1 / 30) return;
    const d = acc.current; acc.current = 0;
    if (play && acRef.current) { setHead(Math.min(P.snipS - 0.01, play.from + acRef.current.currentTime - play.t0)); return; }
    if (drag.current) return;
    if (sweep.current) setHead((h) => { const n = h + d * (P.snipS / 3.2); if (n >= P.snipS - 0.01) { sweep.current = false; return P.snipS - 0.01; } return n; });
    else if (idle) setHead((h) => (h + d * 0.45) % P.snipS);
  }, seen && (idle || sweep.current || !!play));
  const hd = Math.min(head, P.snipS - 0.01), xh = (hd / P.snipS) * TX;
  const mHead = (hd * SR) / P.hop; // frames heard so far

  /* ---- sound: the whole snippet, or a short grain under the finger ---- */
  const buf = useMemo(() => ({ sn, b: null as AudioBuffer | null }), [sn]);
  const bufferOf = (ac: AudioContext) => {
    if (buf.b) return buf.b;
    let mx = 1e-9; for (const v of sn.x) mx = Math.max(mx, Math.abs(v));
    const b = ac.createBuffer(1, sn.x.length, SR), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (0.8 * sn.x[i]) / mx;
    return (buf.b = b);
  };
  const lastGrain = useRef(0);
  const grain = (at: number) => {
    try {
      const ac = (acRef.current ||= new AudioContext()), now = ac.currentTime;
      if (now - lastGrain.current < 0.06) return; lastGrain.current = now;
      const src = ac.createBufferSource(), g = ac.createGain();
      src.buffer = bufferOf(ac); src.connect(g); g.connect(ac.destination);
      g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(0.9, now + 0.015); g.gain.linearRampToValueAtTime(0, now + 0.13);
      src.start(now, Math.max(0, at - 0.02), 0.14);
    } catch { /* no audio on this device */ }
  };
  const playIt = () => {
    try {
      const ac = (acRef.current ||= new AudioContext()), from = hd > P.snipS - 0.2 ? 0 : hd;
      const src = ac.createBufferSource(); src.buffer = bufferOf(ac); src.connect(ac.destination);
      sweep.current = false; touched.current = true;
      src.start(ac.currentTime, from); setPlay({ t0: ac.currentTime, from });
      src.onended = () => setPlay(null);
    } catch { setPlay(null); }
  };
  const scrubTo = (clientX: number, clientY: number) => {
    if (!svgRef.current) return;
    const [x] = toWorld(svgRef.current, clientX, clientY, HMAX * 0.3);
    const t = Math.max(0, Math.min(P.snipS - 0.01, (x / TX) * P.snipS));
    setHead(t); grain(t);
  };

  /* ---- the landscape: RX curtains × RY points, loudness in [0,1] above the 70th percentile ---- */
  const G = useMemo(() => {
    const { S } = sn.sp, g = new Float32Array(RX * RY), half = K / (RY - 1) / 2;
    for (let i = 0; i < RX; i++) {
      const m0 = Math.floor((i * M) / RX), m1 = Math.max(m0 + 1, Math.floor(((i + 1) * M) / RX));
      for (let j = 0; j < RY; j++) {
        const kc = (1 - j / (RY - 1)) * K, k0 = Math.max(0, Math.floor(kc - half)), k1 = Math.min(K - 1, Math.ceil(kc + half));
        let v = -1e9; for (let m = m0; m < m1; m++) for (let k = k0; k <= k1; k++) v = Math.max(v, S[m * K + k]);
        g[i * RY + j] = v;
      }
    }
    const sorted = Float32Array.from(g).sort(), lo = sorted[Math.floor(sorted.length * 0.7)], hi = sorted[sorted.length - 1];
    for (let n = 0; n < g.length; n++) g[n] = c01((g[n] - lo) / Math.max(1e-6, hi - lo)) ** 1.25;
    return g;
  }, [sn, M, K]);
  const amp = c01(useEased(step < 3 ? 1 : 0, 5));
  const board = c01(useEased(step === 3 ? 1 : 0, 5));
  const starAt = (p: Peak): P3 => {
    const i = Math.min(RX - 1, Math.floor((p.m / M) * RX)), j = Math.round((1 - p.k / K) * (RY - 1));
    return [xOf(i), (j / (RY - 1)) * TY, G[i * RY + j] * HMAX * amp];
  };

  /* ---- the slice under the playhead ---- */
  const headKey = Math.round(hd * 40);
  const sliceDb = useMemo(() => slice(sn.x, headKey / 40, P.N), [sn, headKey, P.N]);
  const spec = useMemo(() => {
    const Kn = sliceDb.length, floor = Float32Array.from(sliceDb).sort()[Kn >> 1];
    let mx = -1e9, top = 3; for (let k = 3; k < Kn; k++) if (sliceDb[k] > mx) { mx = sliceDb[k]; top = k; }
    return { a: Array.from(sliceDb, (v) => c01((v - floor) / Math.max(6, mx - floor))), top, topHz: (top * SR) / P.N };
  }, [sliceDb, P.N]);
  const fr = useMemo(() => frameOf(sn.x, headKey / 40, P.N), [sn, headKey, P.N]);
  const near = sn.pk.filter((p) => Math.abs(p.m - mHead) <= P.dm);
  // energy of the windowed slice, counted in time and in frequency (Parseval)
  const energy = useMemo(() => {
    const re = Float32Array.from(fr.win), im = new Float32Array(P.N); makeFFT(P.N)(re, im);
    let t = 0, f = 0; for (let i = 0; i < P.N; i++) { t += fr.win[i] ** 2; f += re[i] ** 2 + im[i] ** 2; }
    return { t, f: f / P.N };
  }, [fr, P.N]);

  /* ---- fingerprints: the anchor nearest the playhead ---- */
  const anchors = useMemo(() => [...new Set(sn.hs.map((h) => h.a))], [sn]);
  const anchor = anchors.length ? anchors.reduce((b, a) => (Math.abs(a.m - mHead) < Math.abs(b.m - mHead) ? a : b)) : undefined;
  const pairs = anchor ? sn.hs.filter((h) => h.a === anchor) : [];
  const space = K * (2 * zone.dk + 1) * zone.dt;

  /* ---- votes, counted up to the playhead ---- */
  const hits = useMemo(() => hitsOf(sn), [sn]);
  const V = useMemo(() => votesUpTo(hits, mHead), [hits, Math.floor(mHead)]); // eslint-disable-line react-hooks/exhaustive-deps
  const D = lib.frames - M + 1, fullBest = Math.max(MIN_VOTES, ...sn.res.map((v) => v.best));
  const won = V.res[V.w], foundS = (won.at * P.hop) / SR;
  const right = V.clear && V.w === tune && won.at * P.hop === st;
  const towers = useMemo(() => {
    const out: { x: number; y: number; h: number; win: boolean; key: string }[] = [];
    V.res.forEach((v, ti) => {
      const counts = new Float32Array(NB);
      for (const [d, c] of v.mp) { const b = Math.min(NB - 1, Math.floor((d / D) * NB)); counts[b] = Math.max(counts[b], c); }
      const winBin = Math.min(NB - 1, Math.floor((v.at / D) * NB));
      for (let b = 0; b < NB; b++) if (counts[b] > 0) out.push({ key: `${ti}-${b}`, x: (b * TX) / NB, y: 0.35 + ti * 1.17, h: Math.max(0.04, (counts[b] / fullBest) * 2.6), win: ti === V.w && b === winBin && V.clear });
    });
    return out.sort((a, b) => a.x + a.y - (b.x + b.y));
  }, [V, D, fullBest]);

  /* ---- votes in the air: each match leaves the playhead and lands in its (song, shift) bin as it is counted ---- */
  const binOf = (d: number) => Math.min(NB - 1, Math.floor((d / D) * NB));
  const winBin = binOf(won.at);
  const flights = step === 3 && board > 0.6 ? hits.filter((h) => h.t > mHead && h.t - mHead <= SPAN).slice(0, 48).map((h, i) => {
    const b = binOf(h.d), tw = towers.find((q) => q.key === `${h.tune}-${b}`);
    const A: P3 = [xh, TY + 0.12, 0], B: P3 = [(b + 0.5) * (TX / NB), 0.35 + h.tune * 1.17 + 0.31, tw ? tw.h : 0];
    const at = (p: number): P3 => { const e = 1 - (1 - c01(p)) ** 3; return [A[0] + (B[0] - A[0]) * e, A[1] + (B[1] - A[1]) * e, A[2] + (B[2] - A[2]) * e + 0.9 * Math.sin(Math.PI * e)]; };
    const p = 1 - (h.t - mHead) / SPAN, win = V.clear && h.tune === V.w && b === winBin;
    return <g key={`f${i}-${h.t}-${h.d}-${h.tune}`}><Wire pts={[at(p - 0.1), at(p - 0.05), at(p)]} tone={win ? 'accent' : 'ink'} width={0.8} opacity={0.6} /><Dot at={at(p)} r={px * 2.4} tone={win ? 'accent' : 'ink'} /></g>;
  }) : null;
  const rail = board > 0.02 && (
    <g key="rail" opacity={board}>
      <Wire pts={[[0, TY + 0.12, 0], [TX, TY + 0.12, 0]]} width={0.7} opacity={0.6} />
      <Wire pts={[[0, TY + 0.12, 0], [xh, TY + 0.12, 0]]} tone="ink" width={1.4} />
      <Wire pts={[[xh, TY + 0.12, 0], [xh, TY + 0.12, 0.3]]} tone="ink" width={0.8} />
      <Dot at={[xh, TY + 0.12, 0.3]} r={px * 3} tone="ink" />
      <Label at={[xh, TY + (xh > TX * 0.62 ? 1.5 : 0.55), 0]} align={hd < 1 ? "start" : "end"} tone="ink" size={px * (narrow ? 11 : 12)}>{`heard ${fmt(hd, 1)} s`}</Label>
    </g>
  );

  /* ---- drawing ---- */
  const fs = px * (narrow ? 11 : 12);
  const curtains = Array.from({ length: RX }, (_, i) => {
    const x = xOf(i), heard = step > 0 || x <= xh, a = heard ? amp : 0;
    if (amp < 0.02) return null;
    const pts: P3[] = Array.from({ length: RY }, (_, j) => [x, (j / (RY - 1)) * TY, G[i * RY + j] * HMAX * a]);
    return <Curtain key={i} pts={pts} stroke={heard && step === 0 ? 'var(--text)' : 'var(--wire)'} opacity={heard ? 1 : 0.45} width={heard && step === 0 ? 0.9 : 0.7} />;
  });
  // the playhead sheet stands in the landscape at its own depth
  const cut = Math.min(RX, Math.max(0, Math.floor((xh / TX) * RX + 0.5)));
  const zTop = HMAX * 1.35;
  const sheet = step < 3 && (
    <g key="sheet">
      <Plane plane="right" x={xh} y={0} z={zTop}>
        <rect x={0} y={0} width={TY} height={zTop} style={{ fill: 'var(--accent)', fillOpacity: 0.05, stroke: 'var(--text)', strokeWidth: 0.8, vectorEffect: 'non-scaling-stroke' }} />
        {step === 0 && (() => { const d = smooth(spec.a.map((v, k) => [TY * (1 - k / (spec.a.length - 1)), zTop - v * HMAX * 1.15] as const)); return <>
          <path d={`${d}L0,${zTop}L${TY},${zTop}Z`} style={{ fill: 'var(--text)', fillOpacity: 0.07, stroke: 'none' }} />
          <path d={d} style={{ fill: 'none', stroke: 'var(--text)', strokeWidth: 1.4, vectorEffect: 'non-scaling-stroke', strokeLinejoin: 'round', strokeLinecap: 'round' }} />
        </>; })()}
      </Plane>
    </g>
  );
  const pins = step >= 1 && step <= 2 && sn.pk.map((p, k) => {
    const s = starAt(p), on = step === 1 ? Math.abs(p.m - mHead) <= P.dm : p === anchor, top: P3 = [s[0], s[1], s[2] + 0.3];
    return <g key={`p${k}`} opacity={on ? 1 : step === 2 ? 0.35 : 0.7}><Wire pts={[s, top]} tone="ink" width={0.8} /><Dot at={top} r={px * (on ? 4 : 2.2)} tone="ink" /></g>;
  });
  const arcs = step === 2 && anchor && pairs.map((h, k) => {
    const A = starAt(h.a), B = starAt(h.b);
    const pts: P3[] = Array.from({ length: 15 }, (_, q) => { const s = q / 14; return [A[0] + (B[0] - A[0]) * s, A[1] + (B[1] - A[1]) * s, A[2] + 0.3 + (B[2] - A[2]) * s + 0.9 * Math.sin(Math.PI * s)]; });
    return <Wire key={`a${k}`} pts={pts} tone="ink" width={1.3} dashed />;
  });

  const sceneSvg = (
    <IsoScene svgRef={svgRef} bounds={{ x0: -0.4, x1: TX + 0.4, y0: -0.3, y1: TY + 1.0, z0: -0.35, z1: zTop + 0.2 }} pad={0.03}
      label="The snippet's sound as a landscape: time along, frequency into the distance, loudness as height, with a playhead you can drag"
      style={{ width: '100%', height: '100%', display: 'block', cursor: 'ew-resize' }}
      onPointerDown={(e) => { (e.target as Element).setPointerCapture?.(e.pointerId); drag.current = true; touched.current = true; sweep.current = false; setScrubbing(true); scrubTo(e.clientX, e.clientY); }}
      onPointerMove={(e) => { if (drag.current) scrubTo(e.clientX, e.clientY); }}
      onPointerUp={() => { drag.current = false; setScrubbing(false); }} onPointerCancel={() => { drag.current = false; setScrubbing(false); }}>
      <Box x={-0.3} y={-0.3} z={-0.25} w={TX + 0.6} d={TY + 0.6} h={0.25} tone="plinth" />
      {curtains.slice(0, cut)}
      {sheet}
      {curtains.slice(cut)}
      {pins}
      {arcs}
      {board > 0.02 && towers.map((b) => <Box key={b.key} x={b.x + 0.04} y={b.y} w={TX / NB - 0.08} d={0.62} h={b.h * board} tone={b.win ? 'answer' : 'slab'} />)}
      {rail}
      {flights}
      {step < 3 && <Label at={[-0.2, TY + 0.45, 0]} align="end" size={fs}>0 s</Label>}
      <Label at={[TX, TY + 0.75, 0]} align="end" size={fs}>{step === 3 ? `${narrow ? 'snippet starts' : 'where in the song the snippet starts'}, 0 → ${TUNE_S - P.snipS} s` : `time → ${P.snipS} s`}</Label>
      {board > 0.6 && !narrow && NAMES.map((t, ti) => <Label key={t} at={[-0.15, 0.35 + ti * 1.17 + 0.31, 0]} align="end" size={fs} tone={V.clear && ti === V.w ? 'accent' : undefined}>{t}</Label>)}
      {step < 3 && !narrow && <g key="loud"><Wire pts={[[-0.12, TY, 0], [-0.12, TY, HMAX]]} width={0.8} opacity={0.7} /><Label at={[-0.12, TY, HMAX + 0.12]} align="middle" size={fs}>louder ↑</Label></g>}
      {step < 3 && !narrow && <Label at={[TX + 0.9, 0.6, 0]} size={fs}>{`${SR / 2000} kHz`}</Label>}
      {step < 3 && !narrow && <Label at={[TX + 0.5, TY - 0.2, 0]} size={fs}>frequency 0 Hz</Label>}
    </IsoScene>
  );

  /* ---- the callout and its leader ---- */
  const cw = narrow ? 172 : 252;
  const target: P3 | null = step < 2 ? [xh, TY * 0.5, zTop] : step === 2 ? (anchor ? [...starAt(anchor).slice(0, 2), starAt(anchor)[2] + 0.3] as P3 : null)
    : (() => { const t = towers.find((b) => b.win) ?? null; return t ? [t.x + TX / NB / 2, t.y + 0.31, t.h * board] as P3 : null; })();
  let lead: [number, number] | null = null;
  const svgEl = svgRef.current, host = sceneRef.current;
  if (svgEl && host && target) {
    const m = svgEl.getScreenCTM(), hb = host.getBoundingClientRect();
    if (m) { const [X, Y] = proj(...target); const q = new DOMPoint(X, Y).matrixTransform(m); lead = [q.x - hb.left, q.y - hb.top]; }
  }
  // the slice as a graph: frequency along, loudness up, a dotted grid on whole kilohertz, the loudest frequency flagged
  const SW = cw - 18, SH = narrow ? 58 : 84, ST = 14, kHz = SR / 2000, last = spec.a.length - 1;
  const mini = (marks: number[]) => {
    const X = (k: number) => (k / last) * SW, Y = (v: number) => ST + SH - v * (SH - 3);
    const d = smooth(spec.a.map((v, k) => [X(k), Y(v)] as const));
    const fx = X(spec.top), fy = Y(spec.a[Math.min(spec.top, last)]), word = `${int(spec.topHz)} Hz`, fw = word.length * 5.9 + 10, left = fx + 8 + fw > SW;
    return (
      <svg className="plot sg-mini" viewBox={`0 0 ${SW} ${ST + SH + 14}`} width={SW} height={ST + SH + 14} aria-hidden="true">
        {Array.from({ length: kHz - 1 }, (_, q) => <line key={q} className="grid" x1={((q + 1) / kHz) * SW} x2={((q + 1) / kHz) * SW} y1={ST} y2={ST + SH} />)}
        <line className="grid" x1={0} x2={SW} y1={ST + SH / 2} y2={ST + SH / 2} />
        <rect className="frame" x={0} y={ST} width={SW} height={SH} />
        <path className="area" d={`${d}L${SW},${ST + SH}L0,${ST + SH}Z`} /><path className="line" d={d} />
        <line className="base" x1={0} x2={SW} y1={ST + SH} y2={ST + SH} />
        {marks.length === 0 && <>
          <line className="cursor" x1={fx} x2={fx} y1={fy} y2={ST + SH} /><circle className="dot" cx={fx} cy={fy} r={3.4} />
          <g className="flag" transform={`translate(${left ? fx - 8 - fw : fx + 8},${Math.max(0, Math.min(ST + SH - 16, fy - 7))})`}><rect width={fw} height={14} rx={2} /><text x={fw / 2} y={10.2} textAnchor="middle">{word}</text></g>
        </>}
        {marks.map((k, i) => { const x = X(k), y = Y(spec.a[Math.min(k, last)]); return <g key={i}><line className="stem" x1={x} x2={x} y1={y} y2={Math.max(ST + 3, y - 9)} /><circle className="ring" cx={x} cy={Math.max(ST + 3, y - 9)} r={2.6} /></g>; })}
        {Array.from({ length: kHz + 1 }, (_, q) => <text key={q} className="tick" x={(q / kHz) * SW} y={ST + SH + 11} textAnchor={q === 0 ? 'start' : q === kHz ? 'end' : 'middle'}>{q === kHz ? `${q} kHz` : q}</text>)}
      </svg>
    );
  };
  const hz = (k: number) => int((k * SR) / P.N);
  const callout = (
    <div className="callout sg-call" style={{ width: cw }}>
      {step === 0 && <><div className="callout-h"><span>spectrum</span><b>{fmt(hd, 2)} s</b></div>{mini([])}</>}
      {step === 1 && <><div className="callout-h"><span>peaks here</span><b>{near.length}</b></div>{mini(near.map((p) => p.k))}</>}
      {step === 2 && <>
        <div className="callout-h"><span>this peak</span><b>{anchor ? `${hz(anchor.k)} Hz` : '—'}</b></div>
        <ol className="sg-rows">{pairs.slice(0, narrow ? 3 : 5).map((h, i) => <li key={i}><span>{hz(h.b.k)} Hz</span><span>+{fmt(((h.b.m - h.a.m) * P.hop) / SR, 2)} s</span></li>)}</ol>
      </>}
      {step === 3 && <>
        <div className="callout-h"><span>votes</span><b className={V.clear ? 'on' : undefined}>{V.clear ? 'clear' : 'not yet'}</b></div>
        <ol className="sg-rows">{V.res.map((v, i) => <li key={i} className={V.clear && i === V.w ? 'on' : undefined}><span>{NAMES[i]}</span><span>{v.best}</span></li>)}</ol>
      </>}
    </div>
  );
  const scene = (
    <>
      {sceneSvg}
      {lead && (
        <svg className="leader" aria-hidden="true">
          <polyline points={`${(host?.clientWidth ?? 0) - 14 - cw},${narrow ? 40 : 46} ${lead[0] + 12},${lead[1] - 12} ${lead[0]},${lead[1]}`} />
          <circle cx={lead[0]} cy={lead[1]} r={3} />
        </svg>
      )}
      {callout}
      <button type="button" className="sg-play" aria-pressed={!!play} onClick={playIt}>{play ? 'playing' : '▶ hear the snippet'}</button>
    </>
  );

  /* ---- the steps ---- */
  const df = SR / P.N, winMs = (P.N / SR) * 1000;
  const surv = Math.round(sn.survive * 100), noisePct = Math.round(noise * 100);
  const budget = Math.round((P.perSec * ((M - 1) * P.hop + P.N)) / SR), gain = binGainDb(P.N);
  const J = NAMES.length, nL = (sn.hs.length * lib.size) / space, lam = chancePerBin(sn.hs.length, lib.size, space, J * D);
  let cast = 0; for (const v of V.res) for (const c of v.mp.values()) cast += c;
  const scatter = (cast - won.best) / (J * D), startS = st / SR;
  const first = pairs[0];
  const chooseTune = (v: number) => { setTune(v); setStart(randomStart(P)); sweep.current = !reduce; setHead(reduce ? P.snipS - 0.01 : 0); };
  const pN: ParamDef = { label: 'slice length, N samples', value: P.N, values: [256, 512, 1024], set: (n) => setParam({ N: n, hop: n / 2 }) };
  const pT: ParamDef = { label: 'playhead, seconds', value: hd, min: 0, max: P.snipS - 0.01, step: 0.05, set: (v) => { touched.current = true; sweep.current = false; setHead(v); } };
  const pR: ParamDef = { label: 'peaks per second', value: P.perSec, min: 4, max: 60, step: 1, set: (v) => setParam({ perSec: v }) };
  const pZ: ParamDef = { label: 'room noise, percent', value: noisePct, min: 0, max: 100, step: 5, set: (v) => setNoise(v / 100) };
  const pC: ParamDef = { label: 'pairs per peak', value: P.fan, min: 1, max: 10, step: 1, set: (v) => setParam({ fan: v }) };
  const pS: ParamDef = { label: 'where in the song the snippet starts, seconds', value: startS, min: 0, max: Math.floor((TUNE_S - P.snipS) / START_STEP) * START_STEP, step: START_STEP, set: (v) => setStart(align(v * SR, P)) };
  const snrTxt = Number.isFinite(sn.snr) ? `${fmt(sn.snr, 1)} dB` : 'none';
  const noiseTxt = (v: number) => `${v}% · SNR ${snrTxt}`;
  const sliceTxt = (v: number) => `${v} · ${Math.round((v / SR) * 1000)} ms`;
  const zoneS = (zone.dt * P.hop) / SR, zoneHz = (zone.dk * SR) / P.N;
  const fact = (v: number) => { let f = 1; for (let i = 2; i <= v; i++) f *= i; return f; };
  const C = (2 * P.dm + 1) * (2 * P.dk + 1), rhoDb = 10 * Math.log10(Math.log(100 * (C - 1))); // per-bin SNR that loses a note under 1% of the time
  const ops = (P.N / 2) * Math.log2(P.N), semi = spec.topHz * (2 ** (1 / 12) - 1);
  const keepPair = sn.survive * (1 - (1 - sn.survive) ** P.fan), libMax = P.fan * P.perSec * J * TUNE_S;
  const pLog = won.best > 0 && lam > 0 ? Math.log10(J * D) + won.best * Math.log10(lam) - logFact(won.best) : 0;
  const pTxt = pLog >= 0 ? T`\text{the bound is }\ge1\text{: it could be chance}` : pLog > -3 ? T`\le ${sig(10 ** pLog)}` : T`\le 10^{${Math.ceil(pLog)}}`;
  const steps: Step[] = [
    {
      title: 'Split the sound into frequencies',
      body: <><p>Drag across the sound. The <b>Fourier transform</b> splits each short slice of N samples into N/2 <b>bins</b>, one per band of frequency. A longer slice separates close frequencies but blurs timing.</p><p className="step-where">Here x<sub>n</sub> are the samples, w<sub>n</sub> a window that fades the slice’s ends, X<sub>k</sub> bin k, and f<sub>s</sub> the samples per second.</p></>,
      sym: T`\begin{aligned}&X_k=\sum_{n<N}x_n\,w_n\,e^{-2\pi i kn/N}\\&\Delta f=f_s/N\end{aligned}`,
      figure: <SliceFig raw={fr.raw} win={fr.win} w={fr.w} spec={spec.a} top={spec.top} run={!reduce && (idle || !!play || scrubbing)} />,
      live: T`\begin{aligned}&N=${bind('N', P.N)}:\ \Delta f=${fmt(df, 1)}\text{ Hz},\ \Delta t=${fmt(winMs, 0)}\text{ ms}\\&t=${bind('t', fmt(hd, 2))}\text{ s}:\ \text{loudest }${tx(spec.topHz)}\text{ Hz}\end{aligned}`,
      params: { N: pN, t: pT },
      controls: <Choice label="slice length, N samples" value={P.N} options={[256, 512, 1024].map((v) => ({ v, t: sliceTxt(v) }))} onChange={pN.set} />,
      deep: [
        { say: <>A microphone measures the air pressure f<sub>s</sub> = {int(SR)} times a second. A slice is N of those numbers in a row, so it lasts N/f<sub>s</sub> seconds.</>, tex: T`x_0,\ x_1,\ \dots,\ x_{N-1},\qquad \Delta t=\frac{N}{f_s}`, live: T`\Delta t=\frac{${bind('N', P.N)}}{${tx(SR)}}\text{ s}=${fmt(winMs, 0)}\text{ ms}` },
        { say: 'Take a pure tone that fits exactly k whole cycles into the slice. Written as a point going round a circle, it is the test wave below. Its frequency is k cycles per slice.', tex: T`e^{2\pi i\,kn/N},\qquad f_k=\frac{k}{\Delta t}=\frac{k\,f_s}{N}` },
        { say: <>The transform correlates the slice with each test wave: it multiplies by the wave's conjugate and adds up. Where the sound holds that frequency the products line up and the sum is large; elsewhere they cancel. Each X<sub>k</sub> is one <b>bin</b>.</>, tex: T`\begin{aligned}&X_k=\sum_{n=0}^{N-1}x_n\,e^{-2\pi i\,kn/N}\\&x_n=A\sin\tfrac{2\pi k_0n}{N}\ \Rightarrow\ |X_{k_0}|=\tfrac{AN}{2}\end{aligned}`, live: T`k=${spec.top}:\ f_k=\frac{${spec.top}\cdot ${tx(SR)}}{${P.N}}=${tx(spec.topHz)}\text{ Hz}` },
        { say: 'Neighbouring bins are one cycle per slice apart. That is the finest difference in frequency a slice can show. Bins above half the sampling rate only mirror those below, so N/2 are kept.', tex: T`\Delta f=f_{k+1}-f_k=\frac{f_s}{N},\qquad 0\le k<\tfrac{N}{2}`, live: T`\Delta f=\frac{${tx(SR)}}{${bind('N', P.N)}}=${fmt(df, 1)}\text{ Hz},\quad ${K}\text{ bins}` },
        { say: 'A slice cuts the sound off mid-wave, and the sharp ends smear each note over every bin. A Hann window fades to zero at both ends and removes the cut. The price: it lowers this leakage but widens each peak slightly, to about two bins.', tex: T`\begin{aligned}&w_n=\tfrac12-\tfrac12\cos\frac{2\pi n}{N-1}\\&X_k=\sum_{n}x_n\,w_n\,e^{-2\pi i\,kn/N}\end{aligned}` },
        { say: 'The length of a slice and the spacing of its bins are tied. Their product is always one: lengthen the slice to separate close notes and you know less precisely when each began.', tex: T`\Delta f\cdot\Delta t=\frac{f_s}{N}\cdot\frac{N}{f_s}=1`, live: T`${fmt(df, 3)}\text{ Hz}\times${fmt(winMs / 1000, 3)}\text{ s}=1` },
        { say: 'Move the slice on by half its length, H = N/2, and repeat. The loudness in decibels of every slice m and bin k is the spectrogram: the landscape in the scene.', tex: T`\begin{aligned}&X^{(m)}_k=\sum_{n}x_{n+mH}\,w_n\,e^{-2\pi i\,kn/N}\\&S(m,k)=20\log_{10}\big|X^{(m)}_k\big|\end{aligned}`, live: T`${M}\text{ slices}\times${K}\text{ bins}=${tx(M * K)}\text{ cells}` },
        { say: 'Nothing is lost on the way. Two different test waves cancel over a slice (they are orthogonal), so the energy of the slice summed over time equals its energy summed over the bins. This is Parseval’s theorem: the transform of a windowed slice rearranges its energy, it neither adds nor removes any. The spectrogram then keeps only how loud each bin is.', tex: T`\begin{aligned}&\sum_{n=0}^{N-1}e^{2\pi i(k-l)n/N}=\begin{cases}N&k=l\\0&k\ne l\end{cases}\\&\sum_n|x_nw_n|^2=\frac1N\sum_{k=0}^{N-1}|X_k|^2\end{aligned}`, live: T`t=${bind('t', fmt(hd, 2))}\text{ s}:\ ${sig(energy.t)}=${sig(energy.f)}` },
        { say: <>Straight from the sum, N bins of N products cost N² multiplications a slice. The fast Fourier transform (FFT) does better when N is a power of two. Let E<sub>k</sub> and O<sub>k</sub> be the transforms of the even- and odd-numbered samples: two transforms of half the size, joined by one multiplication per pair of bins. Halve again and again, log₂ N times:</>, tex: T`\begin{aligned}&X_k=E_k+e^{-2\pi ik/N}O_k,\quad X_{k+N/2}=E_k-e^{-2\pi ik/N}O_k\\&C(N)=2\,C(\tfrac N2)+\tfrac N2\ \Rightarrow\ C(N)=\tfrac N2\log_2N\end{aligned}`, live: T`N=${bind('N', P.N)}:\ N^2=${tx(P.N * P.N)}\ \text{vs}\ ${tx(ops)},\ ${Math.round((P.N * P.N) / ops)}\times\text{ fewer}` },
        { say: 'A note rarely sits exactly on a bin. Read its frequency from the loudest bin and the error is at most half a bin. Halfway between two bins is the worst case: there the Hann window’s response W, taken half a bin off centre, is about 1.42 dB lower than at the centre. This scalloping loss is small next to the gain of the transform.', tex: T`|f-f_{\hat k}|\le\frac{\Delta f}{2},\qquad 20\log_{10}\frac{|W(\tfrac12)|}{|W(0)|}\approx-1.42\text{ dB}`, live: T`\tfrac{\Delta f}{2}=${fmt(df / 2, 1)}\text{ Hz}` },
        { say: <>An edge: above half the sampling rate, the Nyquist frequency, a tone cannot be told apart from a lower one. A tone at f<sub>s</sub> − f gives the same samples as one at f, up to a sign. So sound is filtered below f<sub>s</sub>/2 before it is sampled (the Nyquist–Shannon sampling theorem).</>, tex: T`\sin\frac{2\pi(f_s-f)\,n}{f_s}=-\sin\frac{2\pi f\,n}{f_s}\quad\text{for every whole }n`, live: T`\tfrac{f_s}{2}=${tx(SR / 2)}\text{ Hz}:\ ${tx(SR / 2 + 1000)}\text{ Hz looks like }${tx(SR / 2 - 1000)}\text{ Hz}` },
        { say: <>What it means here: two notes a semitone apart differ by a factor 2<sup>1/12</sup>, about 6% of the frequency. At the loudest frequency under the playhead that gap is the number of bins below. Below about two bins, with this window, a slice cannot separate the two notes.</>, tex: T`f\,\big(2^{1/12}-1\big)\approx0.0595\,f`, live: T`${tx(spec.topHz)}\text{ Hz}:\ ${fmt(semi, 1)}\text{ Hz}=${fmt(semi / df, 2)}\text{ bins at }N=${bind('N', P.N)}` },
      ],
    },
    {
      title: 'Keep the peaks',
      body: <><p>Keep only the <b>peaks</b>: cells at least as loud as every other cell within ±{P.dm} slices and ±{P.dk} bins, at most {P.perSec} per second. Noise lifts the quiet background. A peak survives while it stays above it.</p><p className="step-where">Here S(m, k) is the loudness of slice m and bin k, a = {P.dm} slices and b = {P.dk} bins.</p></>,
      sym: T`\begin{aligned}&(m,k)\text{ is a peak}\iff\\&S(m,k)=\max_{|\Delta m|\le a,\ |\Delta k|\le b}S\end{aligned}`,
      live: T`\begin{aligned}&\le${bind('r', P.perSec)}/\text{s}\times${P.snipS}\text{ s}\Rightarrow${sn.pk.length}\text{ peaks}\\&\text{noise }${bind('z', noisePct)}\%\ (\text{SNR }${Number.isFinite(sn.snr) ? fmt(sn.snr, 1) : T`\infty`}\text{ dB}):\ ${surv}\%\text{ survive}\end{aligned}`,
      params: { r: pR, z: pZ, N: pN },
      controls: <>
        <Param label="peaks per second" value={P.perSec} min={4} max={60} step={1} onChange={pR.set} />
        <Param label="room noise" value={noisePct} min={0} max={100} step={5} onChange={pZ.set} format={noiseTxt} />
      </>,
      deep: [
        { say: <>A peak is a cell of the spectrogram that is at least as loud as every cell within a slices and b bins of it, with a = {P.dm} and b = {P.dk} here. It is a local summit of the landscape.</>, tex: T`\begin{aligned}&S(m,k)\ge S(m',k')\ \text{ whenever}\\&|m'-m|\le a,\quad |k'-k|\le b\end{aligned}`, live: T`(2\cdot${P.dm}+1)(2\cdot${P.dk}+1)=${(2 * P.dm + 1) * (2 * P.dk + 1)}\text{ cells, one peak}` },
        { say: <>Of the summits, only the loudest are kept: a budget of r for each second of sound. Summits more than {FLOOR_DB} dB under the loudest cell never count, so a quiet room can fall short of the budget.</>, tex: T`\#\text{peaks}\le r\cdot T_{\text{snippet}}`, live: T`${bind('r', P.perSec)}\times${P.snipS}\text{ s}=${budget},\quad ${sn.pk.length}\text{ kept}` },
        { say: 'Why summits are notes: let A be the note’s amplitude. A steady note puts all N of its samples into one bin, where they add in step. With the window, whose values sum to N/2, that bin reaches', tex: T`|X_{k_0}|=\frac{A}{2}\sum_n w_n\approx\frac{A\,N}{4}` },
        { say: 'Let σ be the noise’s RMS. Noise has no single frequency. It lands in every bin and adds out of step, so its squares add, not its values. A bin of noise grows only like the square root of N.', tex: T`\sqrt{E\,|X_k|^2}=\sigma\sqrt{\textstyle\sum_n w_n^2}\approx\sigma\sqrt{\tfrac{3N}{8}}` },
        { say: 'Divide one by the other. In a bin, the note stands above the noise by a factor √(N/6) more than it does in the raw samples. This √(N/6) factor is the processing gain of the transform.', tex: T`\frac{A\,N/4}{\sigma\sqrt{3N/8}}=\frac{A}{\sigma}\sqrt{\frac{N}{6}}`, live: T`N=${bind('N', P.N)}:\ 10\log_{10}\tfrac{N}{6}=${fmt(gain, 1)}\text{ dB gained}` },
        { say: 'So noise lifts the floor between the peaks. A peak is lost only when the noise beside it climbs higher than the note. Two gains stack: the note’s amplitude over the noise’s RMS in the raw samples, plus what one bin adds for a note. For a sine, the power SNR is A²/2σ², so this first term is the SNR plus 3 dB.', tex: T`\begin{aligned}&S_{\text{note}}-S_{\text{noise}}\approx\\&20\log_{10}\tfrac{A}{\sigma}+10\log_{10}\tfrac{N}{6}\end{aligned}`, live: T`\text{noise }${bind('z', noisePct)}\%:\ 20\log_{10}\tfrac{A}{\sigma}\approx\text{SNR}+3=${Number.isFinite(sn.snr) ? fmt(sn.snr + 10 * Math.log10(2), 1) : T`\infty`}\text{ dB},\ \text{bin }{+}${fmt(gain, 1)}\text{ dB}` },
        { say: 'Measured on this snippet: the share of the clean tune’s peaks found again in the noisy one, in the same slice and within one bin.', tex: T`p=\frac{\#\{\text{clean peaks found again}\}}{\#\{\text{clean peaks}\}}`, live: T`p=${surv}\%` },
        { say: <>How likely is a noise cell to beat a note? Assume white Gaussian noise. A noise bin’s real and imaginary parts are then independent Gaussians, so its power |X<sub>k</sub>|² is exponential with mean σ̄², and its height is Rayleigh-distributed. Let ρ be the note’s power in its bin over σ̄², the per-bin SNR. One noise cell beats the note with chance e<sup>−ρ</sup>; any of the other C − 1 cells of the neighbourhood, at most C − 1 times that (a union bound, ignoring the noise inside the note’s own bin).</>, tex: T`\begin{aligned}&P\big(|X_k|^2>t\big)=e^{-t/\bar\sigma^2},\quad\rho=\frac{|X_{k_0}|^2}{\bar\sigma^2}=\frac{A^2}{\sigma^2}\cdot\frac N6\\&P(\text{note lost})\le(C-1)\,e^{-\rho},\quad C=(2a+1)(2b+1)\end{aligned}`, live: T`\begin{aligned}&C=${C}:\ \text{under }1\%\text{ lost once }\rho\ge\ln(100\cdot${C - 1}),\ \text{i.e. }${fmt(rhoDb, 1)}\text{ dB}\\&N=${bind('N', P.N)}:\ \text{that is }20\log_{10}\tfrac{A}{\sigma}\ge${fmt(rhoDb - gain, 1)}\text{ dB in the raw samples}\end{aligned}` },
        { say: 'An edge: pure noise has summits too. If the C cells of a neighbourhood were independent and alike, each would be the loudest with the same chance, so a cell is a summit with chance 1/C. White noise comes close. In noise the budget, not the music, sets how many peaks are kept; they do no harm only because chance matches are rare later on.', tex: T`P\big((m,k)\text{ is a summit}\big)=\frac1C,\qquad E[\#\text{summits}]\approx\frac{M\,K}{C}`, live: T`\frac{${M}\cdot${K}}{${C}}\approx${Math.round((M * K) / C)}\text{ summits},\ \text{budget }${budget}` },
        { say: <>Why peaks are robust: a change of volume by a gain g adds the same number of decibels to every cell. Which cell is loudest in its neighbourhood does not change, and the floor sits {FLOOR_DB} dB under the loudest cell, so it moves with them. The same peaks come back at any volume.</>, tex: T`S'(m,k)=S(m,k)+20\log_{10}g\ \Longrightarrow\ \text{the same peaks}` },
        { say: 'The cost of the search. Checking every cell against its whole neighbourhood takes C comparisons each. But the loudest cell of a rectangle is the loudest of its rows’ loudest, so two passes suffice: along frequency (2b + 1 cells), then along time (2a + 1).', tex: T`M K\,C\ \longrightarrow\ M K\,\big((2b+1)+(2a+1)\big)`, live: T`${tx(M * K * C)}\ \to\ ${tx(M * K * (2 * P.dk + 2 * P.dm + 2))}\text{ comparisons}` },
      ],
    },
    {
      title: 'Pair the peaks',
      body: <p>One peak is too common to look up. So each is paired with the next few peaks inside a fixed time-and-frequency zone: two frequencies and the gap between them make a <b>fingerprint</b>. It stores the gap, not the absolute time, so it survives starting late.</p>,
      sym: T`h=(f_1,\ f_2,\ t_2-t_1)`,
      live: T`\begin{aligned}&${sn.pk.length}\text{ peaks},\ \le${bind('c', P.fan)}\text{ pairs each}\Rightarrow${tx(sn.hs.length)}\\&F=${tx(space)}\text{ possible fingerprints}\end{aligned}`,
      params: { c: pC, N: pN },
      controls: <Param label="pairs per peak" value={P.fan} min={1} max={10} step={1} onChange={pC.set} />,
      deep: [
        { say: 'One peak says only “this frequency, at some moment”. A frequency is one of K bins, so a single peak matches every place that frequency was stored, and in a real library of millions of songs that is millions of places. It decides nothing.', tex: T`\#\{\text{values of one peak}\}=K=\tfrac{N}{2}`, live: T`K=${K}` },
        { say: `Pair each peak, the anchor, with peaks that follow it: at most T slices later, and at most B bins away in frequency. This zone is the same ${fmt(zoneS, 2)} s and ±${fmt(zoneHz / 1000, 1)} kHz at every slice length.`, tex: T`\begin{aligned}&(m_1,k_1)\to(m_2,k_2):\\&1\le m_2-m_1\le T,\quad |k_2-k_1|\le B\end{aligned}`, live: T`T=${zone.dt}\text{ slices},\quad B=${zone.dk}\text{ bins}` },
        { say: 'The fingerprint is the two bins and the gap between the slices, packed into one whole number so the library can find it in a single step.', tex: T`h=k_1\cdot 2^{20}+k_2\cdot 2^{10}+(m_2-m_1)`, live: first ? T`${first.a.k}\cdot 2^{20}+${first.b.k}\cdot 2^{10}+${first.b.m - first.a.m}` : undefined },
        { say: 'Count the values it can take: K choices for the first bin, 2B + 1 for the second, T for the gap.', tex: T`F=K\,(2B+1)\,T`, live: T`${K}\cdot${2 * zone.dk + 1}\cdot${zone.dt}=${tx(space)}\approx 2^{${fmt(Math.log2(space), 1)}}` },
        { say: 'Start listening s slices later and every peak’s time drops by s. Bins and gaps do not change, so the snippet makes the very fingerprints the library stored.', tex: T`\begin{aligned}&(m_1-s,\,k_1),\ (m_2-s,\,k_2)\\&\longmapsto\ (k_1,\ k_2,\ m_2-m_1)\end{aligned}` },
        { say: 'Each peak anchors up to c pairs, c being the pairs per peak. The library files every fingerprint under its value, with the song j and the time of its anchor.', tex: T`\#h\le c\cdot\#\text{peaks},\qquad h\mapsto(j,\ t_1)`, live: T`${bind('c', P.fan)}\times${sn.pk.length}=${tx(P.fan * sn.pk.length)}\ \ge\ ${tx(sn.hs.length)}` },
        { say: 'The price: a fingerprint comes back only if both of its peaks do. If a share p of the peaks survives the noise, about p² of the fingerprints do. More pairs per peak buy more chances.', tex: T`P(h\text{ survives})\approx p^{2}`, live: T`p=${surv}\%\ \Rightarrow\ p^{2}=${Math.round(sn.survive ** 2 * 100)}\%` },
        { say: 'Why the pair helps, in bits: a value that can be any of F equally likely ones carries log₂ F bits, its entropy; one peak carries at most log₂ K. If the library’s L fingerprints spread evenly over the F values, a lookup returns L/F unrelated places on average. Real music is not even, so these are best cases.', tex: T`\begin{aligned}&\log_2K\ \to\ \log_2F\ \text{bits}\\&E[\text{unrelated places per lookup}]=\frac{L}{F}\end{aligned}`, live: T`${fmt(Math.log2(K), 1)}\to${fmt(Math.log2(space), 1)}\text{ bits},\quad\frac{${tx(lib.size)}}{${tx(space)}}=${sci(lib.size / space)}` },
        { say: 'More pairs per peak buy robustness. Assume each peak survives the noise independently with chance p, and an anchor has at least c partners in its zone. The anchor still matches when it survives and not all c partners are lost:', tex: T`P(\text{anchor still matches})\approx p\,\big(1-(1-p)^{c}\big)\ \xrightarrow{\ c\to\infty\ }\ p`, live: T`p=${surv}\%,\ c=${bind('c', P.fan)}:\ ${Math.round(keepPair * 100)}\%` },
        { say: 'Storage and speed. A second of song keeps at most r peaks and each anchors at most c pairs, so J songs of T seconds store at most c·r·J·T fingerprints. A hash table finds a value in constant time on average, so looking up the snippet’s n fingerprints costs about n steps, however large the library.', tex: T`L\le c\,r\,J\,T_{\text{song}},\qquad\text{lookup cost}\approx n`, live: T`${bind('c', P.fan)}\cdot${P.perSec}\cdot${J}\cdot${TUNE_S}=${tx(libMax)}\ \ge\ L=${tx(lib.size)}` },
        { say: 'The limit: a fingerprint survives a late start, not a change of speed. Play the song faster by a fraction ε and every frequency rises by that fraction (and every gap shrinks), so bin k moves by εk bins, and a gap of Δm slices shifts by εΔm. Once either reaches half a step, the value no longer matches, and the longest pairs break first.', tex: T`k\mapsto(1+\varepsilon)\,k,\qquad\text{a match needs }\ \varepsilon k<\tfrac12\ \text{and}\ \varepsilon\,\Delta m<\tfrac12`, live: T`k=${spec.top},\ \Delta m\le${zoneOf(P).dt}:\ \varepsilon<${fmt(100 / (2 * Math.max(spec.top, zoneOf(P).dt)), 1)}\%` },
      ],
    },
    {
      title: 'Vote on the shift',
      body: <p>Each fingerprint found in the library votes for a song and a <b>time shift</b>: how far into the song your snippet starts. Chance matches scatter. True ones agree on one shift, so one tower rises alone.</p>,
      sym: T`\begin{aligned}&\delta=t_{\text{song}}-t_{\text{snip}}\\&(\hat\jmath,\hat\delta)=\arg\max_{j,\delta}\#\{h\to(j,\delta)\}\end{aligned}`,
      live: V.clear
        ? T`\begin{aligned}&\text{from }${bind('s', fmt(startS, 2))}\text{ s}:\ ${won.best}\text{ votes vs }${V.runner}\\&\Rightarrow\text{${NAMES[V.w]}},\ \hat\delta=${fmt(foundS, 2)}\text{ s}${right ? T`\ \checkmark` : T`\ (\text{wrong})`}\\&n=${tx(sn.hs.length)},\ L=${tx(lib.size)},\ F=${tx(space)}\\&J=${J},\ D=${tx(D)}\end{aligned}`
        : T`\begin{aligned}&\text{from }${bind('s', fmt(startS, 2))}\text{ s}:\ ${won.best}\text{ votes vs }${V.runner}\\&\text{not clear yet}\\&n=${tx(sn.hs.length)},\ L=${tx(lib.size)},\ F=${tx(space)}\\&J=${J},\ D=${tx(D)}\end{aligned}`,
      params: { s: pS },
      controls: <Choice label="what is playing" value={tune} options={NAMES.map((t, v) => ({ v, t }))} onChange={chooseTune} />,
      deep: [
        { say: 'Look up each fingerprint of the snippet. The library answers with every place that value was stored: a song j (one of J) and a time t′ in that song.', tex: T`h\ \longmapsto\ \{(j,\ t')\}`, live: T`${tx(sn.hs.length)}\text{ asked},\ ${sn.lookups}\text{ found},\ ${hits.length}\text{ places}` },
        { say: 'Each place casts one vote: for its song, and for the time shift at which the snippet would have to begin in that song.', tex: T`\delta=t'-t,\qquad\text{one vote for }(j,\delta)` },
        { say: <>If the snippet is song j from slice δ<sub>0</sub> on, the peak heard at t is the song’s peak at t + δ<sub>0</sub>. Every true match votes for that one shift, and they pile up.</>, tex: T`t'=t+\delta_0\ \Longrightarrow\ \delta=\delta_0\ \text{ every time}`, live: T`\delta_0=\frac{${bind('s', fmt(startS, 2))}\text{ s}\cdot ${tx(SR)}}{${P.hop}}=${st / P.hop}\text{ slices}` },
        { say: 'A chance match is a library fingerprint of another moment with the same value. Let n be the snippet’s fingerprints, L the library’s, and F the possible values. If they were uniformly random over the F values, this many would coincide:', tex: T`E[\text{chance matches}]=\frac{n\,L}{F}`, live: T`\frac{${tx(sn.hs.length)}\cdot${tx(lib.size)}}{${tx(space)}}=${fmt(nL, 2)}` },
        { say: 'Chance matches have no reason to agree. Each falls on any of J songs and about D possible shifts, so one bin of the board expects', tex: T`\lambda=\frac{n\,L}{F\cdot J\cdot D}`, live: T`\lambda=\frac{${fmt(nL, 2)}}{${J}\cdot${D}}=${sci(lam)}` },
        { say: 'Rare, independent events follow the Poisson law. The chance that any wrong bin collects v votes is at most the number of bins times the chance for one.', tex: T`P(\text{some bin}\ge v)\le J\,D\,\frac{\lambda^{v}}{v!}`, live: T`v=${MIN_VOTES}:\ \le ${sci((J * D * lam ** MIN_VOTES) / fact(MIN_VOTES))}` },
        { say: `Real music is not uniform: tunes repeat their phrases, so the scatter measured here is larger than a uniform spread, yet still far below one vote a bin. The answer is called clear at ${MIN_VOTES} votes and ${LEAD === 2 ? 'twice' : `${LEAD} times`} the runner-up.`, tex: T`\text{clear}\iff v_1\ge ${MIN_VOTES}\ \text{ and }\ v_1\ge ${LEAD}\,v_2`, live: T`v_1=${won.best},\ v_2=${V.runner},\ \text{scatter }${fmt(scatter, 3)}\text{ a bin}` },
        { say: <>Why each extra vote counts so much. The series of e<sup>v</sup> contains the term v<sup>v</sup>/v!, so v! ≥ (v/e)<sup>v</sup> and the tail is at most (eλ/v)<sup>v</sup>: once v passes eλ it falls faster than exponentially. Vote by vote, one more multiplies it by λ/(v + 1).</>, tex: T`\frac{\lambda^{v}}{v!}\le\Big(\frac{e\,\lambda}{v}\Big)^{v},\qquad\frac{\lambda^{v+1}/(v+1)!}{\lambda^{v}/v!}=\frac{\lambda}{v+1}`, live: T`v=${MIN_VOTES}\to${MIN_VOTES + 1}:\ \times${sci(lam / (MIN_VOTES + 1))}` },
        { say: 'What it means for your snippet: under the same uniform model, the chance that luck alone built a tower as tall as the winner’s, in any bin of the board, is at most', tex: T`P(\text{some bin}\ge v_1)\le J\,D\,\frac{\lambda^{v_1}}{v_1!}`, live: T`v_1=${won.best}:\ ${pTxt}` },
        { say: 'The cost. Sliding the snippet along every song and comparing at every shift would take J·D·n comparisons. The library jumps straight to the matches: n lookups, then one vote per place found.', tex: T`J\,D\,n\ \longrightarrow\ n+\#\text{places}`, live: T`${tx(J * D * sn.hs.length)}\ \to\ ${tx(sn.hs.length + hits.length)}` },
        { say: 'Why vote on the shift, not just count matches per song? Without the shift each song collects all its chance matches, about nL/(FJ). Spread over D shifts, each bin gets a D-th of that, while the true matches stay together in one bin.', tex: T`\frac{n\,L}{F\,J}\ \longrightarrow\ \lambda=\frac{n\,L}{F\,J\,D}`, live: T`${fmt(nL / J, 2)}\ \to\ ${sci(lam)}\text{ chance votes}` },
      ],
    },
  ];

  const readouts: Readout[] = [
    { label: 'playhead', value: `${fmt(hd, 2)} s` },
    step === 3 ? { label: 'votes so far', value: won.best } : { label: 'loudest here', value: `${int(spec.topHz)} Hz` },
    { label: 'peaks heard', value: sn.pk.filter((q) => q.m <= mHead).length },
    { label: 'match', value: step === 3 ? (V.clear ? `${NAMES[V.w]} · ${fmt(foundS, 1)} s` : 'listening') : '—', answer: step === 3 && right },
  ];

  // the close: what this snippet, with this noise and these settings, came to
  const bests = sn.res.map((q) => q.best), wAll = bests.indexOf(Math.max(...bests));
  const runAll = Math.max(0, ...bests.filter((_, i) => i !== wAll)), clearAll = bests[wAll] >= MIN_VOTES && bests[wAll] >= LEAD * runAll;
  const named = clearAll && wAll === tune;
  const outcome: Outcome = {
    tone: named ? 'good' : 'bad',
    head: named ? `The phone named your song: ${NAMES[tune]}.` : clearAll ? `The phone got it wrong: it heard ${NAMES[wAll]}.` : 'The phone could not name the song.',
    chose: [
      { k: 'song playing', v: NAMES[tune], opts: NAMES.map((t, v) => ({ t, on: v === tune, pick: () => chooseTune(v) })) },
      { k: 'room noise', v: noiseTxt(noisePct), param: pZ },
      { k: 'peaks per second', v: `${P.perSec}`, param: pR },
      { k: 'pairs per peak', v: `${P.fan}`, param: pC },
    ],
    trail: [
      { fig: sn.pk.length, unit: 'peaks kept', say: <>The phone keeps only the loudest points in {P.snipS} seconds of sound.</> },
      { fig: surv, suffix: '%', unit: 'survive the noise', share: surv / 100, say: <>At <b>{noisePct}%</b> noise, this share of the song’s own peaks is still found.</> },
      { fig: sn.hs.length, unit: 'fingerprints', say: <>Each peak is paired with up to <b>{P.fan}</b> peaks after it. Each pair is one fingerprint.</> },
      { fig: bests[wAll], unit: `votes for ${NAMES[wAll]}`, share: bests[wAll] / Math.max(1, bests[wAll] + runAll), answer: named,
        say: named ? <>They all agree on where in the song you are. The runner-up got <b>{runAll}</b>.</>
          : clearAll ? <>The runner-up got <b>{runAll}</b>. A clear win, for the wrong song.</>
          : <>The runner-up got <b>{runAll}</b>. Too close to call.</> },
    ],
    why: named ? <>That many votes in one place is very unlikely to be luck, so the phone answers.</>
      : clearAll ? <>The noise drowned most of {NAMES[tune]}. What was left looked like another song.</>
      : <>A lead this small could be luck, so the phone stays silent.</>,
    next: named ? (noisePct >= 90 ? 'Still right. Now keep fewer peaks and see when it fails.' : 'Raise the room noise and see when it fails.') : 'Lower the noise and the answer comes back.',
  };

  return (
    <Act id="song" n={1} title={`Name a song from ${P.snipS} seconds of noise`}
      lede="A phone hears a few seconds of a song in a noisy room and names it almost instantly."
      flow="So how does it do that? It turns the sound into a spectrogram, which shows how loud each frequency is at each moment, and keeps only the loudest peaks. Pairs of peaks become fingerprints. A few will match other songs, or other moments, by accident. But the right song’s matches all point to the same moment in the song, and that’s what gives it away."
      steps={steps} step={step} setStep={setStep} scene={scene} sceneRef={sceneRef} free
      hint={narrow ? 'drag to scrub' : 'drag across the sound to scrub it'} readouts={readouts} outcome={outcome}
      where="The same fingerprints check that an advert really aired, find duplicate uploads among billions of videos and spot songs inside soundtracks; the same spectrogram starts the pipelines that name birds from their song." />
  );
}

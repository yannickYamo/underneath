import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { Act, P, type ParamDef, type Readout, type Step, type Outcome } from '../ui/Act';
import { Matrix } from '../ui/Matrix';
import { Choice, Param } from '../ui/Param';
import { Box, Dot, Label, Plane, Wire } from '../iso/iso';
import { proj, toWorld, type P3 } from '../iso/space';
import { smooth } from '../lib/curve';
import { useFrame, useOnScreen } from '../lib/anim';
import { fmt } from '../lib/num';
import { Net, Trainer, contour, directions, evaluate, grad, lambdaMax, objective, preset, sliceRow, type Pt } from './learn/net';
import { momentumRate, pass, weightNorm2 } from './learn/pass';
import { PassFigure } from './learn/PassFigure';
import { halftonePaths } from './learn/field';
import { useBox, useNarrow } from './track/view';
import '../styles/learn.css';

const T = String.raw;
const SZ = 2.0, SIZE = 6, G = 17;              // sheet height, sheet size, landscape grid
const L2 = 0.001, L2MAX = 0.05;                // weight decay to start with, and the most the reader can set
const ETA0 = -2, ETA1 = 1.5;                   // the step-size slider, in log10
const POWER = 30;                              // rounds of power iteration for the largest curvature
const RANGE = 0.3;                             // the slice spans ±RANGE along each direction: the valley round the ball
const UNITS = [0, 4, 16];                      // the hidden-unit counts the reader can choose
const SHOWN = 4;                               // rows of the weight matrix drawn when there are more units
const toLocal = (x: number, y: number): [number, number] => [(x + 1) * (SIZE / 2), (1 - y) * (SIZE / 2)];
type Preset = 'blobs' | 'ring' | 'spiral';
type Land = { z: Float64Array; base: Float64Array; d1: Float64Array; d2: Float64Array; gram: [number, number, number] };

const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

export default function Learn() {
  const reduce = useReducedMotion();
  const sceneRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const seen = useOnScreen(sceneRef);
  const box = useBox(sceneRef);
  const narrow = useNarrow();
  const [, force] = useReducer((x: number) => x + 1, 0);
  const [step, setStepRaw] = useState(0);
  const [kind, setKind] = useState<0 | 1>(1);
  const [pre, setPre] = useState<Preset>('ring');
  const [etaLog, setEtaLog] = useState(0.3), [beta, setBeta] = useState(0.5);
  const R = useRef({
    pts: preset('ring') as Pt[], net: Net.init(4), tr: null as Trainer | null, training: true, diverged: false,
    bend: 0, bendTo: 0, frame: 0, ver: 0, model: 0, anchor: null as Float64Array | null, born: 1e9,
    trail: [] as Float64Array[],
    land: null as Land | null, landDirty: true, landAt: -1e9,
    job: null as null | { land: Land; scratch: Net; row: number },
    l2: L2, since: 0, lab: 0,
  });
  const S = R.current;
  if (!S.tr) S.tr = new Trainer(S.net);
  const eta = 10 ** etaLog;
  const l2 = S.l2;
  const opts = () => ({ eta, beta, batch: 0, l2: S.l2 });

  const reinit = (H: number) => { S.net = Net.init(H); S.tr = new Trainer(S.net); S.diverged = false; S.anchor = null; S.trail = []; S.model++; S.ver++; S.landDirty = true; };
  /** Up to n steps, stopping early once the frame's budget (ms) is spent. */
  function burst(n: number, budget = Infinity, o = opts()) {
    const t0 = performance.now();
    for (let i = 0; i < n; i++) {
      if (i > 0 && performance.now() - t0 > budget) break;
      const L = S.tr!.step(S.pts, o);
      if (!Number.isFinite(L) || L > 25 || !S.net.p.every(Number.isFinite)) { S.diverged = true; S.training = false; break; }
    }
    S.ver++;
  }
  const train = () => { if (S.diverged) return; S.since = S.tr!.steps; if (reduce) { burst(1500); S.training = false; } else S.training = true; };
  // the weights where training settles: curvature, and so the safe step, is measured there
  const settle = () => {
    if (S.diverged) reinit(S.net.H);
    burst(4000, 80, { ...opts(), eta: 1, beta: 0.5 });
    S.anchor = S.net.p.slice(); S.tr = new Trainer(S.net); S.trail = []; S.model++; S.landDirty = true;
  };
  const restore = () => { if (!S.anchor) return; S.net.p.set(S.anchor); S.tr = new Trainer(S.net); S.diverged = false; S.trail = []; S.ver++; S.landDirty = true; train(); };

  const setStep = (i: number) => {
    setStepRaw(i);
    if (i === 1) { reinit(S.net.H); train(); }                // roll from fresh weights, so the descent shows
    if (i === 2) { settle(); train(); }
    S.bendTo = 0; if (reduce) S.bend = 0;
    if (i === 3 && !S.training && evaluate(S.net, S.pts).acc < 1) train();
    if (i !== 1 && i !== 2) train();
    force();
  };
  const setH = (H: number) => { reinit(H); if (step === 2) settle(); train(); force(); };
  const setPreset = (p: Preset) => { setPre(p); S.pts = preset(p); S.born = 1e9; reinit(S.net.H); if (step === 2) settle(); train(); force(); };
  const setEta = (v: number) => {
    setEtaLog(v);
    // back under the bound after a blow-up: return to where it settled and carry on
    if (S.diverged && Number.isFinite(bound) && 10 ** v < bound) restore(); else if (!S.diverged) train();
  };
  const setBetaV = (v: number) => {
    setBeta(v);
    if (S.diverged && Number.isFinite(lam) && eta < (2 * (1 + v)) / lam) restore(); else if (!S.diverged) train();
  };
  // weight decay reshapes the loss itself: a new landscape, a new lowest point, and training carries on towards it
  const setL2 = (v: number) => {
    S.l2 = v; S.job = null; S.landDirty = true; S.ver++;
    if (S.diverged) reinit(S.net.H);
    if (step === 2) settle();
    train(); force();
  };

  // ---- the landscape: a fixed slice through the weights, one row per frame; the ball moves across it ----
  const startSlice = () => {
    const [d1, d2] = directions(S.net, 17), g11 = dot(d1, d1), g12 = dot(d1, d2), g22 = dot(d2, d2);
    S.job = { land: { z: new Float64Array(G * G), base: S.net.p.slice(), d1, d2, gram: [g11, g12, g22] }, scratch: new Net(S.net.H, S.net.p.slice()), row: 0 };
    S.landDirty = false; S.landAt = S.frame;
  };
  const sliceStep = (rows: number) => {
    const J = S.job!;
    for (let r = 0; r < rows && J.row < G; r++, J.row++) sliceRow(J.land.base, J.scratch, S.pts, S.l2, J.land.d1, J.land.d2, G, J.row, J.land.z, RANGE);
    if (J.row >= G) { S.land = J.land; S.job = null; force(); }
  };
  useEffect(() => { if (reduce && seen && S.landDirty) { startSlice(); sliceStep(G); } });

  useFrame((dt) => {
    // a fresh slice when the ball nears its edge or the data change
    const far = S.land && S.net.p.length === S.land.base.length && (() => { const [a, b] = coords(S.net.p, S.land!); return Math.max(Math.abs(a), Math.abs(b)) > 0.7; })();
    if (!S.job && (S.landDirty || (S.training && (far || S.frame - S.landAt > 240)))) startSlice();
    if (S.job) sliceStep(2);
    if (S.training) {
      burst(step === 2 ? 1 : step === 1 ? 4 : 25, 6);
      if (S.frame % 2 === 0) { S.trail.push(S.net.p.slice()); if (S.trail.length > 70) S.trail.shift(); }
      const e = evaluate(S.net, S.pts);
      // on the safe-step question it keeps stepping, so moving η always shows its effect
      if (step !== 2 && (S.tr!.steps - S.since > 9000 || (e.acc === 1 && e.loss < 0.06))) S.training = false;
    }
    S.bend += (S.bendTo - S.bend) * (1 - Math.exp(-3.2 * dt));
    if (Math.abs(S.bendTo - S.bend) < 0.002) S.bend = S.bendTo;
    S.frame++;
    if (S.bend !== S.bendTo || S.frame % 2 === 0 || !S.training) force();
  }, seen && (S.training || S.bend !== S.bendTo || S.landDirty || !!S.job));

  // ---- the answer on the sheet ----
  const ready = useRef(false);
  if (seen) ready.current = true;
  const isReady = ready.current;
  const N = narrow ? 19 : 23;
  const tick = S.training ? Math.floor(S.frame / 4) : S.ver;
  const field = useMemo(() => {
    if (!isReady) return null;
    const grid = (n: number) => { const P = new Float64Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) P[j * n + i] = S.net.predict((i / (n - 1)) * 2 - 1, 1 - (j / (n - 1)) * 2); return P; };
    // coarse dots for the answer, a finer grid for the seam so it stays smooth
    return { dots: halftonePaths(grid(N), N, SIZE), line: S.tr!.steps > 0 || S.anchor ? contour(grid(41), 41, SIZE) : '' };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, S.ver, N, isReady]);

  // ---- curvature: λ_max of the Hessian by power iteration, at the settled weights ----
  const lamKey = S.model;
  const lam = useMemo(() => (S.anchor ? lambdaMax(new Net(S.net.H, S.anchor.slice()), S.pts, l2, POWER) : NaN),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lamKey, l2]);
  const bound = Number.isFinite(lam) && lam > 0 ? (2 * (1 + beta)) / lam : NaN;

  // ---- layout: the sheet floats behind, the landscape sits in front; fitted to the box ----
  const TS = 5.6;
  const sx = 0, sy = 0, tx = narrow ? 3.6 : 7.4, ty = narrow ? 6.9 : 2.2;
  const vb = useMemo(() => {
    const ps: P3[] = [];
    for (const [x, y] of [[sx, sy], [sx + SIZE, sy], [sx, sy + SIZE], [sx + SIZE, sy + SIZE]]) ps.push([x, y, SZ + 0.5], [x, y, 0]);
    for (const [x, y] of [[tx, ty], [tx + TS, ty], [tx, ty + TS], [tx + TS, ty + TS]]) ps.push([x, y, -0.25], [x, y, 2.1]);
    const q = ps.map((p) => proj(...p)), xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), w = x1 - x0, h = y1 - y0;
    return { x: x0 - w * 0.03, y: y0 - h * 0.05, w: w * 1.06, h: h * (narrow ? 1.2 : 1.14) };
  }, [tx, ty, narrow]);
  const ppu = box.w && box.h ? Math.min(box.w / vb.w, box.h / vb.h) : 1;
  const px = (n: number) => n / ppu;
  const fs = px(narrow ? 11 : 12);

  // the landscape: height runs from the slice's lowest loss to its highest (capped 2.5 above), so its shape always shows
  const land = S.land;
  const zs = land?.z ?? new Float64Array(G * G).fill(1);
  const lo = Math.min(...zs), hi = Math.min(Math.max(...zs), lo + 2.5), span = Math.max(hi - lo, 1e-6);
  const zOf = (L: number) => 0.06 + 1.9 * Math.min(1, Math.max(0, (L - lo) / span));
  const gx = (a: number) => tx + ((a + 1) / 2) * TS, gy = (b: number) => ty + ((b + 1) / 2) * TS;
  const mesh = useMemo(() => {
    const st = TS / (G - 1), at = (i: number, j: number): P3 => [tx + i * st, ty + j * st, zOf(zs[j * G + i])];
    const cells: { k: number; pts: string; tone: number }[] = [];
    for (let j = 0; j < G - 1; j++) for (let i = 0; i < G - 1; i++) {
      const c = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
      const sxl = (c[1][2] + c[2][2] - c[0][2] - c[3][2]) / (2 * st), syl = (c[3][2] + c[2][2] - c[0][2] - c[1][2]) / (2 * st);
      // light from the back left: slopes facing it are paler
      const tone = Math.max(0, Math.min(1, 0.5 + 0.45 * (sxl * 0.5 + syl * 0.8) / Math.hypot(sxl, syl, 1)));
      cells.push({ k: i + j, pts: c.map((p) => proj(...p).map((v) => v.toFixed(3)).join(',')).join(' '), tone });
    }
    cells.sort((a, b) => a.k - b.k);
    const front: string[] = [], right: string[] = [];
    for (let i = 0; i < G; i++) front.push(proj(...at(i, G - 1)).map((v) => v.toFixed(3)).join(','));
    for (let j = 0; j < G; j++) right.push(proj(...at(G - 1, j)).map((v) => v.toFixed(3)).join(','));
    const b = (x: number, y: number) => proj(x, y, 0).map((v) => v.toFixed(3)).join(',');
    return {
      cells,
      front: `${b(tx, ty + TS)} ${front.join(' ')} ${b(tx + TS, ty + TS)}`,
      right: `${b(tx + TS, ty)} ${right.join(' ')} ${b(tx + TS, ty + TS)}`,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [land, tx, ty, lo, span]);

  /** Where weights p sit on the slice: least squares on its two directions. */
  function coords(p: Float64Array, L: Land): [number, number] {
    const r = new Float64Array(p.length); for (let i = 0; i < p.length; i++) r[i] = p[i] - L.base[i];
    const u = dot(r, L.d1), v = dot(r, L.d2), [a, b, c] = L.gram, det = a * c - b * b || 1;
    return [(c * u - b * v) / det / RANGE, (a * v - b * u) / det / RANGE];
  }
  const surf = (a: number, b: number) => {
    const fi = Math.max(0, Math.min(G - 1.001, ((a + 1) / 2) * (G - 1))), fj = Math.max(0, Math.min(G - 1.001, ((b + 1) / 2) * (G - 1)));
    const i = Math.floor(fi), j = Math.floor(fj), u = fi - i, v = fj - j, Z = zs;
    return zOf((1 - u) * (1 - v) * Z[j * G + i] + u * (1 - v) * Z[j * G + i + 1] + (1 - u) * v * Z[(j + 1) * G + i] + u * v * Z[(j + 1) * G + i + 1]);
  };
  const onLand = land && land.base.length === S.net.p.length;
  const path: P3[] = onLand ? [...S.trail, S.net.p].map((p) => { const [a, b] = coords(p, land!); const A = Math.max(-1, Math.min(1, a)), B = Math.max(-1, Math.min(1, b)); return [gx(A), gy(B), surf(A, B) + 0.04] as P3; }) : [];
  const ball = path.length ? path[path.length - 1] : null;

  // ---- pins on the sheet (carried through the hidden layer while bent) ----
  const bendOn = S.bend > 0.01 && S.net.H > 0;
  const ab = (() => {
    const H = S.net.H; if (!H) return [0, 0];
    const w2 = S.net.p.subarray(3 * H, 4 * H), idx = [...Array(H).keys()].sort((a, b) => Math.abs(w2[b]) - Math.abs(w2[a]));
    return [idx[0], idx[1] ?? idx[0]];
  })();
  const placed = (x: number, y: number): [number, number] => {
    if (!bendOn) return [x, y];
    S.net.predict(x, y);
    const hx = S.net.hid[ab[0]] * 0.95, hy = S.net.hid[ab[1]] * 0.95;
    return [x + (hx - x) * S.bend, y + (hy - y) * S.bend];
  };
  const lastPin = S.pts.length - 1;
  const pins = S.pts.map((q, i) => { const [x, y] = placed(q.x, q.y), [a, b] = toLocal(x, y); return { a, b, c: q.c, i }; }).sort((u, v) => u.a + u.b - (v.a + v.b));
  const bentGrid = bendOn ? (() => {
    let d = '';
    for (let k = -6; k <= 6; k++) for (const dir of [0, 1]) for (let s = 0; s <= 40; s++) {
      const u = -1 + (2 * s) / 40, [x, y] = placed(dir ? u : k / 6, dir ? k / 6 : u), [a, b] = toLocal(x, y);
      d += `${s ? 'L' : 'M'}${a.toFixed(3)} ${b.toFixed(3)}`;
    }
    return d;
  })() : '';

  const e = evaluate(S.net, S.pts);
  const Lnow = S.pts.length ? objective(S.net, S.pts, l2) : NaN;

  const onPointerDown = (ev: React.PointerEvent<SVGSVGElement>) => {
    const [wx, wy] = toWorld(svgRef.current!, ev.clientX, ev.clientY, SZ);
    const x = (wx - sx) / (SIZE / 2) - 1, y = 1 - (wy - sy) / (SIZE / 2);
    if (Math.abs(x) > 1.02 || Math.abs(y) > 1.02 || bendOn) return;
    S.born = S.pts.length; S.pts = [...S.pts, { x, y, c: kind }]; S.ver++; S.landDirty = true;
    if (step === 2) { S.anchor = S.net.p.slice(); S.model++; }
    train(); force();
  };

  const over = Number.isFinite(bound) && eta >= bound;
  // the loss tag sits beside the ball on whichever side is clearest of the trail (it keeps its side until crowded)
  const lossTag = (() => {
    if (!ball || step < 1 || !Number.isFinite(Lnow)) return null;
    const text = `L ${Lnow.toFixed(3)}`, hw = text.length * 0.3 * fs + px(3), hh = fs * 0.6 + px(2);
    const [bx, by] = proj(ball[0], ball[1], ball[2] + 0.1), q = path.map((p) => proj(...p));
    const cands: [number, number][] = [[0, -px(17)], [px(14) + hw, -px(3)], [-px(14) - hw, -px(3)], [px(10) + hw, -px(17)], [-px(10) - hw, -px(17)], [0, -px(34)]];
    const clear = ([ox, oy]: [number, number]) => {
      const cx = bx + ox, cy = by + oy; let m = Infinity;
      for (let i = 0; i + 1 < q.length; i++) for (let k = 0; k < 4; k++) {
        const x = q[i][0] + ((q[i + 1][0] - q[i][0]) * k) / 4, y = q[i][1] + ((q[i + 1][1] - q[i][1]) * k) / 4;
        m = Math.min(m, Math.hypot(Math.max(0, Math.abs(x - cx) - hw), Math.max(0, Math.abs(y - cy) - hh)));
      }
      return m;
    };
    const c = cands.map(clear), need = px(5);
    if (c[S.lab] < need) { let best = c.findIndex((v) => v >= px(9)); if (best < 0) best = c.indexOf(Math.max(...c)); S.lab = best; }
    else if (S.lab !== 0 && c[0] >= px(12)) S.lab = 0;
    return { x: bx + cands[S.lab][0], y: by + cands[S.lab][1], text };
  })();
  const scene = (
    <>
      <svg ref={svgRef} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} preserveAspectRatio="xMidYMid meet" role="img" onPointerDown={onPointerDown} style={{ cursor: bendOn ? 'default' : 'crosshair' }}
        aria-label="Behind, a floating sheet: the network's answer as a halftone with the examples as pins. In front, a slice of the loss landscape with a ball for the network now and its path. Tap the sheet to plant an example.">
        {/* the sheet's shadow, and the dashed drops from its near corners */}
        <Plane x={sx} y={sy} z={0}><rect x={0.2} y={0.2} width={SIZE - 0.4} height={SIZE - 0.4} style={{ fill: 'var(--ink-900)', opacity: 0.05 }} /></Plane>
        {[[sx, sy + SIZE], [sx + SIZE, sy + SIZE], [sx + SIZE, sy]].map(([x, y]) => <Wire key={`${x},${y}`} pts={[[x, y, 0], [x, y, SZ - 0.1]]} dashed opacity={0.55} width={1} />)}
        <Box x={sx} y={sy} z={SZ - 0.1} w={SIZE} d={SIZE} h={0.1} tone="paper" />
        <Plane x={sx} y={sy} z={SZ}>
          {!bendOn && field && <>
            <path d={field.dots.solid} style={{ fill: 'var(--graphite-500)', opacity: 0.4 }} />
            <path d={field.dots.ring} style={{ fill: 'none', stroke: 'var(--graphite-500)', strokeOpacity: 0.45, strokeWidth: field.dots.stroke * 0.7 }} />
          </>}
          {!bendOn && field?.line && <path className="learn-seam" d={field.line} style={{ fill: 'none', stroke: 'var(--accent)', strokeWidth: 2.2, vectorEffect: 'non-scaling-stroke', strokeLinecap: 'round' }} />}
          {bendOn && <path d={bentGrid} style={{ fill: 'none', stroke: 'var(--graphite-500)', strokeOpacity: 0.4, strokeWidth: 0.8, vectorEffect: 'non-scaling-stroke' }} />}
        </Plane>
        {pins.map((p) => {
          const z = SZ + 0.3 * S.bend, base = proj(sx + p.a, sy + p.b, SZ), top = proj(sx + p.a, sy + p.b, z + 0.28), r = px(narrow ? 3.2 : 3.8);
          return (
            <g key={p.i} className={p.i >= S.born ? 'learn-pin new' : 'learn-pin'}>
              <line x1={base[0]} y1={base[1]} x2={top[0]} y2={top[1]} style={{ stroke: 'var(--graphite-600)', strokeWidth: 1, vectorEffect: 'non-scaling-stroke' }} />
              <circle cx={top[0]} cy={top[1]} r={r} style={p.c ? { fill: 'var(--bone-50)', stroke: 'var(--ink-900)', strokeWidth: 1.5, vectorEffect: 'non-scaling-stroke' } : { fill: 'var(--graphite-800)' }} />
              {step === 1 && p.i === lastPin && <circle className="learn-mark" cx={top[0]} cy={top[1]} r={r + px(4)} />}
            </g>
          );
        })}

        {/* the landscape: a hairline mesh on a thin plinth */}
        <Box x={tx} y={ty} z={-0.25} w={TS} d={TS} h={0.25} tone="plinth" />
        <polygon points={mesh.right} style={{ fill: 'var(--slab-right)', stroke: 'var(--slab-edge)', strokeWidth: 0.85, vectorEffect: 'non-scaling-stroke' }} />
        {mesh.cells.map((c, i) => <polygon key={i} points={c.pts} style={{ fill: `color-mix(in srgb, var(--bone-50) ${Math.round(40 + 60 * c.tone)}%, var(--concrete-200))`, stroke: 'var(--graphite-500)', strokeOpacity: 0.42, strokeWidth: 0.6, vectorEffect: 'non-scaling-stroke' }} />)}
        <polygon points={mesh.front} style={{ fill: 'var(--slab-left)', stroke: 'var(--slab-edge)', strokeWidth: 0.85, vectorEffect: 'non-scaling-stroke' }} />
        {path.length > 1 && (() => { const d = smooth(path.map((p) => proj(...p))); return <>
          <path d={d} style={{ fill: 'none', stroke: 'var(--surface)', strokeWidth: 5, strokeOpacity: 0.8, vectorEffect: 'non-scaling-stroke', strokeLinejoin: 'round', strokeLinecap: 'round' }} />
          <path d={d} style={{ fill: 'none', stroke: 'var(--accent)', strokeWidth: 2.2, vectorEffect: 'non-scaling-stroke', strokeLinejoin: 'round', strokeLinecap: 'round' }} />
        </>; })()}
        {ball && <>
          <Wire pts={[[ball[0], ball[1], 0], ball]} dashed tone="accent" width={1} opacity={0.6} />
          <Dot at={[ball[0], ball[1], ball[2] + 0.1]} r={px(6)} tone="accent" />
          {lossTag && <text x={lossTag.x} y={lossTag.y} textAnchor="middle" dominantBaseline="middle" style={{ font: `${fs}px var(--font-mono)`, fill: 'var(--accent-text)', paintOrder: 'stroke', stroke: 'var(--scene-bg)', strokeWidth: px(3), strokeLinejoin: 'round' }}>{lossTag.text}</text>}
        </>}

        <Label at={[sx, sy, SZ]} size={fs} dy={-px(14)} align="middle">{bendOn ? `hidden units ${ab[0] + 1} and ${ab[1] + 1}` : 'the network’s answer'}</Label>
        {!narrow && <Label at={[tx + TS, ty + TS, -0.25]} size={fs} dy={px(14)} align="middle">loss L, on a slice through the weights</Label>}
      </svg>
      {S.diverged && <span className="learn-flag mono">diverged: the loss blew up</span>}
    </>
  );

  const etaParam = <Param label="step size η" value={etaLog} min={ETA0} max={ETA1} step={0.01} onChange={setEta} format={(v) => Number.isFinite(bound) ? `${fmt(10 ** v, 2)} · ${Math.round((100 * 10 ** v) / bound)}% of safe step` : fmt(10 ** v, 2)} />;
  const markPct = Number.isFinite(bound) ? (Math.log10(bound) - ETA0) / (ETA1 - ETA0) : NaN;
  const etaPct = (etaLog - ETA0) / (ETA1 - ETA0);
  const boundStrip = Number.isFinite(markPct) && (
    <div className={`learn-bound${over ? ' over' : ''}`} aria-hidden>
      <div className="lb-track">
        <i className="lb-over" style={{ left: `${Math.min(100, Math.max(0, markPct * 100))}%` }} />
        {markPct <= 1 && <i className="lb-mark" style={{ left: `${Math.max(0, markPct * 100)}%` }} />}
        <i className="lb-eta" style={{ left: `${etaPct * 100}%` }} />
      </div>
      <div className="lb-legend"><span>settles</span><span>{markPct > 1 ? `largest safe step ${fmt(bound, 1)}, off the scale` : 'overshoots'}</span></div>
    </div>
  );

  const N0 = S.pts.length, f = (x: number, d = 3) => fmt(x, d);
  /* ---- the numbers the derivations name: one pin through the network, the loss in its two parts ---- */
  const H = S.net.H, nTheta = S.net.p.length;
  const ex = S.pts[lastPin], q = ex ? pass(S.net, ex.x, ex.y, ex.c) : null;
  const wn = weightNorm2(S.net), acc = N0 ? Math.round(100 * e.acc) : 0;
  const gN = useMemo(() => { if (step !== 1 || !N0) return NaN; const g = new Float64Array(nTheta); grad(S.net, S.pts, l2, g); return Math.sqrt(dot(g, g)); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [step, S.ver, l2, N0, nTheta]);
  const kU = ab[0], w2k = H ? S.net.p[3 * H + kU] : 0;
  const rate = Number.isFinite(lam) ? momentumRate(eta, beta, lam) : NaN;
  // the pulse: forward for 0.6 s, a breath, back for 0.6 s, while steps are being taken
  const beat = S.frame % 96;
  const phase = step === 1 && S.training && !reduce ? (beat < 36 ? beat / 36 : beat < 44 ? 0.999 : beat < 80 ? 1 + (beat - 44) / 36 : null) : null;

  // the further derivations: hidden-unit symmetries, the prior weight decay stands for, the score's steepness bound, regions, speed
  let symN = 2 ** H; for (let k = 2; k <= H; k++) symN *= k;
  const symE = Math.floor(Math.log10(symN)), symT = symN < 1e6 ? symN.toLocaleString('en') : `${f(symN / 10 ** symE, 2)}\\cdot10^{${symE}}`;
  const lipX = H ? Array.from({ length: H }, (_, k) => Math.abs(S.net.p[3 * H + k]) * Math.hypot(S.net.p[2 * k], S.net.p[2 * k + 1])).reduce((s, x) => s + x, 0) : Math.hypot(S.net.p[0], S.net.p[1]);
  const regions = 1 + H + (H * (H - 1)) / 2;
  const perDigit = Number.isFinite(rate) && rate > 0 && rate < 1 ? Math.log(10) / -Math.log(rate) : NaN;

  const pl: ParamDef ={ label: 'weight decay, α', value: l2, min: 0, max: L2MAX, step: 0.001, set: setL2 };
  const pe: ParamDef = { label: 'step size η', value: etaLog, min: ETA0, max: ETA1, step: 0.01, set: setEta };
  const pb: ParamDef = { label: 'momentum β', value: beta, min: 0, max: 0.95, step: 0.05, set: setBetaV };
  const ph: ParamDef = { label: 'hidden units', value: H, values: UNITS, set: setH };
  const Pl = P('l2', f(l2)), Pe = P('eta', f(eta, 2)), Pb = P('beta', f(beta, 2)), Ph = P('H', H);

  // the weights as a matrix: one row per hidden unit (the four the output weighs most, when there are sixteen)
  const shown = H ? [...Array(H).keys()].sort((a, b) => Math.abs(S.net.p[3 * H + b]) - Math.abs(S.net.p[3 * H + a])).slice(0, SHOWN).sort((a, b) => a - b) : [];
  const bent = S.bendTo > 0.5 && H > 0;
  const weights = H
    ? <Matrix rows={shown.map((k) => [S.net.p[2 * k], S.net.p[2 * k + 1], S.net.p[2 * H + k], S.net.p[3 * H + k]])} cols={['x₁', 'x₂', 'b₁', 'w₂']} heads={shown.map((k) => `h${String(k + 1).replace(/\d/g, (d) => '₀₁₂₃₄₅₆₇₈₉'[+d])}`)}
        hot={bent ? (i) => shown[i] === ab[0] || shown[i] === ab[1] : undefined}
        caption={H > SHOWN ? `the ${SHOWN} units the output weighs most, of ${H}` : 'one row per unit: its fold line, and its weight in the output'} />
    : <Matrix rows={[[S.net.p[0], S.net.p[1], S.net.p[2]]]} cols={['x₁', 'x₂', 'b']} heads={['f']} caption="the whole network: one straight line, w·x + b = 0" />;

  const steps: Step[] = [
    { title: 'Plant the examples',
      body: <><p>Each pin is an example of one of two kinds, solid or ring. The cobalt seam, the <b>decision boundary</b>, is where the network cannot decide. The <b>loss</b> L scores how wrong it is.</p><p className="step-where">Here x<sub>i</sub> is an example, y<sub>i</sub> its kind, p<sub>θ</sub> the probability the weights θ give the true kind, N the number of examples, W the weights and α the weight decay.</p></>,
      sym: T`\begin{aligned}&L=-\tfrac1N{\textstyle\sum_i}\log p_\theta(y_i\,|\,x_i)\\&\quad\ +\tfrac{\alpha}{2}\|W\|^2\end{aligned}`,
      live: T`N=${N0},\ \ \alpha=${Pl},\ \ L=${Number.isFinite(Lnow) ? f(Lnow) : '-'}`,
      params: { l2: pl },
      controls: <>
        <Choice label="pattern" value={pre} onChange={setPreset} options={[{ v: 'blobs', t: 'Two piles' }, { v: 'ring', t: 'A ring' }, { v: 'spiral', t: 'Two spirals' }]} />
        <Choice label="plant" value={kind} onChange={(v) => setKind(v)} options={[{ v: 0, t: 'Solid' }, { v: 1, t: 'Ring' }]} />
      </>,
      deep: [
        { say: 'A pin is a point x on the sheet with a label y: 1 for a ring, 0 for a solid. The network, with all its parameters θ (weights W and offsets b), turns the point into one number f, its score. Each hidden unit takes tanh of its own weighted sum of x (a row of W₁ plus an offset in b₁), and the score is their sum weighted by w₂, plus b₂. Positive leans ring, negative leans solid.',
          tex: T`\begin{aligned}&x=(x_1,x_2),\quad y\in\{0,1\}\\&f_\theta(x)=w_2\cdot\tanh(W_1x+b_1)+b_2\end{aligned}`,
          live: q ? T`x=(${f(ex.x, 2)},\,${f(ex.y, 2)}),\ \ y=${ex.c},\ \ f=${f(q.f, 2)}` : undefined },
        { say: 'The sigmoid σ squashes any score into a number p between 0 and 1, read as the probability that the pin is a ring. A score of 0 gives one half: that is the seam.',
          tex: T`p=\sigma(f)=\frac{1}{1+e^{-f}}`,
          live: q ? T`p=\sigma(${f(q.f, 2)})=${f(q.p)}` : undefined },
        { say: 'The probability the network gives to the label that was really planted is p for a ring and 1 − p for a solid. One formula covers both, because one of the two powers is always zero.',
          tex: T`p_\theta(y\,|\,x)=p^{\,y}\,(1-p)^{1-y}`,
          live: q ? (ex.c ? T`p_\theta(y{=}1\,|\,x)=${f(q.p)}` : T`p_\theta(y{=}0\,|\,x)=1-${f(q.p)}=${f(1 - q.p)}`) : undefined },
        { say: 'If the examples are independent, the probability of getting every label right is the product over all N. This is the likelihood, and a good network makes it large.',
          tex: T`\prod_{i=1}^{N}p_\theta(y_i\,|\,x_i)\ \ \text{as large as possible}` },
        { say: 'A product of many small numbers is awkward. Its logarithm is a sum with the same best weights. A minus sign turns “make large” into “make small”, and dividing by N makes it a mean. That is the cross-entropy.',
          tex: T`\begin{aligned}&-\tfrac1N{\textstyle\sum_i}\big[\,y_i\log p_i\\&\qquad+(1-y_i)\log(1-p_i)\big]\end{aligned}`,
          live: q ? T`-\log ${f(ex.c ? q.p : 1 - q.p)}=${f(-Math.log(Math.max(1e-12, ex.c ? q.p : 1 - q.p)))},\ \ \text{mean }${f(e.loss)}` : undefined },
        { say: 'Last, a small charge α for large weights W (the offsets b go free), called weight decay. Once the kinds are split, the first term alone would push the weights up for ever; the charge gives the loss a true lowest point.',
          tex: T`L=\text{cross-entropy}+\tfrac{\alpha}{2}\,\|W\|^2`,
          live: T`${f(e.loss)}+${Pl}\cdot${f(wn, 2)}/2=${Number.isFinite(Lnow) ? f(Lnow) : '-'}` },
        { say: 'Weight decay has a reading of its own. Add up the N examples’ losses instead of averaging: the charge becomes (Nα/2)‖W‖², the minus log of a Gaussian prior on each weight with standard deviation 1/√(Nα). Minimising L is then maximum a posteriori (MAP) estimation: the likeliest weights, given the examples and a belief that weights are small.',
          tex: T`N\!L=-{\textstyle\sum_i}\log p_\theta(y_i\,|\,x_i)+\tfrac{N\alpha}{2}\|W\|^2,\qquad W_j\sim\mathcal N\!\big(0,\tfrac{1}{N\alpha}\big)`,
          live: l2 > 0 && N0 ? T`\tfrac{1}{\sqrt{N\alpha}}=\tfrac{1}{\sqrt{${N0}\cdot${Pl}}}=${f(1 / Math.sqrt(N0 * l2), 2)}` : T`\alpha=${Pl}:\ \text{no prior, every weight size allowed}` },
        { say: 'Why score with this loss and not by counting mistakes? It is an upper bound on the share of mistakes. A pin on the wrong side has p for its true kind at most one half, so it adds at least log 2; dividing by log 2 bounds the error rate. Unlike the count, the bound is smooth, so it has a gradient to follow.',
          tex: T`\frac{\#\{\text{wrong}\}}{N}\ \le\ \frac{\text{cross-entropy}}{\log 2}`,
          live: N0 ? T`${f(1 - e.acc, 3)}\ \le\ ${f(e.loss)}/${f(Math.LN2)}=${f(e.loss / Math.LN2)}` : undefined },
        { say: 'With no hidden units this is logistic regression, and the loss is convex in w and b: its Hessian is a sum of p(1 − p) x̃x̃ᵀ, positive semi-definite, where x̃ = (x₁, x₂, 1). Any local lowest point is the global one, and with α > 0 and both kinds planted the loss is strictly convex and grows without bound far out, so there is exactly one.',
          tex: T`H=0:\quad\nabla^2L=\tfrac1N{\textstyle\sum_i}p_i(1-p_i)\,\tilde x_i\tilde x_i^{\top}+\alpha\,\mathrm{diag}(1,1,0)\ \succeq 0` },
        { say: 'With hidden units it is not convex. Swap two units and nothing changes; flip the signs of a unit’s weights and its w₂ (tanh is odd) and nothing changes. So a good set of weights comes with up to 2ᴴ·H! copies that give the same network. A convex loss would make the midpoint of a set and its copy with one unit sign-flipped at least as good, but that midpoint is the unit with every weight zero, switched off.',
          tex: T`\tanh(-a)=-\tanh(a)\ \Rightarrow\ \text{up to }2^{H}\,H!\ \text{equal weight sets}`,
          live: T`H=${Ph}:\ \ 2^{${H}}\cdot${H}!=${symT}` },
      ] },
    { title: 'Roll downhill',
      body: <><p>The loss is a landscape over the weights: low means few mistakes. Each step moves the weights a little downhill (the ball shows where they sit on this slice), and <b>momentum</b> carries part of the last step forward. The trail is the path so far.</p><p className="step-where">Here θ are the parameters (weights and offsets), ∇<sub>θ</sub>L the gradient, η the step size, v the velocity and β the momentum.</p></>,
      sym: T`\begin{aligned}&v\leftarrow\beta\,v+\nabla_\theta L\\&\theta\leftarrow\theta-\eta\,v\end{aligned}`,
      figure: q ? <PassFigure q={q} x={ex.x} y={ex.y} c={ex.c} phase={phase} /> : undefined,
      live: T`\eta=${Pe},\ \ \beta=${Pb},\ \ \text{steps }${S.tr!.steps}`,
      params: { eta: pe, beta: pb },
      controls: <>
        {etaParam}
        <Param label="momentum β" value={beta} min={0} max={0.95} step={0.05} onChange={setBetaV} format={(v) => `${fmt(v, 2)} · stride ×${fmt(1 / (1 - v), 1)}`} />
      </>,
      deep: [
        { say: 'The gradient lists, for each of the n weights, how fast the loss rises when that weight alone is nudged. It points straight uphill, so a small step against it lowers the loss fastest.',
          tex: T`\nabla_\theta L=\Big(\frac{\partial L}{\partial\theta_1},\ \dots,\ \frac{\partial L}{\partial\theta_n}\Big)`,
          live: Number.isFinite(gN) ? T`n=${nTheta}\text{ weights},\ \ \|\nabla L\|=${f(gN)}` : undefined },
        { say: 'To find it, start at the output. Differentiate the sigmoid and tidy up: its slope is the output times one minus the output.',
          tex: T`\sigma'(f)=\frac{e^{-f}}{(1+e^{-f})^{2}}=\sigma\,(1-\sigma)`,
          live: q ? T`\sigma'=${f(q.p)}\,(1-${f(q.p)})=${f(q.p * (1 - q.p))}` : undefined },
        { say: 'Take one example’s loss ℓ and differentiate through p. The slope p(1 − p) cancels both denominators and only the error δ = p − y is left: what the network said minus the truth. L is the mean, so each example carries 1/N of it.',
          tex: T`\begin{aligned}&\ell=-y\log p-(1-y)\log(1-p)\\&\frac{\partial\ell}{\partial f}=\Big(\frac{1-y}{1-p}-\frac{y}{p}\Big)\,p\,(1-p)\\&\quad\ \ =p-y,\qquad\frac{\partial L}{\partial f_i}=\frac{p_i-y_i}{N}\end{aligned}`,
          live: q ? T`\delta=p-y=${f(q.p)}-${ex.c}=${f(q.d)}` : undefined },
        { say: 'The score is a weighted sum of the hidden outputs h. By the chain rule, the slope for a weight is the error δ times whatever that weight multiplied.',
          tex: T`\begin{aligned}&f=w_2\cdot h+b_2\\&\frac{\partial\ell}{\partial w_2}=\delta\,h,\qquad\frac{\partial\ell}{\partial b_2}=\delta\end{aligned}`,
          live: !q ? undefined : H ? T`\text{unit }${kU + 1}:\ \ \delta\,h=(${f(q.d)})(${f(q.h[kU])})=${f(q.d * q.h[kU])}`
            : T`\text{no hidden units: }h=x,\ \ \delta\,x_1=${f(q.d * ex.x)}` },
        { say: 'Now one layer back. The error reaches a hidden unit through its weight w₂, then through tanh, whose slope is 1 − h². The same error, passed backwards layer by layer: this is backpropagation. ⊙ multiplies unit by unit.',
          tex: T`\begin{aligned}&h=\tanh(a),\qquad a=W_1x+b_1\\&\tanh'(a)=1-h^{2}\\&\delta_h=(w_2\,\delta)\odot(1-h^{2})\end{aligned}`,
          live: !q ? undefined : H ? T`\begin{aligned}&\text{unit }${kU + 1}:\ \ w_2=${f(w2k, 2)},\ \ h=${f(q.h[kU], 2)}\\&\delta_h=(${f(w2k, 2)})(${f(q.d)})(1-${q.h[kU] < 0 ? `(${f(q.h[kU], 2)})` : f(q.h[kU], 2)}^2)=${f(q.dh[kU])}\end{aligned}`
            : T`\text{no hidden layer to pass through}` },
        { say: 'A first-layer weight multiplied an input, so its slope is the hidden error times that input. Average over all N examples, add the slope of the weight-decay term, and the gradient is complete.',
          tex: T`\begin{aligned}&\frac{\partial\ell}{\partial W_1}=\delta_h\,x^{\top},\qquad\frac{\partial\ell}{\partial b_1}=\delta_h\\&\nabla_W L=\tfrac1N{\textstyle\sum_i}\nabla_W\ell_i+\alpha W\end{aligned}` },
        { say: 'Plain gradient descent would step by −η∇L; η is also called the learning rate. Heavy-ball momentum keeps a velocity v: a share β of the old one plus the new gradient. Unrolled, v is a fading sum of past gradients. Zigzags cancel in it; a steady slope adds up to a stride of η/(1 − β).',
          tex: T`\begin{aligned}&v_{t+1}=\beta\,v_t+\nabla L(\theta_t)\\&\theta_{t+1}=\theta_t-\eta\,v_{t+1}\\&v_{t+1}={\textstyle\sum_{s\ge 0}}\,\beta^{s}\,\nabla L(\theta_{t-s})\end{aligned}`,
          live: T`\frac{\eta}{1-\beta}=\frac{${Pe}}{1-${Pb}}=${f(eta / (1 - beta), 2)}` },
        { say: 'What backpropagation buys: one forward pass and one backward pass give all n slopes, at a small constant times the cost of the forward pass alone (reverse-mode differentiation). Nudging each weight in turn, by central differences, would take 2n full passes over the examples.',
          tex: T`\text{cost}(\nabla L)\le c\cdot\text{cost}(L)\quad\text{vs}\quad 2n\cdot\text{cost}(L)`,
          live: T`n=${nTheta}:\ \ 2n=${2 * nTheta}\ \text{passes, against two}` },
        { say: 'Why a small step must go down. Assume the loss is M-smooth: its gradient changes by at most M times the distance moved, so no curvature anywhere exceeds M. Then the descent lemma bounds the loss after one plain step, and the bracket is positive exactly when η < 2/M; η = 1/M gives the largest guaranteed drop.',
          tex: T`L(\theta-\eta\nabla L)\le L(\theta)-\eta\Big(1-\frac{M\eta}{2}\Big)\|\nabla L\|^{2}` },
        { say: 'Add the drops over T steps with η = 1/M. The loss is never below 0, so the total drop is at most the starting loss, and some step must have had a small gradient. That is convergence to a flat point at rate 1/T, with no convexity assumed; for a convex loss with curvature at least μ > 0 everywhere, the gap shrinks by 1 − μ/M every step.',
          tex: T`\min_{t<T}\|\nabla L(\theta_t)\|^{2}\le\frac{2M\,\big(L(\theta_0)-\inf L\big)}{T}`,
          live: Number.isFinite(gN) ? T`T=${S.tr!.steps},\ \ \|\nabla L\|=${f(gN)}` : undefined },
        { say: 'An edge case: a hidden unit whose sum a is far from 0 sits flat on tanh, so 1 − h² is near 0 and almost no error reaches it. It saturates and stops learning (a vanishing gradient). Starting weights of moderate size keep units in the bend of tanh.',
          tex: T`|a|\gg 1\ \Rightarrow\ 1-h^{2}\approx 4e^{-2|a|}\to 0\ \Rightarrow\ \delta_h\to 0`,
          live: q && H ? T`\text{unit }${kU + 1}:\ \ a=${f(q.a[kU], 2)},\ \ 1-h^{2}=${f(1 - q.h[kU] ** 2)}` : undefined },
      ] },
    { title: 'Find the safe step',
      body: <><p>The sharpest bend of the valley sets the largest safe step. Below it, the ball settles near the lowest point. Above it, near the settled weights, the steepest direction overshoots further each step: the trail zigzags and the loss climbs.</p><p className="step-where">Here λ<sub>max</sub> is the largest eigenvalue of the <b>Hessian</b> ∇²L, the sharpest curvature, and β the momentum.</p></>,
      sym: T`\eta<\frac{2(1+\beta)}{\lambda_{\max}\!\big(\nabla^2_\theta L\big)}`,
      live: Number.isFinite(bound)
        ? T`\begin{aligned}&\lambda_{\max}=${f(lam, 2)},\ \ \beta=${Pb}\ \Rightarrow\ \eta<${f(bound, 2)}\\&\eta=${Pe}\ \Rightarrow\ \text{${over ? 'overshoots' : 'settles'}}\end{aligned}`
        : T`\eta=${Pe},\ \ \beta=${Pb}`,
      params: { eta: pe, beta: pb },
      controls: <>
        {etaParam}
        {boundStrip}
        {S.diverged && <button type="button" className="btn" onClick={restore}>Return to where it settled</button>}
      </>,
      deep: [
        { say: 'Near its lowest point, a smooth loss is close to a bowl: its second-order Taylor expansion. Measure θ from that point, where the loss is L*: the bowl is a quadratic whose shape is the matrix A of second derivatives, the Hessian, and its gradient is Aθ.',
          tex: T`L(\theta)\approx L^{*}+\tfrac12\,\theta^{\top}\!A\,\theta,\qquad\nabla L=A\,\theta` },
        { say: 'A is symmetric, so it has perpendicular eigenvectors qᵢ, each with its own eigenvalue λᵢ, the curvature along it. Split θ along them into parts cᵢ. One plain gradient-descent step multiplies each part by a fixed factor.',
          tex: T`\begin{aligned}&\theta_{t+1}=\theta_t-\eta A\theta_t=(I-\eta A)\,\theta_t\\&\theta={\textstyle\sum_i}c_i\,q_i:\qquad c_i\to(1-\eta\lambda_i)\,c_i\end{aligned}`,
          live: Number.isFinite(lam) ? T`1-\eta\lambda_{\max}=1-${f(eta, 2)}\cdot${f(lam, 2)}=${f(1 - eta * lam, 2)}` : undefined },
        { say: 'A part shrinks only if its factor lies between −1 and 1. The steepest direction fails first: its factor passes −1, so it flips sides and grows each step. That is the zigzag.',
          tex: T`|1-\eta\lambda_i|<1\ \text{for all }i\iff\eta<\frac{2}{\lambda_{\max}}`,
          live: Number.isFinite(lam) ? T`\text{without momentum: }\eta<\frac{2}{${f(lam, 2)}}=${f(2 / lam, 2)}` : undefined },
        { say: 'With momentum, follow one direction with curvature λ. The velocity is the last move divided by η; put that into the step and v drops out. What is left uses the last two positions.',
          tex: T`\begin{aligned}&c_{t+1}=c_t-\eta\,(\beta\,v_t+\lambda\,c_t)\\&v_t=(c_{t-1}-c_t)/\eta\\&c_{t+1}=(1+\beta-\eta\lambda)\,c_t-\beta\,c_{t-1}\end{aligned}` },
        { say: 'Stack the last two positions into one state. Each step multiplies it by a fixed 2 × 2 matrix, the companion matrix of the recurrence, so the motion grows or dies with that matrix’s eigenvalues. Its trace is 1 + β − ηλ and its determinant is β.',
          tex: T`\begin{pmatrix}c_{t+1}\\c_t\end{pmatrix}=\begin{pmatrix}1+\beta-\eta\lambda&-\beta\\1&0\end{pmatrix}\begin{pmatrix}c_t\\c_{t-1}\end{pmatrix}`,
          live: Number.isFinite(lam) ? T`\lambda=\lambda_{\max}:\ \ 1+${Pb}-${Pe}\cdot${f(lam, 2)}=${f(1 + beta - eta * lam, 2)},\ \ \det=${Pb}` : undefined },
        { say: 'Try c = rᵗ: r must solve a quadratic. Its two roots multiply to β, which is below 1. Both stay inside the unit circle, so the motion dies out, exactly when the middle coefficient is smaller in size than 1 + β.',
          tex: T`\begin{aligned}&r^{2}-(1+\beta-\eta\lambda)\,r+\beta=0\\&|r_1|,|r_2|<1\iff|1+\beta-\eta\lambda|<1+\beta\end{aligned}`,
          live: Number.isFinite(rate) ? T`\text{largest }|r|=${f(rate)}\ \ \text{${rate < 1 ? 'shrinks' : 'grows'}}` : undefined },
        { say: 'One side of that holds for any positive curvature. The other is the limit, and the direction of λ_max meets it first. Momentum raises the safe step by the factor 1 + β.',
          tex: T`0<\eta\lambda<2(1+\beta)\ \Rightarrow\ \eta<\frac{2(1+\beta)}{\lambda_{\max}}`,
          live: Number.isFinite(bound) ? T`\frac{2\,(1+${Pb})}{${f(lam, 2)}}=${f(bound, 2)},\qquad\eta=${Pe}` : undefined },
        { say: 'To find λ_max without ever building A, use power iteration: multiply a random vector by A again and again and it turns towards the direction of λ_max. The Hessian-vector product Av is the change in the gradient between two nearby points, so two gradients a round are enough.',
          tex: T`\begin{aligned}&Av\approx\frac{\nabla L(\theta+\epsilon v)-\nabla L(\theta-\epsilon v)}{2\epsilon}\\&v\leftarrow\frac{Av}{\|Av\|},\qquad\lambda_{\max}\approx v^{\top}\!Av\end{aligned}`,
          live: Number.isFinite(lam) ? T`\lambda_{\max}=${f(lam, 2)}\ \ \text{after }${POWER}\text{ rounds}` : undefined },
        { say: 'How good is that estimate? For a symmetric matrix the direction error shrinks by |λ₂/λ₁| a round and the eigenvalue error by its square, where λ₁, λ₂ are the two largest in size. Power iteration finds the largest in size: at a lowest point no curvature is negative, so that is λ_max. The difference quotient adds an error of order ε².',
          tex: T`|v^{\top}\!Av-\lambda_1|=O\Big(\Big|\frac{\lambda_2}{\lambda_1}\Big|^{2t}\Big)+O(\epsilon^{2})`,
          live: Number.isFinite(lam) ? T`t=${POWER}\ \text{rounds}` : undefined },
        { say: 'The safe step answers “does it settle?”. How fast is set by the condition number κ = λ_max/λ_min, assuming λ_min > 0. Plain descent at its best step shrinks the error by (κ − 1)/(κ + 1) a step; heavy-ball momentum, tuned, by (√κ − 1)/(√κ + 1), far faster when the valley is long and narrow.',
          tex: T`\begin{aligned}&\eta=\tfrac{2}{\lambda_{\max}+\lambda_{\min}}:\ \ \tfrac{\kappa-1}{\kappa+1}\\&\beta=\Big(\tfrac{\sqrt\kappa-1}{\sqrt\kappa+1}\Big)^{2},\ \eta=\tfrac{4}{(\sqrt{\lambda_{\max}}+\sqrt{\lambda_{\min}})^{2}}:\ \ \tfrac{\sqrt\kappa-1}{\sqrt\kappa+1}\end{aligned}` },
        { say: 'What the bound means for your run: it is local. One step is a smooth map of the weights and velocity; a fixed point attracts nearby starts when every eigenvalue of the map’s Jacobian is smaller than 1 in size (Ostrowski’s theorem), and those eigenvalues are the roots r above, one pair per curvature. Far from the settled weights the curvature differs, and so does the safe step.',
          tex: T`\rho\Big(\tfrac{\partial(\theta_{t+1},v_{t+1})}{\partial(\theta_t,v_t)}\Big)<1\ \Rightarrow\ \text{settles from nearby}`,
          live: Number.isFinite(perDigit) ? T`\text{along }\lambda_{\max}:\ |r|=${f(rate)},\ \ ${f(perDigit, 1)}\ \text{steps per tenfold shrink}` : Number.isFinite(rate) ? T`\text{along }\lambda_{\max}:\ |r|=${f(rate)}\ \ \text{grows}` : undefined },
      ] },
    { title: 'Let the rule bend',
      body: <><p>With no hidden units the seam is a straight line, and a ring defeats it. Each hidden unit adds one soft fold, and together they bend the seam around the examples. Two spirals need the most folds: try {UNITS[UNITS.length - 1]}.</p><p className="step-where">Here W<sub>1</sub>, b<sub>1</sub> are the hidden layer’s weights, tanh squashes each unit’s sum into a soft fold, w<sub>2</sub>, b<sub>2</sub> weigh the folds, and σ turns the result into a probability.</p></>,
      sym: T`p_\theta(x)=\sigma\big(w_2\!\cdot\tanh(W_1x+b_1)+b_2\big)`,
      figure: weights,
      live: T`H=${Ph},\ \ |\theta|=${nTheta}\text{ weights},\ \ \text{accuracy }${acc}\%`,
      params: { H: ph },
      controls: <>
        <Choice label="hidden units" value={S.net.H} onChange={setH} options={UNITS.map((v) => ({ v, t: v ? String(v) : 'None' }))} />
        <Choice label="sheet" value={S.bendTo > 0.5 ? 1 : 0} onChange={(v) => { S.bendTo = S.net.H ? v : 0; if (reduce) S.bend = S.bendTo; force(); }} options={[{ v: 0, t: 'Flat' }, { v: 1, t: 'Bent by the units' }]} />
      </>,
      deep: [
        { say: 'With no hidden units the score is a flat ramp over the sheet. The seam is where the score is 0, and for a ramp that is a straight line, however long the training.',
          tex: T`f(x)=w\cdot x+b,\quad f=0:\ \text{a line}` },
        { say: 'A hidden unit takes a ramp of its own and squashes it with tanh: close to −1 on one side of its line, +1 on the other, with a soft crease between. One unit is one fold. Row k of W₁ and entry k of b₁ place it.',
          tex: T`h_k=\tanh\big(W_{1,k}\cdot x+b_{1,k}\big)\in(-1,1)` },
        { say: 'Together the H units send each point of the sheet to a point h with H coordinates: the sheet, folded H times. “Bent by the units” draws two of those coordinates.',
          tex: T`x\in\mathbb{R}^{2}\ \longmapsto\ h(x)\in(-1,1)^{H}` },
        { say: 'The output is still one flat cut, a hyperplane, but through the folded sheet. Unfold the sheet back onto the page and the flat cut becomes a curved seam.',
          tex: T`f(x)=w_2\cdot h(x)+b_2,\qquad p=\sigma(f)` },
        { say: 'Count the weights |θ|. Each unit has two weights and an offset; the output has one weight per unit and one offset. With no hidden units there are only w and b: three.',
          tex: T`|\theta|=\underbrace{2H}_{W_1}+\underbrace{H}_{b_1}+\underbrace{H}_{w_2}+\underbrace{1}_{b_2}=4H+1`,
          live: H ? T`4\cdot${Ph}+1=${nTheta}` : T`H=${Ph}:\quad 2+1=${nTheta}` },
        { say: 'How many folds? Far from the centre every unit sits at ±1, so two folds can never close a seam round the ring. Three can, like a rounded triangle. Two spirals need a seam that winds, so many more.',
          tex: T`\text{a closed seam needs }H\ge 3`,
          live: T`H=${Ph}:\quad\text{accuracy }${acc}\%` },
        { say: 'Count the pieces. Each unit’s crease is a line on the sheet, and H lines cut the plane into at most 1 + H + H(H − 1)/2 regions. Make every unit steep and its output is ±1 on each side, so the score is constant on each region: the seam is drawn along these lines.',
          tex: T`\#\text{regions}\le 1+H+\tbinom{H}{2}`,
          live: T`H=${Ph}:\ \ ${regions}\ \text{regions at most}` },
        { say: 'Why enough units can draw any seam. Two steep units of opposite sign make a bump: about 2 between two parallel creases, 0 outside. Such strips, at many angles and offsets, add up to bumps and then to any shape, and the universal approximation theorem makes it exact in the limit: one hidden layer of tanh units, given enough units, matches any continuous score on a bounded region as closely as wanted.',
          tex: T`\begin{aligned}&\tanh(s(t-a))-\tanh(s(t-b))\xrightarrow{s\to\infty}2\cdot\mathbf 1_{a<t<b}\\&\forall\varepsilon\ \exists H,\theta:\ \sup_{x\in K}|f_\theta(x)-g(x)|<\varepsilon\end{aligned}` },
        { say: 'More folds also fit mistakes: with enough units the seam can wrap a single mislabelled pin, fitting the examples and missing the rule (overfitting). Wrapping one pin needs a steep score, and the steepness is capped by the weights: tanh has slope at most 1, and the inequality 2ab ≤ a² + b² ties the cap to ‖W‖². That is why weight decay smooths the seam.',
          tex: T`\|\nabla_x f\|\le{\textstyle\sum_k}|w_{2,k}|\,\|W_{1,k}\|\le\tfrac12\|W\|^{2}`,
          live: H ? T`${f(lipX, 2)}\ \le\ ${f(wn, 2)}/2=${f(wn / 2, 2)}` : T`H=0:\ \ \|\nabla_x f\|=\|w\|=${f(lipX, 2)}` },
      ] },
  ];

  const readouts: Readout[] = [
    { label: 'loss', value: Number.isFinite(Lnow) ? Lnow : '—', digits: 3 },
    { label: 'accuracy', value: N0 ? Math.round(100 * e.acc) : '—', suffix: '%', answer: e.acc === 1 },
    ...(Number.isFinite(bound) ? [{ label: 'largest safe step', value: bound, digits: 2, answer: !over }] : []),
  ];

  // the close: whether the network learned the reader's examples, and what decided it
  const stepsDone = S.tr?.steps ?? 0, accPct = Math.round(100 * e.acc), Hn = S.net.H;
  const blown = S.diverged || over, learned = !blown && N0 > 0 && e.acc === 1, flat = !blown && !learned && Hn === 0 && e.acc < 0.95;
  const outcome: Outcome = {
    tone: learned ? 'good' : blown ? 'bad' : 'mid',
    head: !N0 ? 'There is nothing to learn yet.' : blown ? (S.diverged ? 'The steps were too big, and training blew up.' : 'Your step is past the largest safe step, so it overshoots near the bottom.') : learned ? 'The network learned your examples.' : flat ? 'With no hidden units the seam is a straight line, and it has not split these examples.' : `The network is still learning: ${accPct}% right so far.`,
    chose: [
      { k: 'examples planted', v: `${N0}` },
      { k: 'hidden units', v: Hn ? `${Hn}` : 'none', param: ph },
      { k: 'step size η', v: fmt(eta, 2), param: { ...pe, step: 0.1 } },
      { k: 'momentum β', v: fmt(beta, 2), param: pb },
    ],
    trail: !N0 ? [] : blown ? [
      { fig: fmt(eta, 2), unit: 'your step size', say: <>It sets how far each step moves the weights.</> },
      { fig: Number.isFinite(bound) ? fmt(bound, 2) : '—', unit: 'the largest safe step', say: <>Measured where training settles. Above it, the steepest direction overshoots further each step there.</> },
    ] : learned ? [
      { fig: N0, unit: 'examples planted', say: <>They come in two kinds. That is all the network gets.</> },
      { fig: stepsDone, unit: 'steps', say: <>It starts with random weights. Each step adjusts them a little to lower the loss.</> },
      { fig: accPct, suffix: '%', unit: 'accuracy', share: accPct / 100, answer: true, say: Hn ? <>Its <b>{Hn}</b> hidden units let the seam bend around your examples.</> : <>One straight seam was enough.</> },
      ...(Number.isFinite(bound) ? [{ fig: (100 * eta) / bound, suffix: '%', unit: 'of the largest safe step', share: eta / bound, say: <>Learning is fastest somewhere below 100%, and slows again near it. Past it, the steepest direction grows instead of shrinking.</> }] : []),
    ] : flat ? [
      { fig: accPct, suffix: '%', unit: 'accuracy so far', share: accPct / 100, say: <>A straight seam has not split your <b>{N0}</b> examples. Hidden units let it bend.</> },
      { fig: 0, unit: 'hidden units', say: <>With none, the network can only draw a straight line.</> },
    ] : [
      { fig: stepsDone, unit: 'steps so far', say: <>Each one adjusts the weights a little to lower the loss.</> },
      { fig: accPct, suffix: '%', unit: 'accuracy', share: accPct / 100, say: <>That is over your {N0} examples. {S.training ? 'It is still improving.' : 'Training is paused.'}</> },
    ],
    why: !N0 ? <>The network learns from examples. There are none yet.</>
      : blown ? (S.diverged ? <>Past the safe step the steepest direction grew each step, and here the loss blew up, so training stopped.</> : <>Past the safe step, near the bottom, each step overshoots and the trail zigzags.</>)
      : learned ? <>No one wrote a rule. The network found it from the examples, one small step at a time.</>
      : flat ? <>Hidden units let the line bend.</>
      : <>It needs more steps{Hn ? ', or more hidden units' : ', and a line that can bend'}.</>,
    next: !N0 ? 'Tap the sheet to plant an example.' : blown ? 'Lower the step size below the largest safe step.' : learned ? 'Plant an example on the wrong side and watch it relearn.' : flat ? 'Add hidden units.' : undefined,
  };

  return (
    <Act id="learn" n={5} title="Teach a computer to tell things apart"
      lede="Your inbox sorts spam from real mail, and nobody ever wrote the rule."
      flow="Instead, a small neural network draws a boundary between two kinds of points. One number, the loss, tells it how wrong that boundary is, and the slope of the loss tells you which way to nudge each weight. So you nudge, a little at a time, over and over. Keep the steps small, give it hidden units, and the boundary bends until the two kinds are split apart."
      steps={steps} step={step} setStep={setStep} scene={scene} sceneRef={sceneRef} free readouts={readouts} outcome={outcome}
      hint={bendOn ? 'the sheet, bent by the hidden units' : 'tap the sheet to plant an example'}
      where="Image classifiers, many spam filters and language models run this loop: predict, score, step downhill, with billions of weights instead of a few dozen, and a step size the curvature limits." />
  );
}

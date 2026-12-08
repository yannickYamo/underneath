import { useMemo, useReducer, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { Act, P, type ParamDef, type Readout, type Step, type Outcome } from '../ui/Act';
import { Matrix } from '../ui/Matrix';
import { Choice, Param } from '../ui/Param';
import { Box, Cyl, IsoScene, Label, Plane, Wire } from '../iso/iso';
import { proj, toWorld, type P3 } from '../iso/space';
import { useFrame, useOnScreen } from '../lib/anim';
import { fmt } from '../lib/num';
import { useSvgScale } from './rank/useSvgScale';
import { AZ, AZC, BUDGET, BUS, CONF, C_LIGHT, DEG, DROP, D_MAX, GUESSES, REACQ, EL_BOT, EL_TOP, K95, LidarTrack, MIN_ROWS, RANGE, ROAD, RR, WALKER_H, WALKER_R, ell, matchedRows, pointsPerSecond, shotsFor, uniformRes, type Roi } from './track/lidar';

const T = String.raw;
const deg = (r: number, d = 2) => fmt(r / DEG, d);
const tx = (x: number) => Math.round(x).toLocaleString('en-US').replace(/,/g, '{,}'); // a whole number for TeX
const PHI = fmt((2 * AZ) / DEG, 0), THETA = fmt((EL_BOT - EL_TOP) / DEG, 0); // the field of view, degrees across and deep
const PCT = Math.round(CONF * 100), RRD = fmt(RR / DEG, 1);

/** Ground points of the arc where a row at depression el meets the road, across azimuths a0..a1. */
function arc(el: number, h: number, a0 = AZC - AZ, a1 = AZC + AZ, n = 28): P3[] | null {
  const r = h / Math.tan(el);
  if (r < 4 || r > RANGE) return null;
  const out: P3[] = [];
  for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; out.push([r * Math.cos(a), r * Math.sin(a), 0]); }
  return out;
}
/** The rows of a lattice of step res, from the top of the field down. */
const lattice = (res: number, lo = EL_TOP, hi = EL_BOT) => { const out: number[] = []; for (let e = EL_TOP + Math.ceil((lo - EL_TOP) / res) * res; e <= hi; e += res) out.push(e); return out; };

/** The bus's lidar shadow on the ground: its footprint and the ground points behind its roof edges. */
function busShadow(h: number): P3[] {
  const k = h / (h - BUS.h), cs: [number, number][] = [[BUS.x0, BUS.y0], [BUS.x1, BUS.y0], [BUS.x1, BUS.y1], [BUS.x0, BUS.y1]];
  const pts = [...cs, ...cs.map(([x, y]) => [x * k, y * k] as [number, number])];
  // convex hull (monotone chain)
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [], up: [number, number][] = [];
  for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of [...pts].reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return [...lo.slice(0, -1), ...up.slice(0, -1)].map(([x, y]) => [x, y, 0] as P3);
}
/** The 95% ellipse of a ground estimate, as world points. */
function ellipse(m: number[], P: number[][], r0 = 0): P3[] {
  const e = ell(r0 ? P.map((row, i) => row.map((v, j) => (i === j && i < 2 ? v + r0 : v))) : P), out: P3[] = [];
  for (let i = 0; i <= 48; i++) {
    const u = (i / 48) * 2 * Math.PI, a = K95 * Math.sqrt(e.l1) * Math.cos(u), b = K95 * Math.sqrt(e.l2) * Math.sin(u);
    out.push([m[0] + a * Math.cos(e.th) - b * Math.sin(e.th), m[1] + a * Math.sin(e.th) + b * Math.cos(e.th), 0.02]);
  }
  return out;
}
/** The ground footprint of the dense window: an annular sector. */
function roiPoly(roi: Roi, h: number): P3[] {
  const near = h / Math.tan(roi.el1), far = Math.min(RANGE, h / Math.tan(Math.max(roi.el0, 0.2 * DEG))), out: P3[] = [];
  for (let i = 0; i <= 12; i++) { const a = roi.az0 + ((roi.az1 - roi.az0) * i) / 12; out.push([far * Math.cos(a), far * Math.sin(a), 0]); }
  for (let i = 12; i >= 0; i--) { const a = roi.az0 + ((roi.az1 - roi.az0) * i) / 12; out.push([near * Math.cos(a), near * Math.sin(a), 0]); }
  return out;
}
const FIT: P3[] = [[0, 0, 0], [0, 0, 9], [-8, 8, 10], ...Array.from({ length: 13 }, (_, i) => { const a = AZC - AZ + (2 * AZ * i) / 12; return [RANGE * Math.cos(a), RANGE * Math.sin(a), 0] as P3; })];
const poly = (ps: P3[], style: React.CSSProperties) => <Plane><polygon points={ps.map((p) => `${p[0]},${p[1]}`).join(' ')} style={{ vectorEffect: 'non-scaling-stroke', ...style }} /></Plane>;


/** The close-up: the walker at full size with every row that crosses them; hidden rows dashed. */
function Closeup({ rows, need, w }: { rows: { z: number; hidden: boolean }[]; need: number; w: number }) {
  const seen = rows.filter((r) => !r.hidden).length;
  const fs = w < 160 ? 10 : 11;
  return (
    <div className="callout" style={{ width: w }}>
      <div className="callout-h"><span>{w < 160 ? 'rows' : 'rows on the walker'}</span><b className={seen >= need ? 'on' : undefined}>{seen}/{need}</b></div>
      <IsoScene bounds={{ x0: -0.9, x1: 0.9, y0: -0.9, y1: 0.9, z0: 0, z1: 2.1 }} pad={0.04} label={`${seen} laser rows land on the walker; ${need} are needed`} style={{ width: '100%', height: w * 1.05, display: 'block' }}>
        <Plane><rect x={-0.9} y={-0.9} width={1.8} height={1.8} style={{ fill: 'var(--surface)', stroke: 'var(--wire)', strokeWidth: 0.7, vectorEffect: 'non-scaling-stroke' }} /></Plane>
        <Cyl x={0} y={0} r={WALKER_R} h={WALKER_H} tone={seen >= need ? 'slab' : 'paper'} />
        {rows.map((r, i) => <Wire key={i} pts={[[-0.85, 0.85, r.z], [0.85, -0.85, r.z]]} tone={r.hidden ? 'wire' : 'accent'} width={r.hidden ? 0.9 : 1.5} dashed={r.hidden} opacity={r.hidden ? 0.6 : 1} />)}
        {!rows.length && <Label at={[0, 0, 2]} align="middle" size={fs * 2.2}>no row lands here</Label>}
      </IsoScene>
    </div>
  );
}

export default function Track() {
  const reduce = useReducedMotion();
  const sceneRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const seen = useOnScreen(sceneRef);
  const { s: px, w: sw } = useSvgScale(svgRef);
  const narrow = sw < 600;
  const [step, setStepRaw] = useState(0);
  const [, force] = useReducer((x: number) => x + 1, 0);
  const [S] = useState(() => { const s = new LidarTrack(); s.bus = false; for (let i = 0; i < 200; i++) s.step(); return s; });
  const acc = useRef({ t: 0, read: 0, sweep: 0, hist: [] as number[], sig: '' });
  const [, setRd] = useState(0);

  const setStep = (i: number) => {
    setStepRaw(i);
    S.bus = i >= 2; S.steer = i === 3;
    if (i === 2 && !S.steer) S.matched = true; // carry step 1's lesson: only the bus should hide the walker here
    if (i === 1) S.reset();
    force();
  };
  useFrame((dt) => {
    const A = acc.current;
    A.t += Math.min(dt, 0.1); A.read += dt; A.sweep += dt;
    let n = 0;
    while (A.t >= S.dt && n < 12) { A.t -= S.dt; S.step(); n++; }
    const sig = `${S.f}|${S.h}|${S.steer}|${S.matched}|${S.bus}`; if (sig !== A.sig) { A.sig = sig; A.hist = []; S.renumber(); } // a new set-up is judged afresh, its IDs counted from one
    A.hist.push(S.seen >= MIN_ROWS ? 1 : 0); if (A.hist.length > 600) A.hist.shift();
    if (A.read > 0.2) { A.read = 0; setRd((x) => x + 1); }
    force();
  }, seen && !reduce);

  /* ---- what the sensor fires this frame ---- */
  const roi = S.roi();
  const res = S.resAt(roi);
  const rb = res(AZ * 2, EL_BOT * 2); // outside any window: the base resolution
  const pat = S.pattern(); // the distance-matched rows, when that pattern is on
  const mm = useMemo(() => matchedRows(S.f, S.h), [S.f, S.h]);
  const baseRows = useMemo(() => (pat ?? lattice(rb)).map((e) => arc(e, S.h)).filter((a): a is P3[] => !!a),
    [rb, S.h, pat]);
  const roiKey = roi ? [roi.az0, roi.az1, roi.el0, roi.el1].map((v) => Math.round(v / (0.25 * DEG))).join(',') : '';
  const roiRows = useMemo(() => (roi ? lattice(RR, roi.el0, roi.el1).map((e) => arc(e, S.h, roi.az0, roi.az1, 8)).filter((a): a is P3[] => !!a) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [roiKey, S.h]);
  const shadow = useMemo(() => busShadow(S.h), [S.h]);
  const sweepIdx = baseRows.length ? Math.floor(acc.current.sweep * 14) % baseRows.length : 0;

  const p = S.truth, d = Math.hypot(p[0], p[1]);
  const nRows = S.last.length, nSeen = S.seen, spotted = nSeen >= MIN_ROWS;
  // the gate's ring: the filter's position covariance plus a detection's noise, as drawn in step 3
  const G = S.P ? ell(S.P.map((row, i) => row.map((v, j) => (i === j && i < 2 ? v + S.sz * S.sz : v)))) : null;
  const pps = pointsPerSecond(S.f, rb, roi, RR);
  const B = S.back, newId = !!B && !B.kept && S.t - S.lastZ < 1.5 && S.id > 1;

  /* ---- drawing ---- */
  const fs = px * (narrow ? 11 : 12);
  const fan = (r: number, n = 24): P3[] => Array.from({ length: n + 1 }, (_, i) => { const a = AZC - AZ + (2 * AZ * i) / n; return [r * Math.cos(a), r * Math.sin(a), 0] as P3; });
  const streets = [
    [[0, ROAD.a], [RANGE, ROAD.a], [RANGE, ROAD.b], [0, ROAD.b]],
    [[ROAD.a, 0], [ROAD.b, 0], [ROAD.b, RANGE], [ROAD.a, RANGE]],
  ].map((q) => q.map(([x, y]) => [x, y, 0] as P3));
  const dash: P3[][] = [];
  for (let t = 2; t < RANGE; t += 6) {
    if (t + 3 > ROAD.a && t < ROAD.b) continue;
    const m = (ROAD.a + ROAD.b) / 2;
    dash.push([[t, m, 0], [t + 3, m, 0]], [[m, t, 0], [m, t + 3, 0]]);
  }
  const walker = (
    <g key="walker">
      <Cyl x={p[0]} y={p[1]} r={WALKER_R} h={WALKER_H} tone={spotted ? 'slab' : 'paper'} />
      {S.last.map((r, i) => {
        const a = Math.atan2(p[1], p[0]) + Math.PI / 2;
        const off: P3 = [Math.cos(a) * 0.55, Math.sin(a) * 0.55, 0];
        return <Wire key={i} pts={[[p[0] - off[0], p[1] - off[1], r.z], [p[0] + off[0], p[1] + off[1], r.z]]} tone={r.hidden ? 'wire' : 'accent'} width={r.hidden ? 0.8 : 1.6} dashed={r.hidden} opacity={r.hidden ? 0.5 : 1} />;
      })}
    </g>
  );
  const bus = S.bus && (
    <g key="bus">
      <Box x={BUS.x0} y={BUS.y0} z={0.35} w={BUS.x1 - BUS.x0} d={BUS.y1 - BUS.y0} h={BUS.h - 0.35} tone="slab" />
      {[0, 1, 2, 3, 4, 5].map((i) => <Wire key={i} pts={[[BUS.x0 + 1 + i * 1.8, BUS.y1, 1.6], [BUS.x0 + 2.2 + i * 1.8, BUS.y1, 1.6], [BUS.x0 + 2.2 + i * 1.8, BUS.y1, 2.5], [BUS.x0 + 1 + i * 1.8, BUS.y1, 2.5], [BUS.x0 + 1 + i * 1.8, BUS.y1, 1.6]]} width={0.6} />)}
    </g>
  );
  // painter's order: the walker in front of the bus when nearer the viewer (larger x + y)
  const front = p[0] + p[1] > (BUS.x0 + BUS.x1) / 2 + BUS.y1;

  const sceneSvg = (
    <IsoScene svgRef={svgRef} bounds={{ x0: 0, x1: RANGE, y0: 0, y1: RANGE, z0: 0, z1: 8 }} fit={FIT} pad={0.04}
      label="A roadside lidar on a pole scans the street in rows; a walker crosses its field and passes behind a bus"
      style={{ width: '100%', height: '100%', display: 'block', cursor: 'crosshair' }}
      onPointerDown={(e) => { if (!svgRef.current) return; (e.target as Element).setPointerCapture?.(e.pointerId); S.dragging = true; S.target = toWorld(svgRef.current, e.clientX, e.clientY); }}
      onPointerMove={(e) => { if (!S.dragging || !svgRef.current) return; const [x, y] = toWorld(svgRef.current, e.clientX, e.clientY); const r = Math.hypot(x, y), a = Math.max(AZC - AZ + 0.02, Math.min(AZC + AZ - 0.02, Math.atan2(y, x))), rr = Math.max(8, Math.min(RANGE - 2, r)); S.target = [rr * Math.cos(a), rr * Math.sin(a)]; }}
      onPointerUp={() => { S.dragging = false; }} onPointerCancel={() => { S.dragging = false; }}>
      {/* the streets, the field of view and its range rings */}
      {streets.map((q, i) => <g key={`s${i}`}>{poly(q, { fill: 'var(--surface)', stroke: 'var(--wire)', strokeWidth: 0.7 })}</g>)}
      {poly([[ROAD.a, ROAD.a, 0], [ROAD.b, ROAD.a, 0], [ROAD.b, ROAD.b, 0], [ROAD.a, ROAD.b, 0]], { fill: 'var(--surface)', stroke: 'none' })}
      {dash.map((q, i) => <Wire key={`d${i}`} pts={q} width={0.8} opacity={0.4} />)}
      {[0, 1, 2, 3, 4, 5].map((i) => <g key={`c${i}`}><Wire pts={[[ROAD.a + 0.8 + i * 1.6, ROAD.a - 3.2, 0], [ROAD.a + 0.8 + i * 1.6, ROAD.a - 0.6, 0]]} width={2.4} opacity={0.18} /><Wire pts={[[ROAD.a - 3.2, ROAD.a + 0.8 + i * 1.6, 0], [ROAD.a - 0.6, ROAD.a + 0.8 + i * 1.6, 0]]} width={2.4} opacity={0.18} /></g>)}
      <Wire pts={[[0, 0, 0], ...fan(RANGE), [0, 0, 0]]} width={0.8} opacity={0.55} dashed />
      {[25, 50, 75].map((r) => <g key={`m${r}`}><Wire pts={fan(r)} width={0.7} opacity={0.45} dashed /><Label at={[r * Math.cos(AZC + AZ), r * Math.sin(AZC + AZ) + 1.5, 0]} align="end" size={fs}>{`${r} m`}</Label></g>)}
      <g style={{ clipPath: 'none' }}>
        {baseRows.map((a, i) => <Wire key={`r${i}`} pts={a} width={0.55} opacity={i === sweepIdx && !reduce ? 0.7 : 0.28} tone={i === sweepIdx && !reduce ? 'accent' : 'wire'} />)}
      </g>
      {roi && poly(roiPoly(roi, S.h), { fill: 'var(--accent)', fillOpacity: 0.07, stroke: 'var(--accent)', strokeWidth: 0.8, strokeDasharray: '3 3' })}
      {roiRows.map((a, i) => <Wire key={`q${i}`} pts={a} tone="accent" width={0.5} opacity={0.6} />)}
      {/* the bus's blind zone: a quiet outline, clipped to the drawn range, never a grey mass */}
      {S.bus && poly(shadow.map(([x, y, z]) => { const r = Math.hypot(x, y), k = r > RANGE ? RANGE / r : 1; return [x * k, y * k, z] as P3; }), { fill: 'none', stroke: 'var(--line-strong)', strokeWidth: 0.8, strokeDasharray: '2 4' })}
      {S.bus && step >= 1 && <Label at={[(BUS.x0 + BUS.x1) / 2 + 14, (BUS.y0 + BUS.y1) / 2 + 9.5, 0]} align="middle" size={fs * 0.85}>ground hidden from the lidar</Label>}
      {/* what the filter believes */}
      {step >= 1 && S.est && S.P && (
        <>
          {poly(ellipse(S.est, S.P, step === 2 ? S.sz * S.sz : 0), { fill: 'var(--accent)', fillOpacity: 0.12, stroke: 'var(--accent)', strokeWidth: 1.2 })}
          {/* while hidden, the other two guesses (stopped, turned back) carry their own gate */}
          {step === 2 && S.seenAt && S.lostFor > REACQ && GUESSES.slice(1).map((g) => {
            const t = S.lostFor, c = [S.seenAt!.p[0] + g.s * S.seenAt!.v[0] * t, S.seenAt!.p[1] + g.s * S.seenAt!.v[1] * t];
            return <g key={g.name}>{poly(ellipse(c, S.P!, S.sz * S.sz), { fill: 'none', stroke: 'var(--accent)', strokeWidth: 0.9, strokeDasharray: '3 3' })}
              {(() => { // label on the far side of the ring, away from the estimate, so the two never collide
                const dx = c[0] - S.est![0], dy = c[1] - S.est![1], d = Math.hypot(dx, dy), u = d > 0.5 ? [dx / d, dy / d] : [-1, 0];
                const R = K95 * Math.sqrt(S.P![0][0] + S.sz * S.sz) + 1.2;
                return <Label at={[c[0] + u[0] * R, c[1] + u[1] * R, 0.6]} align="middle" tone="accent" size={fs * 0.9}>{g.name}</Label>;
              })()}</g>;
          })}
          {S.estTrail.length > 1 && <Wire pts={S.estTrail.map(([x, y]) => [x, y, 0.02] as P3)} tone="accent" width={1.2} opacity={0.7} />}
        </>
      )}
      {S.meas.map((m, i) => { const o = Math.max(0.15, 1 - (S.t - m.t) / 2.5); return <g key={`z${i}`} opacity={o}><Wire pts={[[m.p[0] - 0.5, m.p[1], 0], [m.p[0] + 0.5, m.p[1], 0]]} tone="ink" width={1} /><Wire pts={[[m.p[0], m.p[1] - 0.5, 0], [m.p[0], m.p[1] + 0.5, 0]]} tone="ink" width={1} /></g>; })}
      {step >= 1 && S.est && S.meas.length > 0 && S.t - S.meas[S.meas.length - 1].t < 0.25 && (() => { const m = S.meas[S.meas.length - 1].p; return <Wire pts={[[m[0], m[1], 0.03], [S.est[0], S.est[1], 0.03]]} tone="accent" width={1.6} />; })()}
      {/* the pole and the sensor */}
      <Cyl x={0} y={0} r={0.18} h={S.h - 0.3} tone="slab" />
      <Box x={-0.4} y={-0.4} z={S.h - 0.3} w={0.8} d={0.8} h={0.55} tone="solid" />
      <Wire pts={[[0, 0, S.h + 0.4], [-6, 6, S.h + 3]]} width={0.7} />
      <Label at={[-6.4, 6.4, S.h + 3]} align="end" tone="ink" size={fs}>{`lidar · ${fmt(S.h, 1)} m pole`}</Label>
      {front ? <>{bus}{walker}</> : <>{walker}{bus}</>}
      {step >= 1 && S.est && <Label at={[S.est[0], S.est[1], WALKER_H + 2.2]} align="middle" tone={S.id === 1 ? 'accent' : 'ink'} size={fs}>{`ID ${S.id}${newId ? ' · new' : spotted ? '' : ' · predicted'}`}</Label>}
    </IsoScene>
  );

  // leader from the close-up to the walker, in the scene's own pixels
  let lead: [number, number] | null = null;
  const svgEl = svgRef.current, host = sceneRef.current;
  if (svgEl && host) {
    const m = svgEl.getScreenCTM(), hb = host.getBoundingClientRect();
    if (m) { const [X, Y] = proj(p[0], p[1], WALKER_H * 0.6); const q = new DOMPoint(X, Y).matrixTransform(m); lead = [q.x - hb.left, q.y - hb.top]; }
  }
  const cw = narrow ? 120 : 168;
  const scene = (
    <>
      {sceneSvg}
      {lead && (
        <svg className="leader" aria-hidden="true">
          <polyline points={`${(host?.clientWidth ?? 0) - 14 - cw},${narrow ? 46 : 58} ${lead[0] + 10},${lead[1] - 10} ${lead[0]},${lead[1]}`} />
          <circle cx={lead[0]} cy={lead[1]} r={3} />
        </svg>
      )}
      <Closeup rows={S.last} need={MIN_ROWS} w={cw} />
    </>
  );

  /* ---- the steps ---- */
  const fChoice = <Choice label="frames per second" value={S.f} options={[10, 25, 50, 100].map((v) => ({ v, t: `${v} Hz` }))} onChange={(v) => { S.f = v; force(); }} />;
  const sNow = S.sz / Math.sqrt(Math.max(nSeen, MIN_ROWS) / MIN_ROWS);
  const pf: ParamDef = { label: 'frames per second', value: S.f, values: [10, 25, 50, 100], set: (v) => { S.f = v; force(); } };
  const pq: ParamDef = { label: 'process noise, q', value: S.q, min: 0.05, max: 3, step: 0.05, set: (v) => { S.q = v; force(); } };
  const ps: ParamDef = { label: 'detection noise, σ', value: S.sz, min: 0.05, max: 1, step: 0.05, set: (v) => { S.sz = v; force(); } };
  const ph: ParamDef = { label: 'pole height', value: S.h, min: 3.5, max: 12, step: 0.5, set: (v) => { S.h = v; force(); } };
  const L = Math.atan2(S.h, d) - Math.atan2(S.h - WALKER_H, d), rEven = uniformRes(S.f);
  const Pm = S.P ? <Matrix name="P" rows={[[S.P[0][0], S.P[0][1]], [S.P[1][0], S.P[1][1]]]} digits={3} caption="covariance of the position estimate, m²" /> : null;
  const even = !pat;
  // one control for how the rows are laid out: even, matched to distance, or aimed at the ring
  const spacing = S.steer ? 2 : S.matched ? 1 : 0;
  const SPACING = [{ v: 0, t: 'even' }, { v: 1, t: 'matched to distance' }, { v: 2, t: 'aimed at the ring' }];
  const setSpacing = (v: number) => { S.steer = v === 2; S.matched = v === 1; force(); };
  const patChoice = <Choice label="row spacing" value={spacing} options={SPACING.slice(0, 2)} onChange={setSpacing} />;
  const steps: Step[] = [
    {
      title: 'Count the rows on a person',
      body: <><p>The lidar sweeps the street in rows of laser points. On the sensor itself, a cluster of at least {MIN_ROWS} rows the height of a person is labelled a <b>person</b> and given an ID. Spread the rows evenly and a far walker slips between them. Match the spacing to distance and every walker holds about the same number of rows.</p><p className="step-where">Here Δθ is the row spacing, H<sub>w</sub> the walker’s height, d their distance, θ the angle down to them, L the angle they span, n the rows on them and k the spacing target (a person holds about 1.2k rows at this pole height).</p></>,
      sym: T`\begin{aligned}&\text{even: }\ n(d)=\frac{L(d)}{\Delta\theta}\approx\frac{H_w}{d\,\Delta\theta}\\&\text{matched: }\ \Delta\theta(\theta)=\frac{L(\theta)}{k}\\&\Rightarrow\ n\approx\text{constant}\end{aligned}`,
      live: even
        ? T`\begin{aligned}&f=${P('f', S.f)}\text{ Hz},\ \Delta\theta=${deg(rb)}^\circ\\& d=${fmt(d, 0)}\text{ m}\ \Rightarrow\ n=${nRows}${nRows >= MIN_ROWS ? T`\ \checkmark` : T`<${MIN_ROWS}`}\end{aligned}`
        : T`\begin{aligned}&f=${P('f', S.f)}\text{ Hz}:\ n\approx${fmt(mm.n, 1)}\text{ at every distance}\\& d=${fmt(d, 0)}\text{ m}\ \Rightarrow\ n=${nRows}${nRows >= MIN_ROWS ? T`\ \checkmark` : T`<${MIN_ROWS}`}\end{aligned}`,
      params: { f: pf },
      controls: <>{fChoice}{patChoice}</>,
      deep: [
        { say: 'Depth is time. Each point is one laser pulse: it travels out and back at the speed of light c, so the delay t of its echo gives the distance d.', tex: T`d=\frac{c\,t}{2}`, live: T`${fmt(d, 0)}\text{ m}\ \Longleftrightarrow\ t=${fmt((2e9 * d) / C_LIGHT, 0)}\text{ ns}` },
        { say: `The next pulse must wait for that echo. Listening out to d_max = ${D_MAX} m allows one laser at most this many points per second. Rounded, that is the budget N.`, tex: T`N=\frac{c}{2\,d_{\max}}`, live: T`\frac{${tx(C_LIGHT)}\text{ m/s}}{2\cdot ${D_MAX}\text{ m}}=${tx(shotsFor(D_MAX))}\approx ${tx(BUDGET)}\ \text{points/s}` },
        { say: 'From a pole of height h, the feet of a person d metres away sit at one depression angle below the horizon, and the head, H_w higher, at another.', tex: T`\theta_{\text{feet}}=\arctan\frac{h}{d},\qquad \theta_{\text{head}}=\arctan\frac{h-H_w}{d}`, live: T`h=${fmt(S.h, 1)}\text{ m},\ H_w=${fmt(WALKER_H, 1)}\text{ m},\ d=${fmt(d, 0)}\text{ m}` },
        { say: 'The angle L the person spans is the difference. Far away it shrinks like one over the distance.', tex: T`L(d)=\arctan\frac{H_w\,d}{d^{2}+h(h-H_w)}\ \approx\ \frac{H_w}{d}`, live: T`L=${deg(L)}^\circ\ \text{at}\ ${fmt(d, 0)}\text{ m}` },
        { say: 'Rows sit Δθ apart, so the count n is the floor of L/Δθ, or one more, depending on where the first row falls.', tex: T`n\in\Big\{\Big\lfloor \frac{L}{\Delta\theta}\Big\rfloor,\ \Big\lfloor \frac{L}{\Delta\theta}\Big\rfloor+1\Big\}`, live: T`L/\Delta\theta=${fmt(L / rb, 2)}` },
        { say: `A frame is one sweep of the field of view, Φ = ${PHI}° across and Θ = ${THETA}° deep, as a grid of Φ/Δθ by Θ/Δθ points. f frames per second must fit in the budget of N points per second.`, tex: T`f\,\frac{\Phi}{\Delta\theta}\,\frac{\Theta}{\Delta\theta}\le N\ \Longrightarrow\ \Delta\theta=\sqrt{\frac{f\,\Phi\Theta}{N}}`, live: T`\sqrt{${P('f', S.f)}\cdot ${PHI}^\circ\cdot ${THETA}^\circ/${tx(BUDGET)}}=${deg(rEven)}^\circ` },
        { say: `${MIN_ROWS} rows are certain while L is at least ${MIN_ROWS}Δθ. That distance is the reliable range d_rel; beyond it the walker flickers.`, tex: T`d_{\text{rel}}\approx\frac{H_w}{${MIN_ROWS}\,\Delta\theta}`, live: T`d_{\text{rel}}\approx ${fmt(WALKER_H / (MIN_ROWS * rEven), 0)}\text{ m}` },
        { say: 'Even spacing wastes rows: near the pole a person holds many, far away too few. Give each depression angle θ a gap L(θ)/k, a fixed share of what a person spans there, and the count n barely changes with distance. k is set so the total number of rows stays the same.', tex: T`\Delta\theta(\theta)=\frac{L(\theta)}{k},\qquad k=\frac{\Theta/\Delta\theta}{\int d\theta/L(\theta)}`, live: T`n\approx${fmt(mm.n, 1)}\ \text{rows on a person, at }${P('f', S.f)}\text{ Hz}` },
      ],
    },
    {
      title: 'Predict, then correct',
      body: <><p>The <b>Kalman filter</b> guesses where the walker goes next, then corrects the guess with each detection. Between detections its uncertainty grows; each detection shrinks it. If the errors are Gaussian and q and σ are set right, the cobalt ring holds the walker {PCT}% of the time.</p><p className="step-where">Here x̂ is the estimate, F the motion model, P its covariance, Q the process noise, R the detection noise, H picks out the position, and K is the <b>Kalman gain</b>.</p></>,
      sym: T`\begin{aligned}&\hat x^-=F\hat x,\quad P^-=FPF^{\top}+Q\\& K=P^-H^{\top}\big(HP^-H^{\top}+R\big)^{-1}\end{aligned}`,
      figure: Pm,
      live: T`\begin{aligned}&q=${P('q', fmt(S.q, 2))},\ \sigma=${P('s', fmt(S.sz, 2))}\text{ m}\\&\Rightarrow K_{pp}=${fmt(S.K, 2)},\ \text{tracking error }${Number.isFinite(S.rms()) ? T`${fmt(S.rms(), 2)}\text{ m}` : T`\text{—}`}\end{aligned}`,
      params: { q: pq, s: ps },
      controls: <>
        <Param label="process noise, q" value={S.q} min={0.05} max={3} step={0.05} onChange={pq.set} format={(v) => `${fmt(v, 2)} m²/s³`} />
        <Param label="detection noise, σ" value={S.sz} min={0.05} max={1} step={0.05} onChange={ps.set} format={(v) => `${fmt(v, 2)} m`} />
      </>,
      deep: [
        { say: 'The state x is position p and velocity v. With nothing better to go on, assume the walker keeps their velocity for one frame of length Δt = 1/f: that is the motion model F, with I the 2×2 identity.', tex: T`x=\begin{pmatrix}p\\ v\end{pmatrix},\qquad F=\begin{pmatrix}I&\Delta t\,I\\ 0&I\end{pmatrix}`, live: T`\Delta t=1/${S.f}=${fmt(S.dt, 2)}\text{ s}` },
        { say: 'People do change pace. Model their acceleration as white noise of strength q, in m²/s³; over one frame it adds the process noise Q to the covariance.', tex: T`Q=q\begin{pmatrix}\tfrac{\Delta t^{3}}{3}I&\tfrac{\Delta t^{2}}{2}I\\[2pt] \tfrac{\Delta t^{2}}{2}I&\Delta t\,I\end{pmatrix}`, live: T`q=${P('q', fmt(S.q, 2))}\text{ m}^2/\text{s}^3` },
        { say: 'Predict: push the estimate and its covariance through the motion model. The minus sign marks a prediction, made before the detection.', tex: T`\hat x^-=F\hat x,\qquad P^-=FPF^{\top}+Q` },
        { say: `A detection z is the position plus Gaussian noise w with covariance R; H reads the position out of the state. σ is the noise with ${MIN_ROWS} rows on the walker; more rows n make a tighter cluster, so less noise.`, tex: T`z=Hx+w,\quad H=\begin{pmatrix}I&0\end{pmatrix},\quad R=\tfrac{${MIN_ROWS}}{n}\,\sigma^{2}I`, live: T`\sqrt{${MIN_ROWS}/n}\;\sigma=${fmt(sNow, 2)}\text{ m}` },
        { say: 'The innovation y is the detection minus the predicted position. Its covariance S says how large an innovation is normal.', tex: T`y=z-H\hat x^-,\qquad S=HP^-H^{\top}+R` },
        { say: 'The Kalman gain K is the one that leaves the least variance afterwards. In one dimension it is the predicted variance over itself plus the noise variance.', tex: T`\begin{aligned}&K=P^-H^{\top}S^{-1}\\&\text{in one dimension: }K=\frac{P^-}{P^-+R}\end{aligned}`, live: T`K=${fmt(S.K, 2)}\ \text{(position gain)}` },
        { say: 'Correct: move by the gain times the innovation, and shrink the covariance.', tex: T`\hat x=\hat x^-+Ky,\qquad P=(I-KH)P^-` },
        { say: 'Why this gain: among all estimates that add a linear correction to the prediction, it is the one with the least mean squared error. If the noises are Gaussian it is also the best of any kind: x̂ is the mean of the walker’s position given every detection so far.', tex: T`K=\arg\min_{K'}\ \operatorname{tr}\,E\big[(x-\hat x^-\!-K'y)(x-\hat x^-\!-K'y)^{\top}\big]` },
        { say: 'Seen at every frame, prediction and correction balance: the predicted covariance P⁻ settles to a fixed point of the Riccati equation, and so does P after each correction. In one dimension with steady detections the settled variance is roughly the noise variance divided by the frames it effectively averages.', tex: T`P_\infty=F\big(P_\infty-P_\infty H^{\top}(HP_\infty H^{\top}+R)^{-1}HP_\infty\big)F^{\top}+Q`, live: S.P ? T`\sqrt{P_{pp}}=${fmt(Math.sqrt(S.P[0][0]), 3)}\text{ m}\ \text{vs}\ \sigma=${fmt(S.sz, 2)}\text{ m}` : undefined },
        { say: 'A filter can check itself. If its model is right, the squared Mahalanobis distance of each innovation averages to the number of measured coordinates, here 2. Much larger means q or σ is set too small and the ring is overconfident.', tex: T`E\big[y^{\top}S^{-1}y\big]=\dim z=2` },
      ],
    },
    {
      title: 'Keep the ID behind the bus',
      body: <><p>Behind the bus no detection arrives. The filter keeps predicting, and its ring widens. When someone steps out, the tracker tests three stories against that ring: the walker carried on, stopped, or turned back. Whoever lands inside one of the rings is taken to be the same person and keeps the ID; outside all three, the sensor counts someone new.</p><p className="step-where">Here y is the innovation, the detection minus the prediction, S its covariance, and m the <b>Mahalanobis distance</b>; the ring is m ≤ {fmt(K95, 2)}.</p></>,
      sym: T`\begin{aligned}&m=\min_{s\in\{1,0,-1\}}\sqrt{y_s^{\top}S^{-1}y_s}\\&m\le\sqrt{-2\ln ${fmt(1 - CONF, 2)}}=${fmt(K95, 2)}\ \Rightarrow\ \text{same ID}\end{aligned}`,
      figure: Pm,
      live: B
        ? T`\begin{aligned}&\text{unseen }${fmt(B.gap, 1)}\text{ s},\ m=${Number.isFinite(B.m) ? fmt(B.m, 2) : T`\infty`}\ ${B.kept ? T`\le` : T`>`}\ ${fmt(K95, 2)}\\&\Rightarrow\ ${B.kept ? T`\text{same person, ID }${S.id}` : T`\text{new ID }${S.id}`}\\&h=${P('h', fmt(S.h, 1))}\text{ m}:\ ${nRows - nSeen}\text{ of }${nRows}\text{ rows hidden}\end{aligned}`
        : T`\begin{aligned}&\text{no return yet: ID }${S.id}${S.lostFor > 0 ? T`,\ \text{unseen }${fmt(S.lostFor, 1)}\text{ s}` : ''}\\&h=${P('h', fmt(S.h, 1))}\text{ m}:\ ${nRows - nSeen}\text{ of }${nRows}\text{ rows hidden}\end{aligned}`,
      params: { h: ph },
      controls: <>
        <Param label="pole height" value={S.h} min={3.5} max={12} step={0.5} onChange={ph.set} format={(v) => `${fmt(v, 1)} m`} />
        <Param label="process noise, q" value={S.q} min={0.05} max={3} step={0.05} onChange={pq.set} format={(v) => `${fmt(v, 2)} m²/s³`} />
      </>,
      deep: [
        { say: 'A ray from the sensor, at height h, to a point at height z on a walker at ground distance d is a straight line. At ground distance s from the pole its height is', tex: T`z_{\text{ray}}(s)=h-(h-z)\,\frac{s}{d}` },
        { say: `It gets through if it is still above the roof, h_bus = ${fmt(BUS.h, 1)} m, where it leaves the far side of the bus, a distance d_b from the pole. Solved for z, only the part of the walker above this height can be hit; a taller pole lowers it.`, tex: T`z>h-(h-h_{\text{bus}})\,\frac{d}{d_b}` },
        { say: 'With no detection the correction is skipped. P_pp, P_pv and P_vv are the position, cross and velocity variances along one axis; after t seconds unseen the position variance has grown to', tex: T`P_{pp}(t)=P_{pp}+2t\,P_{pv}+t^{2}P_{vv}+\frac{q\,t^{3}}{3}`, live: T`t=${fmt(S.lostFor, 1)}\text{ s}` },
        { say: `A detection z counts as a return when nothing was seen for more than ${REACQ} s. The innovation y = z − Hx̂⁻ has covariance S = HP⁻Hᵀ + R; dividing by S measures the miss as a Mahalanobis distance: a distance in units of uncertainty, stretched along the directions the filter is unsure of.`, tex: T`m^2=y^{\top}S^{-1}y` },
        { say: 'If it really is the same person and the errors are Gaussian, y is Gaussian with covariance S, so m² follows a chi-square law with 2 degrees of freedom, whose tail has a closed form.', tex: T`P\big(m^2>g\big)=e^{-g/2}` },
        { say: `Set that tail to ${fmt(1 - CONF, 2)}: the gate g keeps the right person ${PCT}% of the time. In this step the ring in the scene is that gate: its half-axes a_i come from the eigenvalues λ_i of S, the filter’s position covariance plus the noise R of a detection with ${MIN_ROWS} rows.`, tex: T`g=-2\ln ${fmt(1 - CONF, 2)}=${fmt(K95 * K95, 2)},\qquad a_i=\sqrt{g\,\lambda_i}`, live: T`a_1=${G ? fmt(K95 * Math.sqrt(G.l1), 2) : '0'}\text{ m},\ a_2=${G ? fmt(K95 * Math.sqrt(G.l2), 2) : '0'}\text{ m}` },
        { say: 'The trade-off: a larger gate keeps more true returns, but a stranger passing nearby could then take the ID. The chance that a stranger lands inside grows with the ring’s area, π a₁a₂, times how many people walk there per square metre.', tex: T`P(\text{stranger inside})\approx\rho\,\pi\,a_1a_2`, live: T`\pi a_1a_2=${G ? (Math.PI * K95 * K95 * Math.sqrt(G.l1 * G.l2)).toPrecision(2) : '0'}\text{ m}^2` },
        { say: <>A person behind a bus can carry on, stop, or turn back, so one guess is not enough. The filter itself keeps one prediction. When a detection comes back, the tracker forms three, each the last estimate (p, v) moved on by s·v for the t seconds unseen, and tests the return against the nearest. This is the idea behind <b>multiple-model</b> tracking: keep every motion the evidence allows, and let the next detection choose.</>, tex: T`y_s=z-(p+s\,v\,t),\qquad s\in\{1,0,-1\}`, live: B && B.kept ? T`\text{last return: }${GUESSES[B.guess]?.name ?? ''}\text{ fitted best}` : undefined },
        { say: 'Two ways to lose the ID. Come out somewhere none of the guesses allows, say much faster than people are expected to speed up: m is large. Or stay unseen too long and the ring outgrows the street; the track is dropped and the next detection starts a new ID.', tex: T`P_{xx}+P_{yy}>${DROP}\text{ m}^2\ \Rightarrow\ \text{track dropped}`, live: S.P ? T`P_{xx}+P_{yy}=${(S.P[0][0] + S.P[1][1]).toPrecision(2)}\text{ m}^2` : undefined },
      ],
    },
    {
      title: 'Aim the rows',
      body: <><p>The sensor’s onboard processor runs both the detection engine and the Kalman filter. It reads the filter’s predicted ring and sets the next scan pattern from it: rows bunch up over the ring and spread out elsewhere, with the same number of points per second. If the walker kept going, the detection engine finds them within a frame of enough of them clearing the bus. Then the ID test, using the filter’s prediction, decides whether they keep their ID.</p><p className="step-where">Here f is the frames per second, ΦΘ the field of view, ω the window around the ring, Δθ<sub>r</sub> = {RRD}° and Δθ<sub>b</sub> the row spacing inside and outside it, and N the points per second.</p></>,
      sym: T`\begin{aligned}&f\Big(\frac{\Phi\Theta-\omega}{\Delta\theta_b^{2}}+\frac{\omega}{\Delta\theta_r^{2}}\Big)\le N\\& \omega=\text{window width}\times\text{depth, in angle}\end{aligned}`,
      live: T`\begin{aligned}&f=${P('f', S.f)}\text{ Hz}:\ \Delta\theta_b=${deg(rb)}^\circ,\ \Delta\theta_r=${RRD}^\circ\\& n=${nRows},\ ${fmt(pps / 1000, 0)}\text{k of }${fmt(BUDGET / 1000, 0)}\text{k points/s}\end{aligned}`,
      params: { f: pf },
      controls: <>
        <Choice label="row spacing" value={spacing} options={SPACING} onChange={setSpacing} />
        {fChoice}
      </>,
      deep: [
        { say: 'Spend the points unevenly: rows Δθ_r apart inside a window ω (its width times its depth, in angle), and Δθ_b apart everywhere else.', tex: T`f\Big(\frac{\Phi\Theta-\omega}{\Delta\theta_b^{2}}+\frac{\omega}{\Delta\theta_r^{2}}\Big)=N` },
        { say: `Fix the spacing inside the window at Δθ_r = ${RRD}° and solve for the spacing Δθ_b the rest of the field is left with.`, tex: T`\Delta\theta_b=\sqrt{\frac{\Phi\Theta-\omega}{N/f-\omega/\Delta\theta_r^{2}}}`, live: T`\Delta\theta_b=${deg(rb)}^\circ\quad(\text{even: }${deg(rEven)}^\circ)` },
        { say: 'The window is the ring as the pole sees it: its width across, times its depth, both in angle. a is the ring’s long half-axis.', tex: T`\omega\approx\frac{2a}{d}\Big(\arctan\frac{h}{d-a}-\arctan\frac{h-H_w}{d+a}\Big)`, live: roi ? T`\omega=${fmt((roi.az1 - roi.az0) / DEG, 1)}^\circ\times ${fmt((roi.el1 - roi.el0) / DEG, 1)}^\circ` : T`\omega=0\ \text{(not aimed)}` },
        { say: 'Inside it the walker collects L/Δθ_r rows. The loop closes: more rows, less noise, a smaller ring, a smaller window.', tex: T`n\approx\frac{L}{\Delta\theta_r}`, live: T`n=${nRows}` },
        { say: `Found at once: a walker stepping out inside the window holds ${MIN_ROWS} rows from the first frame as long as they span that many fine rows. On paper that pushes the reliable range out by the ratio of the two spacings; in practice the top edge of the field and the sensor’s own range end it much sooner.`, tex: T`d_{\text{rel}}=\frac{H_w}{${MIN_ROWS}\,\Delta\theta_r}\quad\text{vs}\quad\frac{H_w}{${MIN_ROWS}\,\Delta\theta_b}`, live: T`${fmt(Math.min(D_MAX, WALKER_H / (MIN_ROWS * RR)), 0)}\text{ m inside (capped at the sensor’s }${D_MAX}\text{ m)}\ \text{vs}\ ${fmt(WALKER_H / (MIN_ROWS * rb), 0)}\text{ m elsewhere}` },
        { say: 'The price: the budget is fixed, so the rest of the field gets coarser rows. A second person far from the ring is seen over a shorter range; a real sensor opens one window per track and shares the budget between them.', tex: T`\frac{\partial\,\Delta\theta_b}{\partial\,\omega}>0` },
        { say: 'Why it stays stable: the window is the ring grown to the walker’s size, and the ring stays small while detections keep coming. Each detection makes the next one more likely, so a track that is aimed at rarely needs the ID test at all.', tex: T`n\uparrow\ \Rightarrow\ R\downarrow\ \Rightarrow\ P\downarrow\ \Rightarrow\ \omega\downarrow` },
      ],
    },
  ];

  const readouts: Readout[] = [
    { label: 'rows on the walker', value: `${nSeen} / ${MIN_ROWS}`, answer: spotted },
    { label: 'distance', value: `${fmt(d, 0)} m` },
    { label: 'ID', value: S.id ? `${S.id}` : '—', answer: S.id === 1 },
    { label: step === 0 ? (even ? 'row spacing' : 'rows on a person') : 'tracking error', value: step === 0 ? (even ? `${deg(rb)}°` : fmt(mm.n, 1)) : Number.isFinite(S.rms()) ? `${fmt(S.rms(), 2)} m` : '—' },
  ];

  // the close: is the walker still the same person to the sensor, and what decided it
  const hist = acc.current.hist, share = hist.length > 30 ? Math.round((100 * hist.reduce((a, b) => a + b, 0)) / hist.length) : spotted ? 100 : 0;
  const dSure = WALKER_H / (MIN_ROWS * rb), dUni = WALKER_H / (MIN_ROWS * rEven);
  const flick = (set: () => void) => () => { set(); force(); };
  const hiddenNow = S.bus && !spotted && nRows > nSeen && !!S.est;
  const lostId = S.id > 1, dropped = lostId && !!B && !Number.isFinite(B.m);
  const kept = S.id === 1 && !!B && B.kept;
  const far = !pat && !S.steer && d > dSure;
  const outcome: Outcome = {
    tone: lostId ? 'bad' : kept ? 'good' : 'mid',
    head: !S.id ? 'No one has been seen yet.'
      : lostId ? `The sensor lost the walker's ID: it has counted them ${S.id} times.`
      : hiddenNow ? 'The walker is behind the bus. ID 1 is held open.'
      : kept ? 'Same person, same ID: the tracker accepted the walker coming back.'
      : 'The walker has ID 1 and has not been hidden yet.',
    chose: [
      { k: 'frames per second', v: `${S.f} Hz`, param: pf },
      { k: 'pole height', v: `${fmt(S.h, 1)} m`, param: ph },
      { k: 'process noise, q', v: `${fmt(S.q, 2)} m²/s³`, param: pq },
      { k: 'row spacing', v: '', opts: SPACING.map((o) => ({ t: o.t, on: spacing === o.v, pick: () => setSpacing(o.v) })) },
      { k: 'bus in the way', v: '', opts: [{ t: 'yes', on: S.bus, pick: flick(() => { S.bus = true; }) }, { t: 'no', on: !S.bus, pick: flick(() => { S.bus = false; }) }] },
    ],
    trail: [
      { fig: S.id, unit: S.id === 1 ? 'ID for one walker' : 'IDs for one walker', answer: S.id === 1, say: S.id <= 1 ? <>One person, counted once, since you last changed the set-up.</> : <>One person, counted <b>{S.id}</b> times. A crossing counter would be wrong by {S.id - 1}.</> },
      B ? { fig: fmt(B.gap, 1), suffix: ' s', unit: 'unseen before the last return', say: <>For that long the filter only predicted, and the ring grew.</> }
        : { fig: fmt(S.lostFor, 1), suffix: ' s', unit: 'unseen right now', say: hiddenNow ? <>The filter predicts from the walker's last velocity, and the ring grows.</> : <>Drag the walker behind the bus to hide them.</> },
      ...(B ? [{ fig: Number.isFinite(B.m) ? fmt(B.m, 2) : '∞', unit: `Mahalanobis distance from the nearest guess (ring at ${fmt(K95, 2)})`, share: Number.isFinite(B.m) ? Math.min(1, B.m / (2 * K95)) : 1,
        say: B.kept ? <>They stepped out inside the ring of the “{GUESSES[B.guess]?.name}” guess: the test accepts them as the same person.</> : Number.isFinite(B.m) ? <>They stepped out outside the ring, so the sensor took them for someone new.</> : <>The ring had outgrown the street, so the track was dropped before they came back.</> }] : []),
      { fig: `${share}`, suffix: '%', unit: 'of the last few seconds, seen', share: share / 100, say: far ? <>At <b>{fmt(d, 0)} m</b> even rows {deg(rb)}° apart are too sparse: {nRows} land on the walker, and it takes {MIN_ROWS}.</> : <>{nRows} rows land on the walker at <b>{fmt(d, 0)} m</b>; it takes {MIN_ROWS} to label a person.</> },
    ],
    why: !S.id ? undefined
      : dropped ? <>Nothing was seen for so long that the ring outgrew the street, so the track was dropped.{spacing === 0 ? <> Evenly spread rows also lose a walker past {fmt(dUni, 0)} m; matched or aimed rows keep them seen further.</> : null}</>
      : lostId ? <>They came out where none of the three guesses allowed, so the test cannot tell them from a stranger.</>
      : kept ? <>While it saw nothing, the filter kept predicting. They came out inside the ring of one of the tracker’s three stories, so the ID carried over.</>
      : <>The filter's ring is the test it will use: whoever steps out inside it keeps the ID.</>,
    next: lostId ? (dropped ? (spacing === 0 ? 'Match the row spacing to distance, or aim the rows at the ring.' : 'Keep the walker hidden for less time, or raise q only if they really change pace.') : 'Raise the process noise q so the rings allow for sudden changes of pace.')
      : kept ? 'Drag the walker behind the bus and turn them back: one of the guesses still finds them.' : 'Drag the walker behind the bus.',
  };

  return (
    <Act id="track" n={4} title="Know it's the same person after a bus"
      lede="A lidar on a pole counts the people crossing the street. When someone walks into the shadow behind a bus, it has to remember who they were and keep their ID, so nobody is counted twice."
      flow="The lidar sweeps the street in rows of laser points, and a cluster tall enough to be a person gets an ID. A Kalman filter uses each detection to guess where that person goes next, with a ring for how sure it is. Behind the bus the filter can only predict, so the tracker allows three stories: they carried on, they stopped, or they turned back. Come out inside any of those rings and you keep your ID."
      steps={steps} step={step} setStep={setStep} scene={scene} sceneRef={sceneRef} free
      hint="drag on the street to move the walker" readouts={readouts} outcome={outcome}
      where="The same predict-and-correct loop guides aircraft and satellites, steadies phone cameras, follows hands in headsets, and lets a robot vacuum know where it is. Radars and lidars whose processor steers the scan toward where the tracker predicts each target can follow many objects with one beam." />
  );
}

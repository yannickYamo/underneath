import { useMemo, useReducer, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { Act, P, type ParamDef, type Readout, type Step, type Outcome } from '../ui/Act';
import { Matrix } from '../ui/Matrix';
import { Choice, Param } from '../ui/Param';
import { Box, Cyl, IsoScene, Label, Plane, Wire, proj, toWorld, type P3 } from '../iso/iso';
import { useFrame, useOnScreen } from '../lib/anim';
import { fmt } from '../lib/num';
import { useSvgScale } from './rank/useSvgScale';
import { AZ, AZC, BUS, C_LIGHT, DEG, EL_BOT, EL_TOP, K95, LidarTrack, MIN_ROWS, RANGE, ROAD, WALKER_H, WALKER_R, ell, matchedRows, pointsPerSecond, uniformRes, type Roi } from './track/lidar';

const T = String.raw;
const deg = (r: number, d = 2) => fmt(r / DEG, d);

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
function ellipse(m: number[], P: number[][]): P3[] {
  const e = ell(P), out: P3[] = [];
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
    S.bus = i === 2; S.steer = i === 3;
    if (i === 1) S.reset();
    force();
  };
  useFrame((dt) => {
    const A = acc.current;
    A.t += Math.min(dt, 0.1); A.read += dt; A.sweep += dt;
    let n = 0;
    while (A.t >= S.dt && n < 12) { A.t -= S.dt; S.step(); n++; }
    const sig = `${S.f}|${S.h}|${S.steer}|${S.matched}|${S.bus}`; if (sig !== A.sig) { A.sig = sig; A.hist = []; } // a new set-up is judged afresh
    A.hist.push(S.seen >= MIN_ROWS ? 1 : 0); if (A.hist.length > 600) A.hist.shift();
    if (A.read > 0.2) { A.read = 0; setRd((x) => x + 1); }
    force();
  }, seen && !reduce);

  /* ---- what the sensor fires this frame ---- */
  const roi = S.roi();
  const res = S.resAt(roi);
  const rb = res(AZ * 2, EL_BOT * 2); // outside any window: the base resolution
  const pat = S.pattern(); // the distance-matched rows, when that pattern is on
  const mm = useMemo(() => matchedRows(S.f, S.h), [S.f, S.h]); // eslint-disable-line react-hooks/exhaustive-deps
  const baseRows = useMemo(() => (pat ?? lattice(rb)).map((e) => arc(e, S.h)).filter((a): a is P3[] => !!a),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rb, S.h, pat]);
  const roiKey = roi ? [roi.az0, roi.az1, roi.el0, roi.el1].map((v) => Math.round(v / (0.25 * DEG))).join(',') : '';
  const roiRows = useMemo(() => (roi ? lattice(0.1 * DEG, roi.el0, roi.el1).map((e) => arc(e, S.h, roi.az0, roi.az1, 8)).filter((a): a is P3[] => !!a) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [roiKey, S.h]);
  const shadow = useMemo(() => busShadow(S.h), [S.h]);
  const sweepIdx = baseRows.length ? Math.floor(acc.current.sweep * 14) % baseRows.length : 0;

  const p = S.truth, d = Math.hypot(p[0], p[1]);
  const nRows = S.last.length, nSeen = S.seen, spotted = nSeen >= MIN_ROWS;
  const E = S.P ? ell(S.P) : null;
  const pps = pointsPerSecond(S.f, rb, roi, 0.1 * DEG);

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
      {S.bus && poly(shadow, { fill: 'var(--concrete-300)', fillOpacity: 0.55, stroke: 'none' })}
      {/* what the filter believes */}
      {step >= 1 && S.est && S.P && (
        <>
          {poly(ellipse(S.est, S.P), { fill: 'var(--accent)', fillOpacity: 0.12, stroke: 'var(--accent)', strokeWidth: 1.2 })}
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
  const fChoice = <Choice label="frames a second" value={S.f} options={[10, 25, 50, 100].map((v) => ({ v, t: `${v} Hz` }))} onChange={(v) => { S.f = v; force(); }} />;
  const sNow = S.sz / Math.sqrt(Math.max(nSeen, MIN_ROWS) / MIN_ROWS);
  const pf: ParamDef = { label: 'frames a second', value: S.f, values: [10, 25, 50, 100], set: (v) => { S.f = v; force(); } };
  const pq: ParamDef = { label: 'how erratic people are, q', value: S.q, min: 0.05, max: 3, step: 0.05, set: (v) => { S.q = v; force(); } };
  const ps: ParamDef = { label: 'noise of one detection, sigma', value: S.sz, min: 0.05, max: 1, step: 0.05, set: (v) => { S.sz = v; force(); } };
  const ph: ParamDef = { label: 'pole height', value: S.h, min: 3.5, max: 12, step: 0.5, set: (v) => { S.h = v; force(); } };
  const L = Math.atan2(S.h, d) - Math.atan2(S.h - WALKER_H, d);
  const Pm = S.P ? <Matrix name="P" rows={[[S.P[0][0], S.P[0][1]], [S.P[1][0], S.P[1][1]]]} digits={3} caption="the doubt about where the walker is, m²" /> : null;
  const even = !pat;
  const patChoice = <Choice label="row spacing" value={S.matched ? 1 : 0} options={[{ v: 0, t: 'even' }, { v: 1, t: 'matched to distance' }]} onChange={(v) => { S.matched = !!v; force(); }} />;
  const steps: Step[] = [
    {
      title: 'Rows on a person',
      body: <p>The lidar fires its shots in rows, and a person is <b>seen</b> when three land on them. Sweeping faster leaves fewer rows. Spread evenly, they crowd the near street and miss a far walker. Spaced to match distance, every person holds the same number.</p>,
      sym: T`\begin{aligned}&\text{even: }\ n(d)=\frac{L(d)}{\Delta\theta}\approx\frac{H}{d\,\Delta\theta}\\&\text{matched: }\ \Delta\theta(\theta)=\frac{L(\theta)}{k}\ \Rightarrow\ n\text{ constant}\end{aligned}`,
      live: even
        ? T`\begin{aligned}&f=${P('f', S.f)}\text{ Hz},\ \Delta\theta=${deg(rb)}^\circ\\& d=${fmt(d, 0)}\text{ m}\ \Rightarrow\ n=${nRows}${nRows >= MIN_ROWS ? T`\ \checkmark` : T`<3`}\end{aligned}`
        : T`\begin{aligned}&f=${P('f', S.f)}\text{ Hz}:\ n\approx${fmt(mm.n, 1)}\text{ at every distance}\\& d=${fmt(d, 0)}\text{ m}\ \Rightarrow\ n=${nRows}${nRows >= MIN_ROWS ? T`\ \checkmark` : T`<3`}\end{aligned}`,
      params: { f: pf },
      controls: <>{fChoice}{patChoice}</>,
      deep: [
        { say: 'Depth is time. A shot travels out and back at the speed of light, so the delay of its echo gives the distance.', tex: T`d=\frac{c\,t}{2}`, live: T`${fmt(d, 0)}\text{ m}\ \Longleftrightarrow\ t=${fmt((2e9 * d) / C_LIGHT, 0)}\text{ ns}` },
        { say: 'The next shot must wait for that echo. Listening out to 250 m allows this many shots a second, and no more. That is the budget N.', tex: T`N=\frac{c}{2\,d_{\max}}`, live: T`\frac{299{,}792{,}458}{2\cdot 250}\approx 600{,}000\ \text{shots/s}` },
        { say: 'From a pole of height h, the feet of a person d metres away sit at one angle below the horizon and the head, H higher, at another.', tex: T`\theta_{\text{feet}}=\arctan\frac{h}{d},\qquad \theta_{\text{head}}=\arctan\frac{h-H}{d}` },
        { say: 'The person spans the difference. Far away it shrinks like one over the distance.', tex: T`L(d)=\arctan\frac{H\,d}{d^{2}+h(h-H)}\ \approx\ \frac{H}{d}`, live: T`L=${deg(L)}^\circ\ \text{at}\ ${fmt(d, 0)}\text{ m}` },
        { say: 'Rows sit Δθ apart, so the count is the whole part of L/Δθ, or one more when the rows fall well.', tex: T`n\in\Big\{\Big\lfloor \frac{L}{\Delta\theta}\Big\rfloor,\ \Big\lfloor \frac{L}{\Delta\theta}\Big\rfloor+1\Big\}`, live: T`L/\Delta\theta=${fmt(L / rb, 2)}` },
        { say: 'A frame is a grid of Φ/Δθ by Θ/Δθ points, and f frames a second must fit in N points a second.', tex: T`f\,\frac{\Phi}{\Delta\theta}\,\frac{\Theta}{\Delta\theta}\le N\ \Longrightarrow\ \Delta\theta=\sqrt{\frac{f\,\Phi\Theta}{N}}`, live: T`\sqrt{${P('f', S.f)}\cdot 60^\circ\cdot 30^\circ/600{,}000}=${deg(rb)}^\circ` },
        { say: 'Three rows are certain while L is at least 3Δθ. That is the sure range; beyond it the walker flickers.', tex: T`d_{\text{sure}}\approx\frac{H}{3\,\Delta\theta}`, live: T`d_{\text{sure}}\approx ${fmt(WALKER_H / (3 * uniformRes(S.f)), 0)}\text{ m}` },
        { say: 'Even spacing wastes rows: near the pole a person holds dozens, far away too few. Give each angle a gap that is a fixed share of what a person spans there, and the count no longer depends on distance. The number of rows is unchanged.', tex: T`\Delta\theta(\theta)=\frac{L(\theta)}{k},\qquad k=\frac{\Theta/\Delta\theta}{\int d\theta/L(\theta)}`, live: T`n\approx${fmt(mm.n, 1)}\ \text{rows on a person, at }${P('f', S.f)}\text{ Hz}` },
      ],
    },
    {
      title: 'Predict, then correct',
      body: <p>Between detections, the filter moves the walker on at their last speed, and its doubt grows. Each detection pulls the guess back, harder when the doubt is large. The cobalt ring holds the walker 95% of the time.</p>,
      sym: T`\begin{aligned}&\hat x^-=F\hat x,\quad P^-=FPF^{\top}+Q\\& K=P^-H^{\top}\big(HP^-H^{\top}+R\big)^{-1}\end{aligned}`,
      figure: Pm,
      live: T`\begin{aligned}&q=${P('q', fmt(S.q, 2))},\ \sigma=${P('s', fmt(S.sz, 2))}\text{ m}\\&\Rightarrow K=${fmt(S.K, 2)},\ \text{error }${fmt(S.rms(), 2)}\text{ m}\end{aligned}`,
      params: { q: pq, s: ps },
      controls: <>
        <Param label="how erratic people are, q" value={S.q} min={0.05} max={3} step={0.05} onChange={pq.set} format={(v) => `${fmt(v, 2)} m²/s³`} />
        <Param label="noise of one detection, σ" value={S.sz} min={0.05} max={1} step={0.05} onChange={ps.set} format={(v) => `${fmt(v, 2)} m`} />
      </>,
      deep: [
        { say: 'The state is position and velocity. With nothing better to go on, a walker keeps their velocity for one frame of length Δt.', tex: T`x=\begin{pmatrix}p\\ v\end{pmatrix},\qquad F=\begin{pmatrix}I&\Delta t\,I\\ 0&I\end{pmatrix}` },
        { say: 'People do change pace. Treat their acceleration as white noise of strength q; over one frame it adds this much doubt.', tex: T`Q=q\begin{pmatrix}\tfrac{\Delta t^{3}}{3}I&\tfrac{\Delta t^{2}}{2}I\\[2pt] \tfrac{\Delta t^{2}}{2}I&\Delta t\,I\end{pmatrix}` },
        { say: 'Predict: push the estimate and its covariance through the model.', tex: T`\hat x^-=F\hat x,\qquad P^-=FPF^{\top}+Q` },
        { say: 'A detection is the position plus noise. More rows on the walker make a tighter cluster, so less noise.', tex: T`z=Hx+w,\quad H=\begin{pmatrix}I&0\end{pmatrix},\quad R=\tfrac{3}{n}\,\sigma^{2}I`, live: T`\sqrt{3/n}\;\sigma=${fmt(sNow, 2)}\text{ m}` },
        { say: 'The surprise is what the detection adds to the prediction, and S is how large a surprise is normal.', tex: T`y=z-H\hat x^-,\qquad S=HP^-H^{\top}+R` },
        { say: 'Take the gain that leaves the least doubt afterwards. In one dimension it is simply doubt over doubt plus noise.', tex: T`\begin{aligned}&K=P^-H^{\top}S^{-1}\\&\text{in one dimension: }K=\frac{P^-}{P^-+R}\end{aligned}`, live: T`K=${fmt(S.K, 2)}` },
        { say: 'Correct: move by the gain times the surprise, and shrink the doubt.', tex: T`\hat x=\hat x^-+Ky,\qquad P=(I-KH)P^-` },
      ],
    },
    {
      title: 'Behind the bus',
      body: <p>The bus blocks the rows, so no detection arrives and only the prediction runs. The ring widens until the walker steps out. A taller pole sends the top rows over the roof.</p>,
      sym: T`\begin{aligned}&\text{clear}\iff h-(h-z)\tfrac{d_b}{d}>h_{\text{bus}}\\& \text{unseen: }P^-_{k+1}=FP^-_kF^{\top}+Q\end{aligned}`,
      figure: Pm,
      live: T`\begin{aligned}&h=${P('h', fmt(S.h, 1))}\text{ m}:\ ${nRows - nSeen}\text{ of }${nRows}\text{ rows hidden}\\& \text{unseen }${fmt(S.lostFor, 1)}\text{ s},\ 2.45\sqrt{\lambda_1}=${E ? fmt(K95 * Math.sqrt(E.l1), 1) : T`\text{—}`}\text{ m}\end{aligned}`,
      params: { h: ph },
      controls: <Param label="pole height, h" value={S.h} min={3.5} max={12} step={0.5} onChange={ph.set} format={(v) => `${fmt(v, 1)} m`} />,
      deep: [
        { say: 'A ray from the sensor to a point at height z on the walker is a straight line. At ground distance s its height is', tex: T`y(s)=h-(h-z)\,\frac{s}{d}` },
        { say: 'It gets through if it is still above the roof where it leaves the far side of the bus, a distance d_b from the pole.', tex: T`h-(h-z)\,\frac{d_b}{d}>h_{\text{bus}}` },
        { say: 'Solved for z: only the part of the walker above this height can be hit. A taller pole lowers it.', tex: T`z>h-(h-h_{\text{bus}})\,\frac{d}{d_b}` },
        { say: 'With no detection the correction is skipped. After t seconds unseen the doubt in position has grown to', tex: T`P_{pp}(t)=P_{pp}+2t\,P_{pv}+t^{2}P_{vv}+\frac{q\,t^{3}}{3}`, live: T`t=${fmt(S.lostFor, 1)}\text{ s}` },
        { say: 'The ring is the region that holds a two-dimensional Gaussian with 95% chance. Its half-axes come from the eigenvalues of P.', tex: T`a_i=\sqrt{-2\ln 0.05}\,\sqrt{\lambda_i}=2.45\sqrt{\lambda_i}`, live: T`a_1=${E ? fmt(K95 * Math.sqrt(E.l1), 2) : '0'}\text{ m},\ a_2=${E ? fmt(K95 * Math.sqrt(E.l2), 2) : '0'}\text{ m}` },
      ],
    },
    {
      title: 'Aim the rows',
      body: <p>The filter tells the laser where to look. Inside the ring the rows tighten to 0.1°; the rest of the view gets fewer. Same points per second, and the walker stays seen far down the street.</p>,
      sym: T`\begin{aligned}&f\Big(\frac{\Phi\Theta-\omega}{\Delta\theta_b^{2}}+\frac{\omega}{\Delta\theta_r^{2}}\Big)\le N\\& \omega=\text{the ring, seen from the pole}\end{aligned}`,
      live: T`\begin{aligned}&f=${P('f', S.f)}\text{ Hz}:\ \Delta\theta_b=${deg(rb)}^\circ,\ \Delta\theta_r=0.10^\circ\\& n=${nRows},\ ${fmt(pps / 1000, 0)}\text{k of }600\text{k points/s}\end{aligned}`,
      params: { f: pf },
      controls: <>
        <Choice label="aim the rows" value={S.steer ? 1 : 0} options={[{ v: 0, t: 'uniform' }, { v: 1, t: 'at the ring' }]} onChange={(v) => { S.steer = !!v; force(); }} />
        {fChoice}
      </>,
      deep: [
        { say: 'Spend the points unevenly: rows Δθ_r apart inside a window of angular area ω, and Δθ_b apart everywhere else.', tex: T`f\Big(\frac{\Phi\Theta-\omega}{\Delta\theta_b^{2}}+\frac{\omega}{\Delta\theta_r^{2}}\Big)=N` },
        { say: 'Fix the window at 0.1° and solve for what the rest of the field is left with.', tex: T`\Delta\theta_b=\sqrt{\frac{\Phi\Theta-\omega}{N/f-\omega/\Delta\theta_r^{2}}}`, live: T`\Delta\theta_b=${deg(rb)}^\circ\quad(\text{uniform: }${deg(Math.sqrt((2 * AZ * (EL_BOT - EL_TOP)) / (600000 / S.f)))}^\circ)` },
        { say: 'The window is the ring as the pole sees it: its width across, times its depth, both in angle. a is the ring’s long half-axis.', tex: T`\omega\approx\frac{2a}{d}\Big(\arctan\frac{h}{d-a}-\arctan\frac{h-H}{d+a}\Big)`, live: roi ? T`\omega=${fmt((roi.az1 - roi.az0) / DEG, 1)}^\circ\times ${fmt((roi.el1 - roi.el0) / DEG, 1)}^\circ` : T`\omega=0\ \text{(uniform)}` },
        { say: 'Inside it the walker collects L/Δθ_r rows. The loop closes: more rows, less noise, a smaller ring, a smaller window.', tex: T`n\approx\frac{L}{\Delta\theta_r}`, live: T`n=${nRows}` },
      ],
    },
  ];

  const readouts: Readout[] = [
    { label: 'rows on the walker', value: `${nSeen} / ${MIN_ROWS}`, answer: spotted },
    { label: 'distance', value: `${fmt(d, 0)} m` },
    { label: step === 0 ? (even ? 'row spacing' : 'rows per person') : 'tracking error', value: step === 0 ? (even ? `${deg(rb)}°` : fmt(mm.n, 1)) : Number.isFinite(S.rms()) ? `${fmt(S.rms(), 2)} m` : '—' },
  ];

  // the close: how well the walker is being followed with the reader's set-up, and why
  const hist = acc.current.hist, share = hist.length > 30 ? Math.round((100 * hist.reduce((a, b) => a + b, 0)) / hist.length) : spotted ? 100 : 0;
  const dSure = WALKER_H / (3 * rb), dUni = WALKER_H / (3 * Math.sqrt((2 * AZ * (EL_BOT - EL_TOP)) / (600000 / S.f)));
  const err = S.rms(), ring = E ? 2 * K95 * Math.sqrt(E.l1) : 0;
  const hidden = S.bus && !spotted && nRows > nSeen, kept = !hidden && share >= 90;
  const flick = (set: () => void) => () => { set(); force(); };
  const far = even && d > dSure;
  const outcome: Outcome = {
    tone: kept ? 'good' : hidden ? 'bad' : 'mid',
    head: hidden ? 'The walker is behind the bus, out of sight.' : kept ? 'The sensor kept the walker in sight.' : 'The sensor keeps losing the walker.',
    chose: [
      { k: 'sweeps a second', v: `${S.f}`, param: pf },
      { k: 'pole height', v: `${fmt(S.h, 1)} m`, param: ph },
      { k: 'laser rows', v: '', opts: [{ t: 'spread evenly', on: !S.steer && !S.matched, pick: flick(() => { S.steer = false; S.matched = false; }) }, { t: 'matched to distance', on: !S.steer && S.matched, pick: flick(() => { S.steer = false; S.matched = true; }) }, { t: 'aimed at the walker', on: S.steer, pick: flick(() => { S.steer = true; }) }] },
      { k: 'bus in the way', v: '', opts: [{ t: 'yes', on: S.bus, pick: flick(() => { S.bus = true; }) }, { t: 'no', on: !S.bus, pick: flick(() => { S.bus = false; }) }] },
    ],
    trail: hidden ? [
      { fig: fmt(S.lostFor, 1), suffix: ' s', unit: 'with nothing seen', say: <>The bus blocks every laser row aimed at the walker.</> },
      { fig: fmt(ring, 1), suffix: ' m', unit: 'wide: where they could be', say: <>The sensor guesses from the walker's last speed. The longer it sees nothing, the wider the guess.</> },
      { fig: fmt(S.h, 1), suffix: ' m', unit: 'pole height', say: <>Too low to see over the bus.</> },
    ] : kept ? [
      !even ? { fig: fmt(mm.n, 1), unit: 'rows on a person, at any distance', say: <>The rows are packed closer toward the horizon, where a person looks smaller.</> }
      : { fig: deg(rb), suffix: '°', unit: 'between laser rows', say: <>The gap at <b>{S.f}</b> sweeps a second{S.steer ? <>. Around the walker, the rows are packed <b>0.1°</b> apart</> : null}.</> },
      { fig: nRows, unit: 'rows land on the walker', say: <>The walker is <b>{fmt(d, 0)} m</b> away. Three rows are enough to see them.</> },
      { fig: `${share}`, suffix: '%', unit: 'of the time, seen', share: share / 100, answer: true, say: step >= 1 && Number.isFinite(err)
        ? <>Over the last few seconds. The sensor's estimate was off by <b>{fmt(err, 2)} m</b> on average.</>
        : <>Over the last few seconds.</> },
      !even ? { fig: fmt(dUni, 0), suffix: ' m', unit: 'range if spread evenly', share: Math.min(1, dUni / 92), say: <>The same number of rows, spaced by distance, reaches the whole street.</> }
      : S.steer
        ? { fig: fmt(dUni, 0), suffix: ' m', unit: 'range without aiming', share: Math.min(1, dUni / 92), say: <>Aiming the rows at the walker lets the sensor see further at the same speed.</> }
        : { fig: fmt(dSure, 0), suffix: ' m', unit: 'reliable range', share: Math.min(1, dSure / 92), say: <>Up to here, three rows always fit on a person. Further out, the walker flickers.</> },
    ] : far ? [
      { fig: nRows, unit: 'rows land on the walker', say: <>Three are needed. At <b>{fmt(d, 0)} m</b> the rows are too far apart.</> },
      { fig: `${share}`, suffix: '%', unit: 'of the time, seen', share: share / 100, say: <>Over the last few seconds.</> },
      { fig: fmt(dSure, 0), suffix: ' m', unit: 'reliable range', share: Math.min(1, dSure / 92), say: <>At <b>{S.f}</b> sweeps a second, each sweep gets fewer laser points, so the rows are wider apart.</> },
    ] : [
      { fig: `${share}`, suffix: '%', unit: 'of the time, seen', share: share / 100, say: <>The walker was hidden part of the time{S.bus ? ', behind the bus' : ''}.</> },
      { fig: nRows, unit: 'rows land on the walker', say: <>At <b>{fmt(d, 0)} m</b>, the rows reach them again.</> },
    ],
    why: hidden ? <>When the walker reappears, the sensor already knows where to look.</>
      : kept ? <>The sensor fires a fixed number of laser points per second. Sweep faster and each sweep gets fewer. Here there are still enough.</>
      : far ? <>Sweeping faster means seeing less far. Here the walker is beyond the reliable range.</>
      : <>While the walker was hidden, the sensor kept guessing from their last speed. So it did not lose them.</>,
    next: hidden ? 'Raise the pole and the rows clear the bus.' : kept ? (S.steer || !even ? undefined : 'Drag the walker down the street to see it flicker. Then match the rows to distance.') : far ? 'Lower the sweeps, or match the rows to distance.' : undefined,
  };

  return (
    <Act id="track" n={4} title="Follow someone you can't see"
      lede="A lidar on a pole watches a street. It sees a person only where its laser rows land, and a bus can hide them. A filter keeps track of the person, then tells the laser where to look."
      steps={steps} step={step} setStep={setStep} scene={scene} sceneRef={sceneRef} free
      hint="drag on the street to move the walker" readouts={readouts} outcome={outcome}
      where="The same predict-and-correct loop guides aircraft and satellites, steadies phone cameras, follows hands in headsets, and lets a robot vacuum know where it is. Sensors that aim where the filter expects the target are how radars and lidars track many objects with one beam." />
  );
}

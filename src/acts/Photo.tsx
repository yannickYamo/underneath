/* Act 3. Peel a photo into weighted layers: the SVD, low-rank rebuilds, Eckart–Young.
   Scene: an exploded stack of dithered plates over the photo. The heavy layers float one by one,
   the rest of the kept layers share one plate, what is thrown away is set aside on the ground.
   Every number shown is computed from the photo on screen. */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useInView } from 'motion/react';
import { Act, P, type ParamDef, type Readout, type Step, type Outcome } from '../ui/Act';
import { Param } from '../ui/Param';
import { Box, IsoScene, Label, Plane, Wire } from '../iso/iso';
import { proj, toWorld, type P3 } from '../iso/space';
import { useEasedArray } from '../lib/anim';
import { ditherURL, token } from '../lib/dither';
import { fmt } from '../lib/num';
import { useSvgScale } from './rank/useSvgScale';
import { M as m, N as n, busiestPatch, readSmall, samplePixels } from './photo/sample';
import { breakEven, cost, energy, frob, frobDiff, rebuild, share, svdSteps, tail, type Layer } from './photo/svd';
import { Outer, Stairs } from './photo/figures';
import '../styles/photo.css';

const MN = m * n, PW = 4, PD = 3;   // plate: 4 × 3 world units
const Z0 = 1.3;                       // the first floating plate
const WHITE = 255;                    // the stored brightness of white; black is 0
const HEAVY = 3;                      // the first few layers, whose share of the energy step 2 quotes
const KEEP = 0.99;                    // the share of the energy the "choose k" derivation asks for
const T = String.raw;
const sub = (i: number) => String(i).split('').map((d) => '₀₁₂₃₄₅₆₇₈₉'[+d]).join('');
type Ink = 'ink' | 'accent';

/** A thin plate with a dithered picture on its top face. */
function Plate({ x = 0, y = 0, z, h, url, opacity = 1 }: { x?: number; y?: number; z: number; h: number; url: string; opacity?: number }) {
  return (
    <g opacity={opacity}>
      <Box x={x} y={y} z={z} w={PW} d={PD} h={h} tone="paper" />
      <Plane x={x} y={y} z={z + h}><image href={url} x={0} y={0} width={PW} height={PD} preserveAspectRatio="none" style={{ imageRendering: 'pixelated' }} /></Plane>
    </g>
  );
}

/** One floating plate of the stack: eases to its height, thickness and opacity; labelled by a leader to the right. */
function Slot({ z, h, op, url, label, reach, lw, fs, tone = 'ink' }: { z: number; h: number; op: number; url: string; label: string; reach: number; lw: number; fs: number; tone?: Ink }) {
  const [ez, eh, eo] = useEasedArray([z, h, op], 7);
  if (eo < 0.02) return null;
  const top = ez + eh;
  return (
    <g opacity={eo}>
      <Plate z={ez} h={eh} url={url} />
      {eo > 0.5 && <>
        <Wire pts={[[PW, 0, top], [PW + reach, -reach, top]]} width={0.8} />
        <Label at={[PW + reach + 0.12, -reach - 0.12, top]} tone={tone} size={fs * lw} dy={4 * lw}>{label}</Label>
      </>}
    </g>
  );
}

export default function Photo() {
  const [step, setStep] = useState(0);
  const [k, setK] = useState(4);
  const [li, setLi] = useState(2);                                   // the layer being looked at, 1-based
  const [pix, setPix] = useState<[number, number]>([32, 43]);        // the pixel being read, 0-based row and column
  const [zoom, setZoom] = useState<[number, number]>([30, 40]);
  const [pic, setPic] = useState<{ A: Float64Array; name: string } | null>(null);
  const [L, setL] = useState<Layer[] | null>(null);
  const [err, setErr] = useState('');
  const [, bump] = useState(0);
  const sceneRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const { s: px, w: sw } = useSvgScale(svgRef, `${L ? 1 : 0}${step}`);
  const narrow = sw < 560;

  /* ---- the picture and its decomposition, one Jacobi sweep per task once the act is near ---- */
  const near = useInView(sceneRef, { once: true, margin: '600px 0px' });
  const job = useRef(0);
  const load = useCallback((A: Float64Array, name: string) => {
    const id = ++job.current;
    setPic({ A, name }); setL(null); setErr('');
    const g = svdSteps(A, m, n);
    const tick = () => {
      if (id !== job.current) return;
      const r = g.next();
      if (r.done) setL(r.value); else setTimeout(tick, 0);
    };
    setTimeout(tick, 0);
  }, []);
  useEffect(() => { if (near && !pic) setTimeout(() => load(samplePixels(), 'the sample'), 0); }, [near, pic, load]);
  const A = pic?.A;
  useEffect(() => { if (A) { const z = busiestPatch(A, 6); setZoom(z); setPix([z[0] + 2, z[1] + 3]); } }, [A]);
  const r = L?.length ?? 0;

  const fromFile = async (f?: File | null) => {
    if (!f || !/^image\//.test(f.type)) return;
    try { const bmp = await createImageBitmap(f); load(readSmall(bmp, bmp.width, bmp.height), 'your photo'); setStep(3); }
    catch { setErr('that file could not be read as an image'); }
  };
  useEffect(() => {
    const el = sceneRef.current; if (!el) return;
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => { e.preventDefault(); fromFile(e.dataTransfer?.files[0]); };
    el.addEventListener('dragover', over); el.addEventListener('drop', drop);
    return () => { el.removeEventListener('dragover', over); el.removeEventListener('drop', drop); };
  });
  // the close-up's leader is placed in screen pixels, so measure once the svg has laid out
  useEffect(() => { const id = requestAnimationFrame(() => bump((x) => x + 1)); return () => cancelAnimationFrame(id); }, [step, L, sw]);

  /* ---- dithered pictures, cached ---- */
  const colours = useMemo(() => ({ ink: token('--dither-ink'), paper: token('--dither-paper'), accent: token('--cobalt-500') }), []);
  const cache = useRef(new Map<string, string>());
  useEffect(() => { cache.current.clear(); }, [pic]);
  const img = (key: string, make: () => ArrayLike<number>, ink: Ink = 'ink') => {
    const id = `${key}|${ink}`;
    let u = cache.current.get(id);
    if (!u) {
      const b = make(), amt = Float64Array.from({ length: MN }, (_, p) => 1 - Math.min(1, Math.max(0, b[p])));
      u = ditherURL(amt, n, m, colours[ink], colours.paper, 1);
      if (cache.current.size > 200) cache.current.clear();
      cache.current.set(id, u);
    }
    return u;
  };
  /** layers a..b−1 added, shown with signed √ contrast around mid-grey so the plaid shows */
  const signed = (X: ArrayLike<number>) => {
    let mx = 1e-12; for (let p = 0; p < MN; p++) mx = Math.max(mx, Math.abs(X[p]));
    return Float64Array.from({ length: MN }, (_, p) => { const x = X[p] / mx; return 0.5 + 0.5 * Math.sign(x) * Math.sqrt(Math.abs(x)); });
  };
  const range = (a: number, b: number) => {
    const R = new Float64Array(MN);
    for (let l = a; l < b; l++) { const { s, u, v } = L![l]; for (let i = 0; i < m; i++) { const su = s * u[i], o = i * n; for (let j = 0; j < n; j++) R[o + j] += su * v[j]; } }
    return R;
  };

  /* ---- the numbers ---- */
  const kk = Math.min(k, Math.max(1, r));
  const figs = useMemo(() => {
    if (!L || !A) return null;
    const nA = frob(A), Rk = rebuild(L, kk, m, n);
    return { nA, e1: energy(L, 1), e3: energy(L, HEAVY), eK: energy(L, kk), tailK: tail(L, kk), diffK: frobDiff(A, Rk), Rk };
  }, [L, A, kk]);
  const pct = (x: number, d = 1) => fmt(100 * x, d);

  /* ---- the scene ---- */
  const explode = step >= 1, kEff = step >= 2 ? kk : r; // step 2 shows every layer: the stack is the photo
  // step 2 keeps the layer being looked at on a plate of its own, in cobalt
  const ii = Math.min(li, Math.max(1, r));
  const split: number[][] = step === 1 && ii > 3 ? [[0, 1], [1, ii - 1], [ii - 1, ii], [ii, r]] : [[0, 1], [1, 2], [2, 3], [3, kEff]];
  const groups: [number, number][] = r ? split.filter(([a, b]) => a < Math.min(b, kEff)) as [number, number][] : [];
  const hotG = step === 1 ? groups.findIndex(([a, b]) => a === ii - 1 && b === ii) : -1;
  const reach = narrow ? 0.45 : 0.75, GAP = narrow ? 1.15 : 1.45, RY = PD + (narrow ? 1.0 : 1.5), fs = narrow ? 12 : 14;
  const labW = narrow ? 1.5 : 2.6; // room the leader labels need, in world units along the screen's x
  let scene: ReactNode = <div className="ph-wait">{pic ? 'taking the photo apart…' : 'the photo loads as you scroll here'}</div>;
  let lead: [number, number] | null = null;
  const BW = narrow ? 5 : 7, BH = narrow ? 4 : 5;
  const [zi, zj] = [Math.min(zoom[0], m - BH), Math.min(zoom[1], n - BW)];

  const movePix = (i: number, j: number) => {
    setPix([i, j]);
    setZoom([Math.max(0, Math.min(m - BH, i - 2)), Math.max(0, Math.min(n - BW, j - (narrow ? 2 : 3)))]);
  };
  const [pi, pj] = pix;

  if (A && L && figs) {
    const thick = (a: number, b: number) => { let e = 0; for (let l = a; l < b; l++) e += L[l].s ** 2; return Math.min(0.34, 0.05 + 0.3 * Math.sqrt(e) / L[0].s); };
    const slotLabel = ([a, b]: [number, number]) => b - a === 1 ? `σ${sub(a + 1)} ${fmt(L[a].s, 1)}` : narrow ? `σ${sub(a + 1)}…${sub(b)}` : `σ${sub(a + 1)}…σ${sub(b)} · ${b - a} layers`;
    const showRest = step === 3 && kk < r;
    const base = step >= 2
      ? { url: img(`R${kk}`, () => figs.Rk, 'accent'), label: narrow ? `A${sub(kk)}` : `A${sub(kk)} · rebuilt`, tone: 'accent' as const }
      : { url: img('A', () => A), label: narrow ? 'A' : `A · ${m} × ${n} pixels`, tone: 'ink' as const };
    const topZ = Z0 + 3 * GAP + 0.35;
    const fit: P3[] = step === 0 ? [
      [-0.35, -0.35, narrow ? 2.6 : 2.2], [PW + 0.35, PD + 0.35, -0.5], [-0.35, PD + 0.35, -0.5], [PW + reach + labW, -reach - labW, 0],
    ] : [
      [-0.35, -0.35, topZ + 0.3], [PW + 0.35, -0.35, -0.5], [-0.35, PD + 0.35, -0.5], [PW + 0.35, PD + 0.35, -0.5],
      [PW + reach + labW, -reach - labW, topZ], [PW + reach + labW, -reach - labW, 0],
      ...(step === 3 ? [[-0.35, RY + PD + 0.35, -0.5], [PW + 0.35, RY + PD + 0.35, -0.5], [PW + 0.3 + labW, RY - 0.3 - labW, 0]] as P3[] : []),
    ];
    const tap = (e: React.MouseEvent<SVGSVGElement>) => {
      if (step !== 0) return;
      const [wx, wy] = toWorld(e.currentTarget, e.clientX, e.clientY, 0.06);
      const j = Math.floor((wx / PW) * n), i = Math.floor((wy / PD) * m);
      if (i < 0 || j < 0 || i >= m || j >= n) return;
      movePix(i, j);
    };
    const rest = A.map((x, p) => x - figs.Rk[p]);
    const svg = (
      <IsoScene svgRef={svgRef} onClick={tap} style={{ cursor: step === 0 ? 'crosshair' : undefined }} fit={fit} bounds={{ x0: 0, x1: PW, y0: 0, y1: PD, z0: 0, z1: topZ }} pad={0.04}
        label="The photo as an exploded stack of layers: the heavy layers float above it, what is thrown away lies in front">
        {/* the set-aside plate: everything past k */}
        <g opacity={showRest ? 1 : 0} style={{ transition: 'opacity 400ms ease' }}>
          <Box x={-0.25} y={RY - 0.25} z={-0.4} w={PW + 0.5} d={PD + 0.5} h={0.4} tone="plinth" />
          {showRest && <Plate y={RY} z={0} h={0.05} url={img(`E${kk}`, () => signed(rest))} opacity={0.9} />}
          <Wire pts={[[0, PD + 0.25, -0.2], [0, RY - 0.25, -0.2]]} dashed />
          <Wire pts={[[PW, PD + 0.25, -0.2], [PW, RY - 0.25, -0.2]]} dashed />
          {showRest && <>
            <Wire pts={[[PW, RY, 0.05], [PW + 0.3, RY - 0.3, 0.05]]} width={0.8} />
            <Label at={[PW + 0.42, RY - 0.42, 0.05]} tone={step === 3 ? 'accent' : 'quiet'} size={lw(fs)} dy={lw(4)}>{narrow ? `A − A${sub(kk)}` : `A − A${sub(kk)} · set aside`}</Label>
          </>}
        </g>
        {/* the photo on its plinth */}
        <Box x={-0.25} y={-0.25} z={-0.45} w={PW + 0.5} d={PD + 0.5} h={0.45} tone="plinth" />
        <Plate z={0} h={0.06} url={base.url} />
        {step === 0 && <Plane z={0.06}><rect x={(zj / n) * PW} y={(zi / m) * PD} width={(BW / n) * PW} height={(BH / m) * PD} className="ph-box" /><rect x={(pj / n) * PW} y={(pi / m) * PD} width={PW / n} height={PD / m} className="ph-px" /></Plane>}
        <Wire pts={[[PW, 0, 0.06], [PW + reach, -reach, 0.06]]} width={0.8} />
        <Label at={[PW + reach + 0.12, -reach - 0.12, 0.06]} tone={base.tone} size={lw(fs)} dy={lw(4)}>{base.label}</Label>
        {/* corner leaders of the exploded stack */}
        {explode && groups.length > 0 && ([[0, 0], [PW, 0], [PW, PD], [0, PD]] as const).map(([x, y], c) => (
          <Wire key={c} pts={[[x, y, 0.06], [x, y, Z0 + (groups.length - 1) * GAP]]} dashed opacity={0.7} />
        ))}
        {[0, 1, 2, 3].map((g) => {
          const gr = groups[g], on = explode && !!gr;
          const [a, b] = gr ?? [g, g + 1];
          const hot = g === hotG;
          return <Slot key={g} z={on ? Z0 + g * GAP : 0.06} h={gr ? thick(a, Math.max(b, a + 1)) : 0.05} op={on ? 1 : 0} reach={reach} lw={px} fs={fs} tone={hot ? 'accent' : 'ink'}
            url={gr ? img(`G${a}-${b}`, () => signed(range(a, b)), hot ? 'accent' : 'ink') : img('A', () => A)} label={gr ? slotLabel(gr) : ''} />;
        })}
      </IsoScene>
    );
    // close-up of the numbers under the box, with a leader in the scene's own pixels
    const svgEl = svgRef.current, host = sceneRef.current;
    if (step === 0 && svgEl && host) {
      const mtx = svgEl.getScreenCTM(), hb = host.getBoundingClientRect();
      if (mtx) { const [X, Y] = proj(((zj + BW / 2) / n) * PW, ((zi + BH / 2) / m) * PD, 0.06); const q = new DOMPoint(X, Y).matrixTransform(mtx); lead = [q.x - hb.left, q.y - hb.top]; }
    }
    const hw = host?.clientWidth ?? 0;
    const cw = narrow ? 168 : 236, ch = narrow ? 104 : 128;
    const cx = hw - 14 - cw / 2, cy = 14 + ch;
    scene = (
      <>
        {svg}
        {step === 0 && lead && (
          <svg className="leader" aria-hidden="true">
            <polyline points={`${cx},${cy} ${lead[0]},${lead[1]}`} />
            <circle cx={lead[0]} cy={lead[1]} r={3} />
          </svg>
        )}
        {step === 0 && (
          <div className="callout ph-numbers" style={{ width: cw }} aria-live="polite">
            <div className="callout-h"><span>rows {zi + 1}–{zi + BH}</span><span>cols {zj + 1}–{zj + BW}</span></div>
            <div className="ph-grid" style={{ gridTemplateColumns: `repeat(${BW}, 1fr)` }}>
              {Array.from({ length: BH * BW }, (_, p) => { const i = zi + ((p / BW) | 0), j = zj + (p % BW), v = A[i * n + j]; return <span key={p} className={i === pi && j === pj ? 'at' : v > 0.5 ? 'hi' : undefined}>{Math.round(v * WHITE)}</span>; })}
            </div>
          </div>
        )}
      </>
    );
  }
  function lw(p: number) { return p * px; }

  /* ---- the steps ---- */
  const F = figs, f = fmt;
  const kParam = <Param label="layers kept, k" value={k} min={1} max={m} step={1} onChange={(v) => setK(Math.round(v))} format={(v) => `${Math.round(v)} of ${m} · ${pct(cost(Math.round(v), m, n) / MN)}% of the numbers`} />;
  // the numbers the reader can drag: the pixel being read, the layer being looked at, the layers kept
  const pRow: ParamDef = { label: 'row of the pixel', value: pi + 1, min: 1, max: m, step: 1, set: (v) => movePix(Math.round(v) - 1, pj) };
  const pCol: ParamDef = { label: 'column of the pixel', value: pj + 1, min: 1, max: n, step: 1, set: (v) => movePix(pi, Math.round(v) - 1) };
  const pI: ParamDef = { label: 'the layer looked at, i', value: ii, min: 1, max: Math.max(1, r), step: 1, set: (v) => setLi(Math.round(v)) };
  const pK: ParamDef = { label: 'layers kept, k', value: kk, min: 1, max: Math.max(1, r) || m, step: 1, set: (v) => setK(Math.round(v)) };
  const a = A ? A[pi * n + pj] : 0, a255 = Math.round(a * WHITE);
  const Li = L?.[ii - 1], si = Li?.s ?? 0, sNext = L?.[kk]?.s ?? 0;
  const jj = ii < r ? ii + 1 : Math.max(1, ii - 1), Lj = L?.[jj - 1];
  const dot = (x?: Float64Array, y?: Float64Array) => { let s = 0; if (x && y) for (let t = 0; t < x.length; t++) s += x[t] * y[t]; return s; };
  const atPixel = L ? L.reduce((s, l) => s + l.s * l.u[pi] * l.v[pj], 0) : 0;
  const sh = L ? share(L, ii - 1) : 0, upTo = L ? energy(L, ii) : 0;
  const pc = (x: number) => pct(x, x < 0.0995 ? 2 : 1);
  const oi = Math.max(0, Math.min(m - 4, pi - 1)), oj = Math.max(0, Math.min(n - 5, pj - 2));
  const one = m + n + 1, eK = F?.eK ?? 0, nA = F?.nA ?? 0;
  // the further derivations: numerical rank, the first layer's signs, power iteration, the k that keeps KEEP, the rounding floor
  const sAt = (i: number) => L?.[i - 1]?.s ?? 0;                     // σ_i, 1-based; 0 past the last layer
  const rankNum = L ? L.filter((l) => l.s > Math.max(m, n) * Number.EPSILON * L[0].s).length : 0;
  const sg1 = L ? Math.sign(L[0].u.reduce((s, x) => s + x, 0)) || 1 : 1;
  const min1 = L ? Math.min(...L[0].u.map((x) => x * sg1), ...L[0].v.map((x) => x * sg1)) : 0;
  const pow2 = L && sAt(1) > 0 ? (sAt(2) / sAt(1)) ** 2 : 0, perDigit = pow2 > 0 && pow2 < 1 ? Math.log(10) / -Math.log(pow2) : 0;
  const kKeep = L ? (() => { let j = 1; while (j < r && energy(L, j) < KEEP) j++; return j; })() : 0;
  const floor = Math.sqrt(MN) / (2 * WHITE), under = L ? L.filter((l) => l.s < floor).length : 0;
  const steps: Step[] = [
    { title: 'Read the photo as a table',
      body: <p>Each pixel stores one brightness, from 0 for black to {WHITE} for white. This photo has m = {m} rows and n = {n} columns of pixels, so it is a <b>matrix</b> A of {MN.toLocaleString('en')} numbers.</p>,
      sym: T`A\in\mathbb R^{m\times n},\quad mn\ \text{numbers}`,
      live: T`\begin{aligned}&\text{row }${P('row', pi + 1)},\ \text{column }${P('col', pj + 1)}:\ \text{brightness }${a255}\\&\text{one of }mn=${m}\cdot ${n}=${MN.toLocaleString('en')}\ \text{numbers}\end{aligned}`,
      params: { row: pRow, col: pCol },
      deep: [
        { say: <>Number the rows i from the top and the columns j from the left. The entry a<sub>ij</sub> is the brightness of the pixel in row i, column j.</>,
          tex: T`A=(a_{ij}),\quad 1\le i\le m,\ \ 1\le j\le n`, live: T`i=${P('row', pi + 1)},\ j=${P('col', pj + 1)}:\ \text{brightness }${a255}` },
        { say: `Divide every brightness by ${WHITE}, so each entry lies between 0 for black and 1 for white. Every number from here on uses this scale.`,
          tex: T`a_{ij}=\frac{\text{brightness}}{${WHITE}}\ \in[0,1]`, live: T`a_{ij}=${a255}/${WHITE}=${f(a, 3)}` },
        { say: 'A matrix is more than a table: it acts. Give it a vector x, a list of n numbers, and it returns m numbers, each one a row of A times x, entry by entry, added up.',
          tex: T`(Ax)_i=\sum_{j=1}^{n}a_{ij}\,x_j` },
        { say: <>Its transpose A<sup>⊤</sup> is the same table with rows and columns swapped. The next step multiplies the two.</>,
          tex: T`(A^{\top})_{ji}=a_{ij},\qquad A^{\top}\in\mathbb R^{n\times m}` },
        { say: 'The size of a table is one number, its Frobenius norm: square every entry, add them all, take the root. Its square is called the energy of the picture.',
          tex: T`\lVert A\rVert_F=\sqrt{\textstyle\sum_{i,j}a_{ij}^{2}}`, live: T`\lVert A\rVert_F=${f(nA, 2)}` },
        { say: 'Divide the energy by the number of pixels and take the root: that is the root-mean-square (RMS) brightness. So the Frobenius norm is the typical brightness, scaled by the root of the pixel count; every error below is measured on this scale.',
          tex: T`\lVert A\rVert_F=\sqrt{mn}\cdot\text{RMS},\qquad\text{RMS}=\sqrt{\tfrac{1}{mn}\textstyle\sum_{i,j}a_{ij}^{2}}`,
          live: F ? T`\text{RMS}=${f(nA, 2)}/\sqrt{${MN}}=${f(nA / Math.sqrt(MN), 3)}` : undefined },
        { say: 'So the photo is one matrix with m rows and n columns, and storing it plainly costs mn numbers. The steps that follow spend fewer.',
          tex: T`A\in\mathbb R^{m\times n},\qquad mn\ \text{numbers}`, live: T`${m}\times ${n}=${MN.toLocaleString('en')}\ \text{numbers}` },
        { say: 'How few depends on the rank r: the largest number of rows none of which is a mix of the others. Rows and columns give the same count, so r is at most the smaller side. In floating point, count the independent directions above rounding level (numerical rank).',
          tex: T`r=\operatorname{rank}A\ \le\ \min(m,n)`, live: L ? T`\min(${m},${n})=${Math.min(m, n)},\qquad\text{numerical rank }${rankNum}` : undefined },
        { say: <>An edge case shows what to hope for. A photo of one flat grey c has every row the same: rank one. The column of ones 𝟏 times the row of ones, times c, rebuilds it from m + n + 1 numbers.</>,
          tex: T`A=c\,\mathbf 1_m\mathbf 1_n^{\top}\ \Rightarrow\ \operatorname{rank}A=1,\quad m+n+1\ \text{numbers}`, live: T`${one}\ \text{instead of}\ ${MN.toLocaleString('en')}` },
        { say: 'The problem, stated exactly: among all tables B that can be stored in fewer numbers, find the one closest to A in the Frobenius norm. The rest of the act solves it for the family of tables of rank at most k, and proves that answer the best in that family.',
          tex: T`\min_{\operatorname{rank}B\le k}\ \lVert A-B\rVert_F,\qquad k\,(m+n+1)<mn` },
      ] },
    { title: 'Peel it into layers',
      body: <p>Any matrix splits into r layers, each a column u times a row v<sup>⊤</sup>, scaled by a <b>weight</b> σ, its singular value. The weights fall fast: the first {HEAVY} carry {F ? pct(F.e3) : '…'}% of the energy, the sum of the squared entries. The first alone carries {F ? pct(F.e1) : '…'}%, mostly the overall brightness.</p>,
      sym: T`A=\textstyle\sum_{i=1}^{r}\sigma_i\,u_iv_i^{\top}`,
      figure: Li ? <Outer layer={Li} i={ii} i0={oi} j0={oj} h={4} w={5} at={[pi - oi, pj - oj]} /> : undefined,
      live: L && F ? T`\begin{aligned}&i=${P('i', ii)}:\ \sigma_i=${f(si, 2)}\\&\tfrac{\sigma_i^2}{\sum_j\sigma_j^2}=${pc(sh)}\%\\&\text{layers 1 to }${ii}\text{ of }\min(m,n)=${r}\\&\Rightarrow ${pct(upTo)}\%\ \text{of the energy}\end{aligned}` : T`i=${P('i', ii)}`,
      params: { i: pI, row: pRow, col: pCol },
      deep: [
        { say: <>Multiply the photo by its own transpose. The product S is square, n by n, and symmetric: swapping its rows and columns changes nothing.</>,
          tex: T`S=A^{\top}A,\qquad S^{\top}=A^{\top}(A^{\top})^{\top}=S`, live: T`S\ \text{is}\ ${n}\times ${n}` },
        { say: <>For any vector x, the number x<sup>⊤</sup>Sx is the squared length of Ax, so it is never negative. A symmetric matrix with this property is called positive semi-definite.</>,
          tex: T`x^{\top}A^{\top}Ax=(Ax)^{\top}(Ax)=\lVert Ax\rVert^{2}\ \ge 0` },
        { say: <>The spectral theorem: a symmetric matrix has n directions v<sub>i</sub> that it only stretches, each of length one and all at right angles (orthonormal). The stretch λ<sub>i</sub> is an eigenvalue. Here λ<sub>i</sub> = ‖Av<sub>i</sub>‖² ≥ 0. The Kronecker delta δ<sub>ij</sub> is 1 if i = j, else 0.</>,
          tex: T`\begin{aligned}&A^{\top}A\,v_i=\lambda_i v_i,\qquad \lambda_1\ge\lambda_2\ge\dots\ge 0\\&v_i^{\top}v_j=\delta_{ij}\end{aligned}` },
        { say: <>Call the root of each eigenvalue the weight σ<sub>i</sub>, the singular value. For every weight above zero, send v<sub>i</sub> through the photo and scale the result back by σ<sub>i</sub>.</>,
          tex: T`\sigma_i=\sqrt{\lambda_i},\qquad u_i=\frac{A v_i}{\sigma_i}`, live: T`i=${P('i', ii)}:\ \lambda_i=${f(si * si, 2)},\ \ \sigma_i=${f(si, 2)}` },
        { say: <>The u<sub>i</sub> come out orthonormal as well. One line checks it, using the two facts of line 3.</>,
          tex: T`\begin{aligned}&u_i^{\top}u_j=\frac{v_i^{\top}A^{\top}A\,v_j}{\sigma_i\sigma_j}=\frac{\lambda_j\,v_i^{\top}v_j}{\sigma_i\sigma_j}\\&\phantom{u_i^{\top}u_j}=\delta_{ij}\end{aligned}`,
          live: Li && Lj ? T`u_{${ii}}^{\top}u_{${ii}}=${f(dot(Li.u, Li.u), 3)},\qquad u_{${ii}}^{\top}u_{${jj}}=${f(dot(Li.u, Lj.u), 3)}` : undefined },
        { say: <>Any x is the sum of its parts along the v<sub>i</sub>. Apply A to each part and use Av<sub>i</sub> = σ<sub>i</sub>u<sub>i</sub>; directions with weight zero drop out, leaving r layers, where r is the rank of A. This is the singular value decomposition (SVD).</>,
          tex: T`\begin{aligned}&Ax=\textstyle\sum_i A v_i\,(v_i^{\top}x)=\sum_i\sigma_i u_i\,(v_i^{\top}x)\\&\Longrightarrow\ A=\textstyle\sum_{i=1}^{r}\sigma_i\,u_i v_i^{\top}\end{aligned}`,
          live: T`\begin{aligned}&\text{at your pixel, row }${P('row', pi + 1)},\ \text{column }${P('col', pj + 1)}:\\&\textstyle\sum_i\sigma_i\,(u_i)_{\text{row}}(v_i)_{\text{col}}=${f(atPixel, 3)}=a_{ij}\end{aligned}` },
        { say: <>The squared entries of A add up to the diagonal of A<sup>⊤</sup>A, and the diagonal of a symmetric matrix adds up to its eigenvalues. So the energy of the photo is shared out among the layers.</>,
          tex: T`\lVert A\rVert_F^{2}=\operatorname{tr}(A^{\top}A)=\textstyle\sum_i\lambda_i=\sum_i\sigma_i^{2}`,
          live: T`\lVert A\rVert_F^{2}=${f(nA * nA, 1)},\quad \sigma_{${ii}}^{2}=${f(si * si, 2)}\ \ (${pc(sh)}\%)` },
        { say: <>How unique is it? The weights always are: they are the roots of the eigenvalues of A<sup>⊤</sup>A. When a weight σ<sub>i</sub> is above zero and differs from every other weight, its layer is fixed too, and its pair (u<sub>i</sub>, v<sub>i</sub>) only up to flipping both signs at once. Equal weights fix only the plane their directions span.</>,
          tex: T`\sigma_i\ne\sigma_j\ (j\ne i),\ \sigma_i>0\ \Rightarrow\ (u_i,v_i)\ \text{unique up to}\ (-u_i,-v_i)`,
          live: L && ii < r ? T`\sigma_{${ii}}-\sigma_{${ii + 1}}=${f(si - sAt(ii + 1), 3)}` : undefined },
        { say: <>The same weights come from the other side: AA<sup>⊤</sup>u<sub>i</sub> = σ<sub>i</sub>²u<sub>i</sub>. The smaller of the two square matrices is the cheaper one, so this page works on the m rows: one-sided Jacobi rotates pairs of rows until all are at right angles. A full SVD costs on the order of mn·min(m, n) operations.</>,
          tex: T`AA^{\top}u_i=\sigma_i^{2}u_i,\qquad\text{cost}\sim mn\,\min(m,n)`,
          live: T`\begin{aligned}&\tbinom{m}{2}=${(m * (m - 1)) / 2}\ \text{row pairs per sweep}\\&mn\min(m,n)\approx${f(MN * Math.min(m, n) / 1e6, 2)}\cdot10^{6}\end{aligned}` },
        { say: <>To get only the heaviest layer, use power iteration: multiply any start vector by A<sup>⊤</sup>A again and again, rescaling each time. The part along v<sub>2</sub> shrinks, relative to v<sub>1</sub>, by (σ<sub>2</sub>/σ<sub>1</sub>)² a round, so a big first gap means fast convergence.</>,
          tex: T`x\leftarrow\frac{A^{\top}Ax}{\lVert A^{\top}Ax\rVert}\ \to\ \pm v_1,\qquad\text{error}\times\Big(\frac{\sigma_2}{\sigma_1}\Big)^{2}\ \text{per round}`,
          live: L && pow2 > 0 ? T`(\sigma_2/\sigma_1)^2=${f(pow2, 3)}:\ \ ${f(perDigit, 1)}\ \text{rounds per decimal digit}` : undefined },
        { say: <>Why the first layer is the overall brightness: A has no negative entries, so neither has A<sup>⊤</sup>A. The Perron–Frobenius theorem then gives the heaviest direction with no negative entries (when σ<sub>1</sub> is not repeated), and so does u<sub>1</sub> = Av<sub>1</sub>/σ<sub>1</sub>. Layer one is a picture with no negative entries; the later layers add and subtract detail around it.</>,
          tex: T`a_{ij}\ge 0\ \Rightarrow\ v_1\ge 0,\ \ u_1\ge 0\ \ (\text{up to one common sign})`,
          live: L && min1 > -1e-9 ? T`\text{smallest entry of }u_1,v_1:\ ${f(Math.max(0, min1), 3)}\ \ge 0` : undefined },
      ] },
    { title: 'Keep the heavy layers',
      body: <p>Each layer costs a column, a row and a weight: {m} + {n} + 1 = {one} numbers. Keep the first k layers, and the <b>rebuilt</b> photo A<sub>k</sub> sharpens as layers come back.</p>,
      sym: T`\begin{aligned}&A_k=\textstyle\sum_{i\le k}\sigma_i\,u_iv_i^{\top}\\&\text{cost}=k(m+n+1)\end{aligned}`,
      figure: L && F ? <Stairs L={L} k={kk} setK={setK} note={`first ${kk} of ${r} weights kept · ${pct(eK)}% of the energy Σσ²`} /> : undefined,
      live: T`\begin{aligned}&${P('k', kk)}(${m}+${n}+1)=${cost(kk, m, n).toLocaleString('en')}\\&=${pct(cost(kk, m, n) / MN)}\%\ \text{of}\ mn,\ \ ${pct(eK)}\%\ \text{of}\ \textstyle\sum\sigma_i^2\end{aligned}`,
      params: { k: pK },
      controls: kParam,
      deep: [
        { say: <>One layer is a column times a row: its entry in row p, column q is the weight times the p-th number of u<sub>i</sub> times the q-th number of v<sub>i</sub>. Every row is a multiple of the same row. That is what rank one means.</>,
          tex: T`\big(\sigma_i\,u_i v_i^{\top}\big)_{pq}=\sigma_i\,(u_i)_p\,(v_i)_q` },
        { say: 'So a layer never needs its full table. Store the column, the row and the weight.',
          tex: T`m+n+1\ \text{numbers per layer}`, live: T`${m}+${n}+1=${one}` },
        { say: <>Keep the first k layers and drop the rest. The sum A<sub>k</sub> has rank at most k: each of its rows is a mix of the same k rows.</>,
          tex: T`A_k=\sum_{i=1}^{k}\sigma_i\,u_i v_i^{\top}` },
        { say: 'Multiply two tables entry by entry and add: that is their Frobenius inner product ⟨X, Y⟩. Between two different layers it is zero, so layers are at right angles and their squared sizes add, as in Pythagoras.',
          tex: T`\begin{aligned}&\langle u_i v_i^{\top},\,u_j v_j^{\top}\rangle=(u_i^{\top}u_j)(v_i^{\top}v_j)=\delta_{ij}\\&\Longrightarrow\ \lVert A_k\rVert_F^{2}=\textstyle\sum_{i\le k}\sigma_i^{2}\end{aligned}` },
        { say: 'Divide by the energy of the whole photo to get the share that k layers keep.',
          tex: T`\frac{\lVert A_k\rVert_F^{2}}{\lVert A\rVert_F^{2}}=\frac{\sum_{i\le k}\sigma_i^{2}}{\sum_{i}\sigma_i^{2}}`, live: T`k=${P('k', kk)}:\quad ${pct(eK, 2)}\%\ \text{of the energy}` },
        { say: 'The price of that share is k(m + n + 1) numbers instead of mn. Their ratio is the compression ratio.',
          tex: T`\frac{k\,(m+n+1)}{mn}`, live: T`\frac{${P('k', kk)}\cdot ${one}}{${MN.toLocaleString('en')}}=${pct(cost(kk, m, n) / MN)}\%` },
        { say: 'Layers only save space while that ratio is below one. Past this k the plain table is cheaper.',
          tex: T`k<\frac{mn}{m+n+1}`, live: T`k<${f(breakEven(m, n), 1)}` },
        { say: <>The edge case: keep every layer and the rebuild is exact, but r layers cost more than the photo whenever r is past the break-even k. Compression only pays because the weights fall fast.</>,
          tex: T`A_r=A,\qquad r\,(m+n+1)\ \text{vs}\ mn`,
          live: L ? T`${r}\cdot${one}=${cost(r, m, n).toLocaleString('en')}=${pct(cost(r, m, n) / MN)}\%\ \text{of}\ mn` : undefined },
        { say: <>Another way to see A<sub>k</sub>: project every column of A onto the span of u<sub>1</sub>, …, u<sub>k</sub>, the k heaviest column directions. U<sub>k</sub> holds those columns and V<sub>k</sub> the matching v<sub>i</sub>; the same holds for the rows.</>,
          tex: T`A_k=U_kU_k^{\top}A=A\,V_kV_k^{\top}` },
        { say: <>Even m + n + 1 is generous. Each u<sub>i</sub> and v<sub>i</sub> has length one and is at right angles to the others, which removes numbers: all rank-k tables together form a smooth surface (a manifold) of dimension k(m + n − k): that many numbers suffice, and no smooth description uses fewer.</>,
          tex: T`\dim\{B:\ \operatorname{rank}B=k\}=k\,(m+n-k)\ <\ k\,(m+n+1)`,
          live: T`k=${P('k', kk)}:\ \ ${(kk * (m + n - kk)).toLocaleString('en')}\ \text{vs}\ ${cost(kk, m, n).toLocaleString('en')}` },
        { say: <>What this means for your k: if you want to keep a share of the energy, say {fmt(100 * KEEP, 0)}%, the smallest k that does it is read off the sorted weights.</>,
          tex: T`k_{\min}=\min\Big\{k:\ \frac{\sum_{i\le k}\sigma_i^{2}}{\sum_i\sigma_i^{2}}\ge ${fmt(100 * KEEP, 0)}\%\Big\}`,
          live: L ? T`k_{\min}=${kKeep}:\ \ ${pct(energy(L, kKeep), 2)}\%,\ \ ${pct(cost(kKeep, m, n) / MN)}\%\ \text{of}\ mn` : undefined },
      ] },
    { title: 'Prove nothing comes closer',
      body: <p>The plate set aside is the error A − A<sub>k</sub>. Its size, squared, is exactly the sum of the squared weights you threw away, and <b>no other</b> picture built from k layers is closer. Drop in a photo of yours; it never leaves this page.</p>,
      sym: T`\begin{aligned}&\min_{\operatorname{rank}B\le k}\lVert A-B\rVert_F\\&=\lVert A-A_k\rVert_F=\sqrt{\textstyle\sum_{i>k}\sigma_i^2}\end{aligned}`,
      figure: L && F ? <Stairs L={L} k={kk} setK={setK} drop note={`thrown away: ${r - kk} weights · √Σσ² = ${f(F.tailK, 3)}`} /> : undefined,
      live: F ? T`\begin{aligned}&k=${P('k', kk)}:\ \lVert A-A_k\rVert_F=${f(F.diffK, 3)}\\&\sqrt{\textstyle\sum_{i>k}\sigma_i^2}=${f(F.tailK, 3)}\end{aligned}` : T`k=${P('k', kk)}`,
      params: { k: pK },
      controls: (
        <>
          {kParam}
          <div className="ph-btns">
            <button type="button" className="btn" onClick={() => fileRef.current?.click()}>Use your own photo</button>
            {pic && pic.name !== 'the sample' && <button type="button" className="btn" onClick={() => load(samplePixels(), 'the sample')}>Back to the sample</button>}
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => fromFile(e.target.files?.[0])} aria-label="Choose a photo" />
          </div>
        </>
      ),
      deep: [
        { say: 'What the rebuilt photo misses is the sum of the dropped layers. Layers are at right angles, so its squared size is the sum of their squared weights.',
          tex: T`\begin{aligned}&A-A_k=\textstyle\sum_{i>k}\sigma_i\,u_i v_i^{\top}\\&\lVert A-A_k\rVert_F^{2}=\textstyle\sum_{i>k}\sigma_i^{2}\end{aligned}`,
          live: F ? T`k=${P('k', kk)}:\ \ \sqrt{\textstyle\sum_{i>k}\sigma_i^{2}}=${f(F.tailK, 3)}` : undefined },
        { say: 'A second way to measure a matrix is its largest stretch of a unit vector, the spectral norm. For the error it is the first weight dropped.',
          tex: T`\begin{aligned}&\lVert X\rVert_2=\max_{\lVert x\rVert=1}\lVert Xx\rVert\\&\lVert A-A_k\rVert_2=\sigma_{k+1}\end{aligned}`, live: T`k=${P('k', kk)}:\ \ \sigma_{${kk + 1}}=${f(sNext, 3)}` },
        { say: 'Now take any rival B of rank at most k: every row of B is a mix of the same k rows. Then B sends at least n − k independent directions to zero. They form its null space (the rank–nullity theorem).',
          tex: T`\dim\{x:\ Bx=0\}\ \ge\ n-k`, live: T`${n}-${kk}=${n - kk}` },
        { say: <>The first k + 1 directions v<sub>i</sub> span k + 1 dimensions. Together that is more than n, so the two spaces share a unit vector w.</>,
          tex: T`\begin{aligned}&(n-k)+(k+1)>n\\&w=\textstyle\sum_{i\le k+1}c_i v_i,\quad \sum c_i^{2}=1,\quad Bw=0\end{aligned}` },
        { say: <>On w the rival does nothing, so the whole of Aw is error. And A stretches every such w by at least σ<sub>k+1</sub>. So no rank-k matrix is closer than A<sub>k</sub> in the spectral norm.</>,
          tex: T`\begin{aligned}&\lVert (A-B)w\rVert^{2}=\lVert Aw\rVert^{2}\\&=\textstyle\sum_{i\le k+1}\sigma_i^{2}c_i^{2}\ \ge\ \sigma_{k+1}^{2}\end{aligned}` },
        { say: <>The Frobenius version follows from the same idea. Run the argument once per weight (Weyl's inequality): the i-th weight of A − B is at least σ<sub>k+i</sub>. Square and add, and the least possible error is the one A<sub>k</sub> already has. This is the Eckart–Young theorem.</>,
          tex: T`\min_{\operatorname{rank}B\le k}\lVert A-B\rVert_F=\sqrt{\textstyle\sum_{i>k}\sigma_i^{2}}`,
          live: F ? T`\lVert A-A_{${kk}}\rVert_F=${f(F.diffK, 3)}=${pct(F.diffK / Math.max(nA, 1e-12))}\%\ \text{of}\ \lVert A\rVert_F` : undefined },
        { say: <>Weyl’s inequality, the step used above, in full: the weights of a sum are bounded by the weights of its parts, with indices adding. Put X = A − B and Y = B; a rank-k B has σ<sub>k+1</sub>(B) = 0, so every weight of the error is at least a dropped weight of A.</>,
          tex: T`\begin{aligned}&\sigma_{i+j-1}(X+Y)\le\sigma_i(X)+\sigma_j(Y)\\&j=k+1:\ \ \sigma_{i+k}(A)\le\sigma_i(A-B)\end{aligned}` },
        { say: <>Is A<sub>k</sub> the only best answer? In the Frobenius norm, yes when the last weight kept is larger than the first weight dropped; if they tie above zero, any choice among the tied layers does equally well. In the spectral norm it is not unique once σ<sub>k+1</sub> &gt; 0: shrinking each kept weight by up to σ<sub>k+1</sub> leaves the error at σ<sub>k+1</sub>.</>,
          tex: T`\sigma_k>\sigma_{k+1}\ \Rightarrow\ A_k\ \text{is the unique minimiser in}\ \lVert\cdot\rVert_F`,
          live: L && kk < r ? T`\sigma_{${kk}}-\sigma_{${kk + 1}}=${f(sAt(kk) - sAt(kk + 1), 4)}` : undefined },
        { say: <>Error bounds in one line. Relative to the photo, the Frobenius error is the root of the share of energy dropped. It lies between the first dropped weight and √(r − k) times it, since every dropped weight is at most σ<sub>k+1</sub>.</>,
          tex: T`\begin{aligned}&\frac{\lVert A-A_k\rVert_F}{\lVert A\rVert_F}=\sqrt{1-\frac{\sum_{i\le k}\sigma_i^2}{\sum_i\sigma_i^2}}\\&\sigma_{k+1}\le\lVert A-A_k\rVert_F\le\sqrt{r-k}\,\sigma_{k+1}\end{aligned}`,
          live: F && kk < r ? T`\begin{aligned}&\sqrt{1-${f(eK, 4)}}=${pct(Math.sqrt(Math.max(0, 1 - eK)))}\%\\&${f(sNext, 3)}\le${f(F.tailK, 3)}\le${f(Math.sqrt(r - kk) * sNext, 3)}\end{aligned}` : undefined },
        { say: <>What it means for your photo: storing each brightness as a whole step out of {WHITE} moves every entry by at most half a step, so the rounding error E has size at most √(mn)/(2·{WHITE}). By Weyl again, no weight moves by more than that. Layers lighter than this floor are no larger than rounding itself, so they are the first to cut.</>,
          tex: T`|\sigma_i(A+E)-\sigma_i(A)|\le\lVert E\rVert_2\le\lVert E\rVert_F\le\frac{\sqrt{mn}}{2\cdot ${WHITE}}`,
          live: L ? T`\text{floor }${f(floor, 3)}:\ \ ${under}\ \text{of}\ ${r}\ \text{weights lie below it}` : undefined },
      ] },
  ];

  const hint = err || ['tap the photo to read its numbers', 'drag i · the cobalt plate is layer i', 'drag k · the rebuilt photo sits at the bottom', 'drop a photo on the scene'][step];
  const readouts: Readout[] = F ? [
    { label: 'layers kept', value: `${kk} of ${r}` },
    { label: 'numbers stored', value: (100 * cost(kk, m, n)) / MN, digits: 1, suffix: '%', answer: step >= 2 && cost(kk, m, n) < MN },
    { label: 'error, of ‖A‖', value: (100 * F.tailK) / Math.max(F.nA, 1e-12), digits: 1, suffix: '%' },
  ] : [];

  // the close: how much smaller the reader's photo became, and what it cost
  const one1 = m + n + 1, stored = kk * one1, ratio = stored / MN, lost = F ? F.tailK / Math.max(F.nA, 1e-12) : 0;
  const outcome: Outcome | undefined = !F ? undefined : {
    tone: ratio >= 1 ? 'bad' : lost <= 0.1 ? 'good' : 'mid',
    head: ratio >= 1 ? `At ${kk} layers the photo is no smaller than before.`
      : lost <= 0.1 ? `The photo is now stored in ${fmt(1 / ratio, 1)} times fewer numbers, and still reads.`
      : `${fmt(1 / ratio, 1)} times less space, but the detail is gone.`,
    chose: [
      { k: 'photo', v: `${pic && pic.name !== 'the sample' ? 'your own' : 'the sample'}, ${m} × ${n} pixels` },
      { k: 'layers kept', v: `${kk} of ${r}`, param: pK },
    ],
    trail: [
      { fig: MN, unit: 'numbers in the photo', say: <>Each of the {m} × {n} pixels stores one brightness.</> },
      { fig: stored, unit: 'numbers stored', share: Math.min(1, ratio), say: <>You keep <b>{kk}</b> {kk === 1 ? 'layer' : 'layers'} of {one1} numbers each. That is <b>{fmt(100 * ratio, 1)}%</b> of the original count of numbers.</> },
      ...(ratio >= 1 ? [
        { fig: Math.floor(MN / one1), unit: 'layers is the limit', say: <>Beyond this, the layers take more space than the photo itself.</> },
      ] : [
        { fig: 1 / ratio, digits: 1, suffix: '×', unit: 'fewer numbers', answer: true, say: <>That is the same photo, rebuilt from {kk === 1 ? 'that one layer' : `those ${kk} layers`}.</> },
        { fig: 100 * lost, digits: 1, suffix: '%', unit: 'error, of ‖A‖', share: lost,
          say: <>{lost <= 0.03 ? 'It is hard to tell from the original.' : lost <= 0.1 ? 'Edges are a little soft. Everything is still recognisable.' : 'Big shapes survive. Fine detail does not.'}</> },
      ]),
    ],
    why: ratio >= 1 ? <>Every layer costs {one1} numbers. Keep too many and you store more than the photo itself.</>
      : <>The first layers hold the big shapes. Later ones only add fine detail. So a few layers are enough.</>,
    next: ratio >= 1 ? 'Remove layers to save space again.' : lost > 0.1 ? 'Add a few layers to bring the detail back.' : 'Remove layers until the photo stops being readable.',
  };

  return (
    <Act id="photo" n={3} title="Shrink a photo to a tenth"
      lede="A photo can shrink to a tenth of its size and still look like the same photo. Here is one way to do it, and a proof that it is the best of its kind."
      flow="A photo is just a matrix of brightness values, and each row looks a lot like the next. The singular value decomposition splits that matrix into layers. Each layer is a column times a row, with a weight for how much of the picture it carries. Keep the few heaviest and bin the rest. And you can’t do better: no other set of that many layers gets closer."
      steps={steps} step={step} setStep={setStep} scene={scene} hint={hint} sceneRef={sceneRef} readouts={readouts} outcome={outcome}
      where="Recommenders guess taste from the few heavy layers of a who-liked-what table, search finds topics in words by documents, LoRA tunes a language model through a low-rank update, and cutting the light layers strips noise." />
  );
}

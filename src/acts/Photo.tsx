/* Act 3. Peel a photo into weighted layers: the SVD, low-rank rebuilds, Eckart–Young.
   Scene: an exploded stack of dithered plates over the photo. The heavy layers float one by one,
   the rest of the kept layers share one plate, what is thrown away is set aside on the ground.
   Every number shown is computed from the photo on screen. */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useInView } from 'motion/react';
import { Act, P, type ParamDef, type Readout, type Step, type Outcome } from '../ui/Act';
import { Param } from '../ui/Param';
import { Box, IsoScene, Label, Plane, Wire, proj, toWorld, type P3 } from '../iso/iso';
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
    return { nA, e1: energy(L, 1), e3: energy(L, 3), eK: energy(L, kk), tailK: tail(L, kk), diffK: frobDiff(A, Rk), Rk };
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
      : { url: img('A', () => A), label: narrow ? 'A' : `A · ${m} × ${n}`, tone: 'ink' as const };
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
              {Array.from({ length: BH * BW }, (_, p) => { const i = zi + ((p / BW) | 0), j = zj + (p % BW), v = A[i * n + j]; return <span key={p} className={i === pi && j === pj ? 'at' : v > 0.5 ? 'hi' : undefined}>{Math.round(v * 255)}</span>; })}
            </div>
          </div>
        )}
      </>
    );
  }
  function lw(p: number) { return p * px; }

  /* ---- the steps ---- */
  const F = figs, f = fmt;
  const kParam = <Param label="layers kept, k" value={k} min={1} max={m} step={1} onChange={(v) => setK(Math.round(v))} format={(v) => `${Math.round(v)} of ${m}`} />;
  // the numbers the reader can drag: the pixel being read, the layer being looked at, the layers kept
  const pRow: ParamDef = { label: 'row of the pixel', value: pi + 1, min: 1, max: m, step: 1, set: (v) => movePix(Math.round(v) - 1, pj) };
  const pCol: ParamDef = { label: 'column of the pixel', value: pj + 1, min: 1, max: n, step: 1, set: (v) => movePix(pi, Math.round(v) - 1) };
  const pI: ParamDef = { label: 'the layer looked at, i', value: ii, min: 1, max: Math.max(1, r), step: 1, set: (v) => setLi(Math.round(v)) };
  const pK: ParamDef = { label: 'layers kept, k', value: kk, min: 1, max: Math.max(1, r) || m, step: 1, set: (v) => setK(Math.round(v)) };
  const a = A ? A[pi * n + pj] : 0, a255 = Math.round(a * 255);
  const Li = L?.[ii - 1], si = Li?.s ?? 0, sNext = L?.[kk]?.s ?? 0;
  const jj = ii < r ? ii + 1 : Math.max(1, ii - 1), Lj = L?.[jj - 1];
  const dot = (x?: Float64Array, y?: Float64Array) => { let s = 0; if (x && y) for (let t = 0; t < x.length; t++) s += x[t] * y[t]; return s; };
  const atPixel = L ? L.reduce((s, l) => s + l.s * l.u[pi] * l.v[pj], 0) : 0;
  const sh = L ? share(L, ii - 1) : 0, upTo = L ? energy(L, ii) : 0;
  const pc = (x: number) => pct(x, x < 0.0995 ? 2 : 1);
  const oi = Math.max(0, Math.min(m - 4, pi - 1)), oj = Math.max(0, Math.min(n - 5, pj - 2));
  const one = m + n + 1, eK = F?.eK ?? 0, nA = F?.nA ?? 0;
  const steps: Step[] = [
    { title: 'A photo is a table',
      body: <p>Each pixel is one brightness: 0 for black, 255 for white. This photo is {m} rows of {n}, a <b>matrix</b> of {MN.toLocaleString('en')} numbers.</p>,
      sym: T`A\in\mathbb R^{m\times n},\quad mn\ \text{numbers}`,
      live: T`\begin{aligned}&\text{row }${P('row', pi + 1)},\ \text{column }${P('col', pj + 1)}:\ \text{brightness }${a255}\\&\text{one of }mn=${m}\cdot ${n}=${MN.toLocaleString('en')}\ \text{numbers}\end{aligned}`,
      params: { row: pRow, col: pCol },
      deep: [
        { say: <>Number the rows i from the top and the columns j from the left. The entry a<sub>ij</sub> is the brightness of the pixel in row i, column j.</>,
          tex: T`A=(a_{ij}),\quad 1\le i\le m,\ \ 1\le j\le n`, live: T`i=${P('row', pi + 1)},\ j=${P('col', pj + 1)}:\ \text{brightness }${a255}` },
        { say: 'Divide every brightness by 255, so each entry lies between 0 for black and 1 for white. Every number from here on uses this scale.',
          tex: T`a_{ij}=\frac{\text{brightness}}{255}\ \in[0,1]`, live: T`a_{ij}=${a255}/255=${f(a, 3)}` },
        { say: 'A matrix is more than a table: it acts. Give it a list x of n numbers and it returns m numbers, each one a row of A times x, entry by entry, added up.',
          tex: T`(Ax)_i=\sum_{j=1}^{n}a_{ij}\,x_j` },
        { say: <>Its transpose A<sup>⊤</sup> is the same table with rows and columns swapped. The next step multiplies the two.</>,
          tex: T`(A^{\top})_{ji}=a_{ij},\qquad A^{\top}\in\mathbb R^{n\times m}` },
        { say: 'The size of a table is one number, its Frobenius norm: square every entry, add them all, take the root. Its square is called the energy of the picture.',
          tex: T`\lVert A\rVert_F=\sqrt{\textstyle\sum_{i,j}a_{ij}^{2}}`, live: T`\lVert A\rVert_F=${f(nA, 2)}` },
        { say: 'So the photo is one matrix with m rows and n columns, and storing it plainly costs mn numbers. The steps that follow spend fewer.',
          tex: T`A\in\mathbb R^{m\times n},\qquad mn\ \text{numbers}`, live: T`${m}\times ${n}=${MN.toLocaleString('en')}\ \text{numbers}` },
      ] },
    { title: 'Peel it into layers',
      body: <p>Any matrix splits into layers. Each is a column times a row, scaled by a <b>weight</b> σ. The weights fall fast: the top three carry {F ? pct(F.e3) : '…'}% of the picture, and {F ? pct(F.e1) : '…'}% is the first alone, which is mostly its overall brightness.</p>,
      sym: T`A=\textstyle\sum_{i=1}^{r}\sigma_i\,u_iv_i^{\top}`,
      figure: Li ? <Outer layer={Li} i={ii} i0={oi} j0={oj} h={4} w={5} at={[pi - oi, pj - oj]} /> : undefined,
      live: L && F ? T`\begin{aligned}&i=${P('i', ii)}:\ \sigma_i=${f(si, 2)},\ \ \tfrac{\sigma_i^2}{\sum_j\sigma_j^2}=${pc(sh)}\%\\&\text{up to layer }${ii}:\ ${pct(upTo)}\%\ \text{of the picture}\end{aligned}` : T`i=${P('i', ii)}`,
      params: { i: pI, row: pRow, col: pCol },
      deep: [
        { say: <>Multiply the photo by its own transpose. The product S is square, n by n, and symmetric: swapping its rows and columns changes nothing.</>,
          tex: T`S=A^{\top}A,\qquad S^{\top}=A^{\top}(A^{\top})^{\top}=S`, live: T`S\ \text{is}\ ${n}\times ${n}` },
        { say: <>For any list x, the number x<sup>⊤</sup>Sx is the squared length of Ax, so it is never negative. A symmetric matrix with this property is called positive semi-definite.</>,
          tex: T`x^{\top}A^{\top}Ax=(Ax)^{\top}(Ax)=\lVert Ax\rVert^{2}\ \ge 0` },
        { say: <>The spectral theorem: a symmetric matrix has n directions v<sub>i</sub> that it only stretches, each of length one and all at right angles (orthonormal). The stretch λ<sub>i</sub> is an eigenvalue. Here λ<sub>i</sub> = ‖Av<sub>i</sub>‖² ≥ 0. δ<sub>ij</sub> means 1 if i = j, else 0.</>,
          tex: T`\begin{aligned}&A^{\top}A\,v_i=\lambda_i v_i,\qquad \lambda_1\ge\lambda_2\ge\dots\ge 0\\&v_i^{\top}v_j=\delta_{ij}\end{aligned}` },
        { say: <>Call the root of each eigenvalue the weight σ<sub>i</sub>. For every weight above zero, send v<sub>i</sub> through the photo and scale the result back by σ<sub>i</sub>.</>,
          tex: T`\sigma_i=\sqrt{\lambda_i},\qquad u_i=\frac{A v_i}{\sigma_i}`, live: T`i=${P('i', ii)}:\ \lambda_i=${f(si * si, 2)},\ \ \sigma_i=${f(si, 2)}` },
        { say: <>The u<sub>i</sub> come out orthonormal as well. One line checks it, using the two facts of line 3.</>,
          tex: T`\begin{aligned}&u_i^{\top}u_j=\frac{v_i^{\top}A^{\top}A\,v_j}{\sigma_i\sigma_j}=\frac{\lambda_j\,v_i^{\top}v_j}{\sigma_i\sigma_j}\\&\phantom{u_i^{\top}u_j}=\delta_{ij}\end{aligned}`,
          live: Li && Lj ? T`u_{${ii}}^{\top}u_{${ii}}=${f(dot(Li.u, Li.u), 3)},\qquad u_{${ii}}^{\top}u_{${jj}}=${f(dot(Li.u, Lj.u), 3)}` : undefined },
        { say: <>Any x is the sum of its parts along the v<sub>i</sub>. Apply A to each part and use Av<sub>i</sub> = σ<sub>i</sub>u<sub>i</sub>; directions with weight zero drop out, leaving r layers. Each is a column times a row.</>,
          tex: T`\begin{aligned}&Ax=\textstyle\sum_i A v_i\,(v_i^{\top}x)=\sum_i\sigma_i u_i\,(v_i^{\top}x)\\&\Longrightarrow\ A=\textstyle\sum_{i=1}^{r}\sigma_i\,u_i v_i^{\top}\end{aligned}`,
          live: T`\begin{aligned}&\text{at your pixel, row }${P('row', pi + 1)},\ \text{column }${P('col', pj + 1)}:\\&\textstyle\sum_i\sigma_i\,(u_i)_{\text{row}}(v_i)_{\text{col}}=${f(atPixel, 3)}=a_{ij}\end{aligned}` },
        { say: <>The squared entries of A add up to the diagonal of A<sup>⊤</sup>A, and the diagonal of a symmetric matrix adds up to its eigenvalues. So the energy of the photo is shared out among the layers.</>,
          tex: T`\lVert A\rVert_F^{2}=\operatorname{tr}(A^{\top}A)=\textstyle\sum_i\lambda_i=\sum_i\sigma_i^{2}`,
          live: T`\lVert A\rVert_F^{2}=${f(nA * nA, 1)},\quad \sigma_{${ii}}^{2}=${f(si * si, 2)}\ \ (${pc(sh)}\%)` },
      ] },
    { title: 'Keep the heavy ones',
      body: <p>Each layer costs a column, a row and a weight: {one} numbers. Keep the first k, and the <b>rebuilt</b> photo sharpens as layers come back.</p>,
      sym: T`\begin{aligned}&A_k=\textstyle\sum_{i\le k}\sigma_i\,u_iv_i^{\top}\\&\text{cost}=k(m+n+1)\end{aligned}`,
      figure: L && F ? <Stairs L={L} k={kk} setK={setK} note={`first ${kk} of ${r} weights kept · ${pct(eK)}% of Σσ²`} /> : undefined,
      live: T`\begin{aligned}&${P('k', kk)}(${m}+${n}+1)=${cost(kk, m, n).toLocaleString('en')}\\&=${pct(cost(kk, m, n) / MN)}\%\ \text{of}\ mn,\ \ ${pct(eK)}\%\ \text{of}\ \textstyle\sum\sigma_i^2\end{aligned}`,
      params: { k: pK },
      controls: kParam,
      deep: [
        { say: <>One layer is a column times a row: its entry in row p, column q is the weight times the p-th number of u<sub>i</sub> times the q-th number of v<sub>i</sub>. Every row is a multiple of the same row. That is what rank one means.</>,
          tex: T`\big(\sigma_i\,u_i v_i^{\top}\big)_{pq}=\sigma_i\,(u_i)_p\,(v_i)_q` },
        { say: 'So a layer never needs its full table. Store the column, the row and the weight.',
          tex: T`m+n+1\ \text{numbers a layer}`, live: T`${m}+${n}+1=${one}` },
        { say: <>Keep the first k layers and drop the rest. The sum A<sub>k</sub> has rank at most k: each of its rows is a mix of the same k rows.</>,
          tex: T`A_k=\sum_{i=1}^{k}\sigma_i\,u_i v_i^{\top}` },
        { say: 'Multiply two tables entry by entry and add: that is their inner product ⟨X, Y⟩. Between two different layers it is zero, so layers are at right angles and their squared sizes add, as in Pythagoras.',
          tex: T`\begin{aligned}&\langle u_i v_i^{\top},\,u_j v_j^{\top}\rangle=(u_i^{\top}u_j)(v_i^{\top}v_j)=\delta_{ij}\\&\Longrightarrow\ \lVert A_k\rVert_F^{2}=\textstyle\sum_{i\le k}\sigma_i^{2}\end{aligned}` },
        { say: 'Divide by the energy of the whole photo to get the share that k layers keep.',
          tex: T`\frac{\lVert A_k\rVert_F^{2}}{\lVert A\rVert_F^{2}}=\frac{\sum_{i\le k}\sigma_i^{2}}{\sum_{i}\sigma_i^{2}}`, live: T`k=${P('k', kk)}:\quad ${pct(eK, 2)}\%\ \text{of the energy}` },
        { say: 'The price of that share is k layers instead of mn numbers. Their ratio is the compression.',
          tex: T`\frac{k\,(m+n+1)}{mn}`, live: T`\frac{${P('k', kk)}\cdot ${one}}{${MN.toLocaleString('en')}}=${pct(cost(kk, m, n) / MN)}\%` },
        { say: 'Layers only save space while that ratio is below one. Past this k the plain table is cheaper.',
          tex: T`k<\frac{mn}{m+n+1}`, live: T`k<${f(breakEven(m, n), 1)}` },
      ] },
    { title: 'Nothing comes closer',
      body: <p>The plate set aside is the error. Its size is exactly the weight you threw away, and <b>no other</b> picture built from k layers is closer. Drop in a photo of yours; it never leaves this page.</p>,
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
        { say: 'A second way to measure a matrix is its largest stretch of a list of length one, the spectral norm. For the error it is the first weight dropped.',
          tex: T`\begin{aligned}&\lVert X\rVert_2=\max_{\lVert x\rVert=1}\lVert Xx\rVert\\&\lVert A-A_k\rVert_2=\sigma_{k+1}\end{aligned}`, live: T`k=${P('k', kk)}:\ \ \sigma_{${kk + 1}}=${f(sNext, 3)}` },
        { say: 'Now take any rival B of rank k: every row of B is a mix of the same k rows. Then B sends at least n − k independent directions to zero. They form its null space.',
          tex: T`\dim\{x:\ Bx=0\}\ \ge\ n-k`, live: T`${n}-${kk}=${n - kk}` },
        { say: <>The first k + 1 directions v<sub>i</sub> span k + 1 dimensions. Together that is more than n, so the two spaces share a list w of length one.</>,
          tex: T`\begin{aligned}&(n-k)+(k+1)>n\\&w=\textstyle\sum_{i\le k+1}c_i v_i,\quad \sum c_i^{2}=1,\quad Bw=0\end{aligned}` },
        { say: <>On w the rival does nothing, so the whole of Aw is error. And A stretches every such w by at least σ<sub>k+1</sub>. So no rank-k matrix is closer than A<sub>k</sub> in the spectral norm.</>,
          tex: T`\begin{aligned}&\lVert (A-B)w\rVert^{2}=\lVert Aw\rVert^{2}\\&=\textstyle\sum_{i\le k+1}\sigma_i^{2}c_i^{2}\ \ge\ \sigma_{k+1}^{2}\end{aligned}` },
        { say: <>The Frobenius version follows from the same idea. Run the argument once per weight: the i-th weight of A − B is at least σ<sub>k+i</sub>. Square and add, and the least possible error is the one A<sub>k</sub> already has. This is the Eckart–Young theorem.</>,
          tex: T`\min_{\operatorname{rank}B\le k}\lVert A-B\rVert_F=\sqrt{\textstyle\sum_{i>k}\sigma_i^{2}}`,
          live: F ? T`\lVert A-A_{${kk}}\rVert_F=${f(F.diffK, 3)}=${pct(F.diffK / Math.max(nA, 1e-12))}\%\ \text{of}\ \lVert A\rVert_F` : undefined },
      ] },
  ];

  const hint = err || ['tap the photo to read its numbers', 'drag i · the cobalt plate is layer i', 'drag k · the rebuilt photo sits at the bottom', 'drop a photo on the scene'][step];
  const readouts: Readout[] = F ? [
    { label: 'layers kept', value: `${kk} of ${r}` },
    { label: 'numbers stored', value: (100 * cost(kk, m, n)) / MN, digits: 1, suffix: '%', answer: step >= 2 && cost(kk, m, n) < MN },
    { label: 'error', value: (100 * F.tailK) / Math.max(F.nA, 1e-12), digits: 1, suffix: '%' },
  ] : [];

  // the close: how much smaller the reader's photo became, and what it cost
  const one1 = m + n + 1, stored = kk * one1, ratio = stored / MN, lost = F ? F.tailK / Math.max(F.nA, 1e-12) : 0;
  const outcome: Outcome | undefined = !F ? undefined : {
    tone: ratio >= 1 ? 'bad' : lost <= 0.1 ? 'good' : 'mid',
    head: ratio >= 1 ? `At ${kk} layers the photo is no smaller than before.`
      : lost <= 0.1 ? `The photo now takes ${fmt(1 / ratio, 1)} times less space, and still reads.`
      : `${fmt(1 / ratio, 1)} times less space, but the detail is gone.`,
    chose: [
      { k: 'photo', v: `${pic && pic.name !== 'the sample' ? 'your own' : 'the sample'}, ${m} × ${n} pixels` },
      { k: 'layers kept', v: `${kk} of ${r}`, param: pK },
    ],
    trail: [
      { fig: MN, unit: 'numbers in the photo', say: <>One brightness value per pixel: {m} × {n}.</> },
      { fig: stored, unit: 'numbers you keep', share: Math.min(1, ratio), say: <><b>{kk}</b> {kk === 1 ? 'layer' : 'layers'}, {one1} numbers each. That is <b>{fmt(100 * ratio, 1)}%</b> of the original.</> },
      ...(ratio >= 1 ? [
        { fig: Math.floor(MN / one1), unit: 'layers is the limit', say: <>Beyond this, the layers take more space than the photo itself.</> },
      ] : [
        { fig: 1 / ratio, digits: 1, suffix: '×', unit: 'smaller', answer: true, say: <>The same photo, rebuilt from {kk === 1 ? 'that one layer' : `those ${kk} layers`}.</> },
        { fig: 100 * lost, digits: 1, suffix: '%', unit: 'of the picture is lost', share: lost,
          say: <>{lost <= 0.03 ? 'Hard to tell from the original.' : lost <= 0.1 ? 'Edges are a little soft. Everything is still recognisable.' : 'Big shapes survive. Fine detail does not.'}</> },
      ]),
    ],
    why: ratio >= 1 ? <>Every layer costs {one1} numbers. Keep too many and you store more than the photo itself.</>
      : <>The first layers hold the big shapes. Later ones only add fine detail. So a few layers are enough.</>,
    next: ratio >= 1 ? 'Remove layers to save space again.' : lost > 0.1 ? 'Add a few layers to bring the detail back.' : 'Remove layers until the photo stops being readable.',
  };

  return (
    <Act id="photo" n={3} title="Shrink a photo to a tenth"
      lede="A photo is thousands of numbers, and most repeat their neighbours. Split it into layers, keep the heavy ones, and the picture survives at a tenth of the size."
      steps={steps} step={step} setStep={setStep} scene={scene} hint={hint} sceneRef={sceneRef} readouts={readouts} outcome={outcome}
      where="Recommenders guess taste from the few heavy layers of a who-liked-what table, search finds topics in words by documents, LoRA tunes a language model through a low-rank update, and cutting the light layers strips noise." />
  );
}

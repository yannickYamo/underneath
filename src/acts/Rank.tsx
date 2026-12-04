/* Act 2. Find the page that matters. The reader rewires a small web by tapping towers; a tower's
   height is its share of the surfers, r = rG, recomputed on every change. Three steps: links become
   chances (P), bored surfers jump (G), the ranking is the fixed point that power iteration reaches.
   Every "yours" line carries a handle: the row being read, α, the round k. */
import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { useReducedMotion } from 'motion/react';
import { Act, P, type ParamDef, type Readout, type Step, type Outcome } from '../ui/Act';
import { Matrix } from '../ui/Matrix';
import { Choice, Param } from '../ui/Param';
import { Box, Grid, IsoScene, Plane, proj, type P3 } from '../iso/iso';
import { useEasedArray, useFrame, useOnScreen } from '../lib/anim';
import { fmt } from '../lib/num';
import { useSvgScale } from './rank/useSvgScale';
import { BASE, NAMES, POS, SHOP, argmax, closed, l1, matrix, mult, n, rounds, roundsFor, sample, settle, teleport, type Links } from './rank/chain';
import { eigenvalues, lambda2 } from './rank/eig';
import '../styles/rank.css';

const T = String.raw;
const W = 1.2;            // tower footprint
const HOP = 0.5;          // seconds per click
const ROUND = 0.34;       // seconds per round of power iteration
const FLOW = 0.9;         // seconds for a share to cross a link, in the fixed-point step
const PAGES = NAMES.map((_, i) => i + 1);
const EVEN = new Float64Array(n).fill(1 / n);
const FRAC = ['', '1', '\\tfrac12', '\\tfrac13', '\\tfrac14', '\\tfrac15', '\\tfrac16', '\\tfrac17', '\\tfrac18', '\\tfrac19'];
const pct = (x: number) => `${(100 * x).toFixed(1)}%`;
const height = (s: number) => Math.min(4.3, 0.2 + 10 * s);
const tx = (i: number) => T`\text{${NAMES[i]}}`;
// what the view must hold: the plinth, and room above every tower for its tallest pill
const FIT: P3[] = [[-0.6, -0.6, -0.35], [11, -0.6, -0.35], [-0.6, 11.8, -0.35], [11, 11.8, -0.35], ...POS.map(([x, y]) => [x, y, 4.2] as P3)];
type Surfer = { from: number; to: number; p: number; jump: boolean };

export default function Rank() {
  const reduce = useReducedMotion();
  const sceneRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const calloutRef = useRef<HTMLDivElement>(null);
  const seen = useOnScreen(sceneRef);
  const { s: px, w: sw } = useSvgScale(svgRef);
  const narrow = sw < 560;
  const [step, setStepRaw] = useState(0);
  const [links, setLinks] = useState<Links>(() => BASE.map((r) => r.slice()));
  const [sel, setSel] = useState(-1);
  const [alpha, setAlpha] = useState(0.85);
  const [tele, setTele] = useState(-1);
  const [digits, setDigits] = useState(6);
  const [, force] = useReducer((x: number) => x + 1, 0);

  const v = useMemo(() => teleport(tele), [tele]);
  const Pl = useMemo(() => matrix(links, false, 1), [links]);              // the link table alone
  const G = useMemo(() => matrix(links, false, alpha, v), [links, alpha, v]);
  const M = step === 0 ? Pl : G;                                            // what the scene runs on
  const settled = useMemo(() => settle(M), [M]);
  const settledP = useMemo(() => settle(Pl), [Pl]);
  const baseSettled = useMemo(() => settle(step === 0 ? matrix(BASE, false, 1) : matrix(BASE, false, alpha, v)), [step, alpha, v]);
  const l2 = useMemo(() => lambda2(eigenvalues(G)), [G]);
  const traj = useMemo(() => rounds(G), [G]);                               // r_0, r_1, ... for the fixed-point step
  const exact = useMemo(() => closed(Pl, alpha, v), [Pl, alpha, v]);        // r = (1-α) vᵀ (I-αP)⁻¹
  const kMax = traj.length - 1;

  /* the live processes: surfers clicking, and the crowd's shares round by round */
  const L = useRef({
    k: 0, acc: 0, play: true, user: false, t: 0,
    crowd: [0, 2, 4, 6, 8, 5].map((i, k) => ({ from: i, to: i, p: 1 + k * 0.17, jump: false })) as Surfer[],
  });
  useEffect(() => {
    const S = L.current;
    // a reader who has scrubbed k keeps their round; otherwise the rounds play again from even shares
    if (reduce) { if (!S.user) S.k = kMax; S.play = false; }
    else if (!S.user) { S.k = 0; S.acc = 0; S.play = true; }
    S.k = Math.min(S.k, kMax);
    force();
  }, [M, step, kMax, reduce]);
  useFrame((dt) => {
    const S = L.current;
    const go = (w: Surfer) => {
      w.p += dt / (w.jump ? HOP * 1.6 : HOP);
      if (w.p < 1) return;
      const at = w.to, nx = sample(M[at]);
      w.from = at; w.to = nx; w.p = 0; w.jump = !links[at].includes(nx);
    };
    if (step === 0) go(S.crowd[0]);
    else if (step === 1) S.crowd.forEach(go);
    else {
      S.t += dt;
      if (S.play) { S.acc += dt; if (S.acc > ROUND) { S.acc = 0; if (S.k < kMax) S.k++; if (S.k >= kMax) S.play = false; } }
    }
    force();
  }, seen && !reduce);

  const S = L.current;
  const kNow = Math.min(S.k, kMax);
  const rk = traj[kNow];
  const share = step === 2 ? Array.from(rk) : Array.from(settled.pi);
  const H = useEasedArray(share.map(height), step === 2 ? 9 : 6);
  const top = argmax(settled.pi);
  const focus = sel >= 0 ? sel : step === 2 ? top : 0;

  const setStep = (i: number) => {
    setStepRaw(i); setSel(-1); L.current.user = false;
    const c = L.current.crowd;
    if (i === 0) c[0] = { from: 0, to: 0, p: 1, jump: false };
  };
  const click = (i: number) => {
    if (sel < 0 || sel === i) {
      setSel(sel === i ? -1 : i);
      if (sel !== i) L.current.crowd[0] = { from: i, to: i, p: 1, jump: false }; // drop the surfer here
      return;
    }
    setLinks((ls) => { const nx = ls.map((r) => r.slice()), out = nx[sel], at = out.indexOf(i); if (at >= 0) out.splice(at, 1); else out.push(i); return nx; });
  };
  const farm = () => {
    setLinks((ls) => { const nx = ls.map((r) => r.slice()); for (const i of [1, 2, 4, 5, 6, 7, 8]) if (!nx[i].includes(SHOP)) nx[i].push(SHOP); nx[SHOP] = [8, 1]; return nx; });
    setSel(SHOP);
  };
  const reset = () => { setLinks(BASE.map((r) => r.slice())); setSel(-1); };
  // read another page's row: the same as tapping its tower
  const pick = (i: number) => { setSel(i); if (step === 0) L.current.crowd[0] = { from: i, to: i, p: 1, jump: false }; };

  /* ---- drawing ---- */
  const lw = (p: number) => p * px;
  const linkEls: ReactNode[] = [], flowEls: ReactNode[] = [];
  for (let i = 0; i < n; i++) for (const j of links[i]) {
    if (j === i) continue;
    const [ax, ay] = POS[i], [bx, by] = POS[j];
    const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy), ux = dx / d, uy = dy / d;
    const both = links[j].includes(i), off = both ? 0.18 : 0, ox = -uy * off, oy = ux * off;
    const A = proj(ax + ux * 0.9 + ox, ay + uy * 0.9 + oy, 0), B = proj(bx - ux * 0.95 + ox, by - uy * 0.95 + oy, 0);
    const hot = i === focus && step < 2;
    const col = hot ? 'var(--accent)' : 'var(--wire)';
    const an = Math.atan2(B[1] - A[1], B[0] - A[0]), h = lw(7);
    if (step === 2 && !reduce) {
      // this round's share r_k,i G_ij crossing the link: a dot whose area is the share
      const f = rk[i] * G[i][j], ph = (S.t / FLOW + (i * 7 + j * 3) / 23) % 1, e = 1 - (1 - ph) ** 3;
      flowEls.push(<circle key={`f${i}-${j}`} cx={A[0] + (B[0] - A[0]) * e} cy={A[1] + (B[1] - A[1]) * e} r={lw(1 + 9 * Math.sqrt(f))} style={{ fill: 'var(--accent)', opacity: 0.85 * Math.min(1, 6 * ph, 3 * (1 - ph)), pointerEvents: 'none' }} />);
    }
    linkEls.push(
      <g key={`${i}-${j}`} opacity={hot ? 1 : 0.6}>
        <line x1={A[0]} y1={A[1]} x2={B[0]} y2={B[1]} style={{ stroke: col, strokeWidth: hot ? 1.4 : 0.9, strokeDasharray: hot ? undefined : '4 4', vectorEffect: 'non-scaling-stroke' }} />
        <polygon points={`${B[0]},${B[1]} ${B[0] - h * Math.cos(an - 0.4)},${B[1] - h * Math.sin(an - 0.4)} ${B[0] - h * Math.cos(an + 0.4)},${B[1] - h * Math.sin(an + 0.4)}`} style={{ fill: col }} />
      </g>,
    );
  }

  // towers and surfers share one painter's order, back (small x + y) to front
  const items: { key: number; el: ReactNode }[] = [];
  for (let i = 0; i < n; i++) {
    const [cx, cy] = POS[i], on = i === sel;
    items.push({
      key: cx + cy,
      el: (
        <g key={`t${i}`} className="rank-tower" onClick={(e) => { e.stopPropagation(); click(i); }} role="button" tabIndex={0} aria-pressed={on}
          aria-label={`${NAMES[i]}, ${pct(settled.pi[i])} of the surfers`} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); click(i); } }}>
          <Box x={cx - W / 2} y={cy - W / 2} w={W} d={W} h={Math.max(0.05, H[i])} tone={i === top ? 'answer' : 'slab'} top={on ? 'var(--cobalt-300)' : undefined} />
        </g>
      ),
    });
  }
  const surfers = step === 0 ? [S.crowd[0]] : step === 1 ? S.crowd : [];
  surfers.forEach((w, k) => {
    const p = Math.min(1, w.p), e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
    const [ax, ay] = POS[w.from], [bx, by] = POS[w.to];
    const za = H[w.from] + 0.14, zb = H[w.to] + 0.14, lift = w.jump ? 2.4 : 0.7;
    const at: P3 = [ax + (bx - ax) * e, ay + (by - ay) * e, za + (zb - za) * e + Math.sin(Math.PI * e) * lift];
    // a surfer above a tower's roof is drawn after that tower
    let key = at[0] + at[1];
    for (let i = 0; i < n; i++) if (Math.abs(at[0] - POS[i][0]) < W / 2 + 0.15 && Math.abs(at[1] - POS[i][1]) < W / 2 + 0.15 && at[2] >= H[i] - 0.05) key = Math.max(key, POS[i][0] + POS[i][1] + 0.01);
    const [X, Y] = proj(...at);
    const arc = w.jump && p < 1 ? Array.from({ length: 17 }, (_, q) => { const t = q / 16; return proj(ax + (bx - ax) * t, ay + (by - ay) * t, za + (zb - za) * t + Math.sin(Math.PI * t) * lift).join(','); }).join(' ') : null;
    items.push({
      key,
      el: (
        <g key={`s${k}`} style={{ pointerEvents: 'none' }}>
          {arc && <polyline points={arc} style={{ fill: 'none', stroke: 'var(--accent)', strokeWidth: 1, strokeDasharray: '2 4', vectorEffect: 'non-scaling-stroke', opacity: 0.55 }} />}
          <circle cx={X} cy={Y} r={lw(step === 0 ? 5.5 : 4.5)} style={{ fill: 'var(--accent)', stroke: 'var(--bone-50)', strokeWidth: 1.5, vectorEffect: 'non-scaling-stroke' }} />
        </g>
      ),
    });
  });
  items.sort((p, q) => p.key - q.key);

  // name pills on leaders, placed front to back; a pill that would overlap one already placed rises above it
  const fs = narrow ? 11 : 12;
  const order = [...Array(n).keys()].sort((p, q) => POS[q][0] + POS[q][1] - (POS[p][0] + POS[p][1]));
  const ranked = [...share.keys()].sort((p, q) => share[q] - share[p]);
  const placed: { x0: number; x1: number; y0: number; y1: number }[] = [];
  const labels = order.map((i) => {
    const [cx, cy] = POS[i];
    const big = !narrow || ranked.indexOf(i) < 3 || i === focus;
    const text = big ? `${NAMES[i]} ${pct(share[i])}` : NAMES[i];
    const [X, Y0] = proj(cx, cy, H[i]);
    const w = lw(text.length * fs * 0.62 + 12), h = lw(fs + 8), gap = lw(12);
    let y = Y0 - gap - h;
    for (let t = 0; t < 12; t++) {
      const hit = placed.find((b) => X - w / 2 < b.x1 + lw(2) && X + w / 2 > b.x0 - lw(2) && y < b.y1 && y + h > b.y0);
      if (!hit) break;
      y = hit.y0 - h - lw(3);
    }
    placed.push({ x0: X - w / 2, x1: X + w / 2, y0: y, y1: y + h });
    const on = i === top;
    return (
      <g key={`l${i}`} style={{ pointerEvents: 'none' }}>
        <line x1={X} y1={Y0 - lw(3)} x2={X} y2={y + h} style={{ stroke: 'var(--line-strong)', strokeWidth: 1, vectorEffect: 'non-scaling-stroke' }} />
        <rect x={X - w / 2} y={y} width={w} height={h} rx={lw(2)} style={{ fill: on ? 'var(--accent)' : 'var(--bone-50)', stroke: on ? 'var(--accent)' : i === sel ? 'var(--accent)' : 'var(--line-strong)', strokeWidth: 1, vectorEffect: 'non-scaling-stroke' }} />
        <text x={X} y={y + h / 2} textAnchor="middle" dominantBaseline="central" style={{ font: `${lw(fs)}px var(--font-mono)`, fill: on ? 'var(--on-accent)' : 'var(--text)' }}>{text}</text>
      </g>
    );
  });

  /* ---- the callout: one row of the table, or what flows into one page ---- */
  const out = links[focus], k = out.length;
  const into = [...Array(n).keys()].map((i) => ({ i, c: rk[i] * G[i][focus] })).sort((p, q) => q.c - p.c);
  const full: [string, string][] = step === 0
    ? (k ? out.map((j) => [`→ ${NAMES[j]}`, k === 1 ? '1' : `1/${k}`]) : [['no links', ''], ['→ every page', '1/10']])
    : step === 1
      ? [[k ? `each of ${k} links` : 'no links', k ? fmt(alpha / k, 3) : '—'], [tele < 0 ? 'any page, jump' : `${NAMES[tele]}, jump`, fmt(1 - alpha, 3)], ...(k ? [] : [['every page', fmt(alpha / n, 3)] as [string, string]])]
      : [...into.slice(0, 3).map(({ i, c }) => [`from ${NAMES[i]}`, fmt(c, 3)] as [string, string]), ['the rest', fmt(into.slice(3).reduce((s, x) => s + x.c, 0), 3)]];
  const rows = full; // on a phone the step's own live line carries these numbers, and the city keeps the room
  const head = step === 0 ? [`${NAMES[focus]} links to`, `${k || 0}`] : step === 1 ? [`${NAMES[focus]} sends`, `α ${fmt(alpha, 2)}`] : [`into ${NAMES[focus]}`, fmt(mult(rk, G)[focus], 3)];
  const cw = 168, ch = calloutRef.current?.offsetHeight ?? 100;
  let lead: [number, number] | null = null;
  const svgEl = svgRef.current, host = sceneRef.current;
  if (svgEl && host) {
    const m = svgEl.getScreenCTM(), hb = host.getBoundingClientRect();
    if (m) { const [X, Y] = proj(POS[focus][0], POS[focus][1], H[focus]); const q = new DOMPoint(X, Y).matrixTransform(m); lead = [q.x - hb.left, q.y - hb.top]; }
  }

  const scene = (
    <>
      <IsoScene svgRef={svgRef} bounds={{ x0: -0.6, x1: 11, y0: -0.6, y1: 11.8, z0: -0.4, z1: 4.6 }} fit={FIT} pad={0.03}
        label="A city of ten web pages: tower height is each page's share of the surfers; dashed lines are links"
        style={{ width: '100%', height: '100%', display: 'block' }}>
        <g onClick={() => setSel(-1)}>
          <Box x={-0.6} y={-0.6} z={-0.35} w={11.6} d={12.4} h={0.35} tone="plinth" />
          <Grid x0={-0.6} x1={11} y0={-0.6} y1={11.8} step={0.6} />
        </g>
        {POS.map(([cx, cy], i) => (
          <Plane key={`lot${i}`}><rect x={cx - W / 2 - 0.22} y={cy - W / 2 - 0.22} width={W + 0.44} height={W + 0.44} style={{ fill: 'var(--surface)', stroke: i === sel ? 'var(--accent)' : 'var(--wire)', strokeWidth: 0.7, vectorEffect: 'non-scaling-stroke' }} /></Plane>
        ))}
        {linkEls}
        {flowEls}
        {items.map((x) => x.el)}
        {labels}
      </IsoScene>
      {lead && !narrow && (
        <svg className="leader" aria-hidden="true">
          <polyline points={`${(host?.clientWidth ?? 0) - 14 - cw},${14 + ch} ${lead[0] + 14},${lead[1] - 14} ${lead[0]},${lead[1]}`} />
          <circle cx={lead[0]} cy={lead[1]} r={3} />
        </svg>
      )}
      {!narrow && <div ref={calloutRef} className="callout rank-callout" style={{ width: cw }}>
        <div className="callout-h"><span>{head[0]}</span><b className={step === 2 ? 'on' : undefined}>{head[1]}</b></div>
        <ul>{rows.map(([l, r]) => <li key={l}><span>{l}</span><b>{r}</b></li>)}</ul>
      </div>}
    </>
  );

  /* ---- the steps ---- */
  const J = out.length ? out[0] : (focus + 1) % n;
  const vj = tele < 0 ? 1 / n : tele === J ? 1 : 0;
  const Pij = k ? 1 / k : 1 / n;
  const fr = k ? FRAC[k] ?? `1/${k}` : T`\tfrac1{10}`;
  const row = focus + 1, nm = tx(focus);
  const err = l1(rk, exact), errNext = l1(mult(rk, G), exact);
  const dangling = links.filter((o) => !o.length).length;
  const gmin = Math.min(...G.map((r) => Math.min(...r)));
  const need = roundsFor(10 ** -digits, alpha);

  /* the numbers the reader can drag */
  const pRow: ParamDef = { label: 'the page whose row is read', value: row, values: PAGES, set: (x) => pick(x - 1) };
  const pA: ParamDef = { label: 'chance of following a link, α', value: alpha, min: 0.5, max: 0.99, step: 0.01, set: (x) => setAlpha(Math.round(x * 100) / 100) };
  const pK: ParamDef = { label: 'round k', value: kNow, min: 0, max: kMax, step: 1, set: (x) => { const Q = L.current; Q.k = x; Q.user = true; Q.play = false; force(); } };
  const pE: ParamDef = { label: 'digits of precision', value: digits, values: [1, 2, 3, 4, 5, 6, 7, 8, 9], set: setDigits };

  /* the figures: one row of the table, and the shares flowing to the fixed point */
  const pc = (x: ArrayLike<number>) => Array.from(x, (q) => 100 * q);
  const rowFig = (
    <Matrix rows={[pc(M[focus])]} digits={1} cols={NAMES} hot={(_, j) => (step === 0 ? !k || out.includes(j) : j === J)}
      caption={step === 0 ? `row ${row} of P: where a surfer on ${NAMES[focus]} goes next, in %` : `row ${row} of G: the links scaled by α, plus the jump, in %`} />
  );
  const flowFig = (
    <Matrix rows={[pc(rk), pc(exact)]} digits={1} cols={NAMES} hot={(i, j) => i === 1 && j === argmax(exact)}
      caption={`shares in %: after round ${kNow} above, the settled shares r below`} />
  );

  const steps: Step[] = [
    {
      title: 'Links become chances',
      body: <p>A surfer clicks a random link, again and again. Each page splits one unit of <b>chance</b> evenly among its links. A page with no links sends the surfer anywhere.</p>,
      sym: T`\begin{aligned}&P_{ij}=\tfrac{1}{\operatorname{out}(i)}\ \text{ if } i\to j,\ \text{else }0\\&P_{ij}=\tfrac1n\ \text{ if }\operatorname{out}(i)=0\end{aligned}`,
      figure: rowFig,
      live: k
        ? T`\begin{aligned}&\text{row }${P('i', row)}:\ \operatorname{out}(${nm})=${k}\\&P_{${nm},j}=${fr}=${fmt(1 / k, 3)}\ \text{ on each link}\end{aligned}`
        : T`\begin{aligned}&\text{row }${P('i', row)}:\ \operatorname{out}(${nm})=0\\&P_{${nm},j}=\tfrac1{10}\ \text{ for every }j\end{aligned}`,
      params: { i: pRow },
      controls: <button type="button" className="btn" onClick={reset}>Reset the web</button>,
      deep: [
        { say: <>Number the pages 1 to n (here n = 10) and write out(i) for the number of links leaving page i. A surfer on page i picks one of them, all equally likely. P<sub>ij</sub> is the chance that the next page is j.</>,
          tex: T`P_{ij}=\frac{1}{\operatorname{out}(i)}\ \text{ if } i\to j,\quad 0\ \text{ if not}`,
          live: T`\text{row }${P('i', row)}\ (${nm}):\ \operatorname{out}=${k},\ P_{ij}=${k ? fr : 0}` },
        { say: 'Row i of the table P is everything a surfer on page i can do next: out(i) entries of size 1/out(i), zeros elsewhere. So the row adds up to one; the surfer always goes somewhere. A table whose rows are chances adding to one is called row-stochastic.',
          tex: T`\sum_j P_{ij}=\operatorname{out}(i)\cdot\frac{1}{\operatorname{out}(i)}=1`,
          live: T`${k || 10}\cdot${fr}=1` },
        { say: 'A page with no links, a dangling page, would give a row of zeros, and its surfers would vanish. The usual repair: from there the surfer moves to any of the n pages, evenly.',
          tex: T`\operatorname{out}(i)=0\ \Rightarrow\ P_{ij}=\frac1n\ \text{ for every } j`,
          live: T`\text{dangling now: }${dangling}\text{ of }10\text{ pages}` },
        { say: <>Now follow a whole crowd. Let r<sub>i</sub> be the share of the surfers on page i, and r the row of all ten shares. After one click, the share on page j is everyone who stood on some page i and chose j.</>,
          tex: T`r'_j=\sum_i r_i\,P_{ij},\qquad\text{in short}\quad r'=rP`,
          live: T`\text{from even shares: }\ r'_{${nm}}=${fmt(mult(EVEN, Pl)[focus], 3)}` },
        { say: 'A click moves surfers but never loses or creates one. Add up the new shares, swap the order of the two sums, and use that every row of P adds to one.',
          tex: T`\sum_j r'_j=\sum_i r_i\sum_j P_{ij}=\sum_i r_i=1` },
        { say: 'Yet repeating r ← rP need not settle on one answer. Two pages that link only to each other swap the crowd for ever (a cycle). A group with no link out swallows everyone (a trap). Two separate groups keep whatever split they began with. The next step repairs all three.',
          tex: T`\begin{pmatrix}0&1\\1&0\end{pmatrix}:\ \ (1,0)\to(0,1)\to(1,0)\to\cdots`,
          live: Number.isFinite(settledP.steps) ? T`\text{this web settles after }${settledP.steps}\text{ rounds}` : T`\text{this web never settles}` },
      ],
    },
    {
      title: 'The surfer gets bored',
      body: <p>Clicking alone, the surfer can get trapped in a corner of the web. So they follow a link with chance <b>α</b>, and otherwise jump: to any page, or always to one. The high arcs are jumps.</p>,
      sym: T`G_{ij}=\alpha P_{ij}+(1-\alpha)v_j`,
      figure: rowFig,
      live: T`\begin{aligned}&\text{row }${P('i', row)}:\ G_{${nm},${tx(J)}}=${fmt(alpha * Pij + (1 - alpha) * vj, 3)}\\&=${P('a', fmt(alpha, 2))}\cdot${fr}+${fmt(1 - alpha, 2)}\cdot${tele < 0 ? T`\tfrac1{10}` : vj}\end{aligned}`,
      params: { i: pRow, a: pA },
      controls: <>
        <Param label="follow a link, α" value={alpha} min={0.5} max={0.99} step={0.01} onChange={setAlpha} format={(x) => fmt(x, 2)} />
        <Choice label="jumps land on" value={tele} options={[{ v: -1, t: 'any page' }, { v: 0, t: 'home' }, { v: 4, t: 'blog' }, { v: 9, t: 'tips' }]} onChange={setTele} />
      </>,
      deep: [
        { say: <>Give the surfer a second move. With chance α they follow a link exactly as before. With chance 1 − α they jump to page j with chance v<sub>j</sub>, wherever they are. The v<sub>j</sub> add to one; “any page” means every v<sub>j</sub> is 1/n.</>,
          tex: T`G_{ij}=\alpha P_{ij}+(1-\alpha)\,v_j`,
          live: T`G_{${nm},${tx(J)}}=${P('a', fmt(alpha, 2))}\cdot${fr}+${fmt(1 - alpha, 2)}\cdot${tele < 0 ? T`\tfrac1{10}` : vj}=${fmt(alpha * Pij + (1 - alpha) * vj, 3)}` },
        { say: <>Between two jumps the surfer follows links for a while. A run of exactly m clicks has chance α<sup>m</sup> (1 − α), so the average run is</>,
          tex: T`\sum_{m\ge 0} m\,\alpha^m(1-\alpha)=\frac{\alpha}{1-\alpha}`,
          live: T`${P('a', fmt(alpha, 2))}/${fmt(1 - alpha, 2)}=${fmt(alpha / (1 - alpha), 1)}\text{ clicks}` },
        { say: 'As one table: 1 is a column of n ones and vᵀ is v laid out as a row, so 1vᵀ is the table whose every row is v.',
          tex: T`G=\alpha P+(1-\alpha)\,\mathbf 1v^{\top}` },
        { say: 'G is still row-stochastic. Each of its rows is α of a row that adds to one, plus 1 − α of v, which also adds to one.',
          tex: T`\sum_j G_{ij}=\alpha\cdot 1+(1-\alpha)\cdot 1=1`,
          live: T`${fmt(alpha, 2)}+${fmt(1 - alpha, 2)}=1` },
        { say: 'When jumps can land on any page, every entry of G is above zero: each page is one move away from every other. No trap can hold the crowd and no cycle can keep it swinging.',
          tex: T`G_{ij}\ \ge\ \frac{1-\alpha}{n}\ >\ 0`,
          live: T`\text{smallest entry of }G:\ ${fmt(gmin, 3)}` },
        { say: 'For a table with all entries above zero, a theorem of Perron and Frobenius says that exactly one row of shares r is left unchanged by a round, and that every starting crowd is drawn to it. The next step proves it directly, even when all jumps land on one page.',
          tex: T`\begin{aligned}&\text{exactly one row } r \text{ with}\\&r=rG,\quad r_j\ge 0,\quad \textstyle\sum_j r_j=1\end{aligned}`,
          live: T`r_{${nm}}=${fmt(exact[focus], 3)}` },
      ],
    },
    {
      title: 'The shares settle',
      body: <p>Spread the surfers evenly, then run round after round of clicks. Each round shrinks the error by at least α, so the shares settle at <b>r = rG</b>. That is the ranking. Now try to buy the top.</p>,
      sym: T`\begin{aligned}&r=rG\\&\lVert r_k-r\rVert_1\le 2\alpha^k\end{aligned}`,
      figure: flowFig,
      live: T`\begin{aligned}&r_{${nm}}=${fmt(rk[focus], 3)}\ \text{ at round }k=${P('k', kNow)}\\&\lVert r_k-r\rVert_1=${fmt(err, 4)}\le 2\cdot${P('a', fmt(alpha, 2))}^{${kNow}}\end{aligned}`,
      params: { k: pK, a: pA, e: pE },
      controls: <>
        <button type="button" className="btn" onClick={farm}>Make the shop win</button>
        <button type="button" className="btn" onClick={reset}>Reset the web</button>
      </>,
      deep: [
        { say: <>Start with the crowd spread evenly and apply one round of G after another. r<sub>k</sub> is the row of shares after k rounds.</>,
          tex: T`r_0=\big(\tfrac1n,\dots,\tfrac1n\big),\qquad r_{k+1}=r_kG`,
          live: T`k=${P('k', kNow)}:\quad r_{k,${nm}}=${fmt(rk[focus], 4)}` },
        { say: 'Take any two rows of shares, x and y. Both add to one, so the entries of x − y add to zero: (x − y)1 = 0. The jump part of G then cancels, because both crowds jump alike.',
          tex: T`\begin{aligned}&(x-y)\,G=\alpha\,(x-y)P\\&\quad+(1-\alpha)\underbrace{(x-y)\mathbf 1}_{0}v^{\top}=\alpha\,(x-y)P\end{aligned}` },
        { say: 'Measure a row d by ‖d‖₁, the sum of the sizes of its entries. A round of P splits each entry among the pages of its row; opposite signs may cancel, but nothing grows. So every round brings any two crowds closer by the factor α at least.',
          tex: T`\begin{aligned}&\lVert dP\rVert_1\le\sum_i|d_i|\sum_j P_{ij}=\lVert d\rVert_1\\&\lVert (x-y)G\rVert_1\le\alpha\,\lVert x-y\rVert_1\end{aligned}`,
          live: err > 1e-12 ? T`\frac{\text{error after this round}}{\text{error before}}=${fmt(errNext / err, 3)}\le${P('a', fmt(alpha, 2))}` : T`\text{error }0:\ \text{nothing left to shrink}` },
        { say: <>The moves between rounds shrink like α<sup>k</sup>, so the rounds converge, and their limit r satisfies r = rG. A second fixed row is impossible: the two would have to be closer than they are. Two rows of shares are never more than 2 apart, which bounds the error without knowing r.</>,
          tex: T`\lVert r_k-r\rVert_1\le\alpha^k\,\lVert r_0-r\rVert_1\le 2\alpha^k`,
          live: T`${fmt(err, 4)}\le 2\cdot${fmt(alpha, 2)}^{${kNow}}=${fmt(2 * alpha ** kNow, 4)}` },
        { say: 'An eigenvalue of G is a number λ with xG = λx for some non-zero row x. The ranking has λ = 1. For any other λ the entries of x add to zero, since G1 = 1 gives x1 = λ·x1. So the same shrinking applies, and the largest such |λ|, called |λ₂|, is at most α.',
          tex: T`\begin{aligned}&|\lambda|\,\lVert x\rVert_1=\lVert xG\rVert_1\le\alpha\,\lVert x\rVert_1\\&\Longrightarrow\ |\lambda_2|\le\alpha\end{aligned}`,
          live: T`|\lambda_2|=${fmt(l2, 3)}\le${P('a', fmt(alpha, 2))}` },
        { say: 'How many rounds for a given precision? To shrink the error by a factor ε, take logarithms. ln α is negative, so dividing by it turns the inequality round.',
          tex: T`\alpha^k\le\varepsilon\iff k\ge\frac{\ln\varepsilon}{\ln\alpha}`,
          live: T`\varepsilon=10^{-${P('e', digits)}}:\quad k\ge${need}` },
        { say: 'The fixed point can also be solved for. The shares add to one, r1 = 1, so r = rG reads r = αrP + (1 − α)vᵀ. Move the rP term to the left and invert; the inverse exists because αP shrinks every row.',
          tex: T`\begin{aligned}&r\,(I-\alpha P)=(1-\alpha)\,v^{\top}\\&r=(1-\alpha)\,v^{\top}(I-\alpha P)^{-1}\end{aligned}`,
          live: T`\begin{aligned}&\text{solved: }\ r_{${nm}}=${fmt(exact[focus], 4)}\\&\text{round }${kNow}:\ \ r_{k,${nm}}=${fmt(rk[focus], 4)}\end{aligned}` },
      ],
    },
  ];

  const readouts: Readout[] = [
    { label: 'top page', value: NAMES[top], answer: true },
    { label: 'its share', value: 100 * settled.pi[top], digits: 1, suffix: '%' },
    step === 2
      ? { label: 'round', value: kNow }
      : { label: 'rounds to settle', value: Number.isFinite(settled.steps) ? settled.steps : 'never' },
  ];

  // the close: who matters most on the reader's web, and what their changes did to it
  const byShare = Array.from(settled.pi).map((x, i) => [x, i] as [number, number]).sort((a, b) => b[0] - a[0]);
  const second = byShare[1][1], lastP = byShare[n - 1][1], inTop = links.filter((l, i) => i !== top && l.includes(top)).length;
  const nLinks = links.reduce((a, l) => a + l.length, 0);
  const edited = JSON.stringify(links) !== JSON.stringify(BASE), basePi = baseSettled.pi, baseTop = argmax(basePi);
  let mover = 0; for (let i = 1; i < n; i++) if (Math.abs(settled.pi[i] - basePi[i]) > Math.abs(settled.pi[mover] - basePi[mover])) mover = i;
  const cap = (w: string) => w[0].toUpperCase() + w.slice(1);
  const pcs = (x: number) => `${fmt(100 * x, 1)}%`, stuck = !Number.isFinite(settled.steps);
  const outcome: Outcome = {
    tone: stuck ? 'bad' : 'good',
    head: stuck ? 'On this web no page comes out on top.' : `${cap(NAMES[top])} is the page that matters most on your web.`,
    chose: [
      { k: 'the web', v: `${edited ? 'rewired by you' : 'as it started'}, ${nLinks} links` },
      step === 0 ? { k: 'follows a link', v: 'every time' } : { k: 'follows a link', v: `${fmt(100 * alpha, 0)}% of the time`, param: pA },
      step === 0 ? { k: 'otherwise jumps to', v: 'never jumps' }
        : { k: 'otherwise jumps to', v: '', opts: [{ v: -1, t: 'any page' }, { v: 0, t: 'home' }, { v: 4, t: 'blog' }, { v: 9, t: 'tips' }].map((x) => ({ t: x.t, on: tele === x.v, pick: () => setTele(x.v) })) },
    ],
    trail: stuck ? [
      { fig: 'never', unit: 'settles', say: <>Imagine people clicking links at random. Here they keep bouncing between the same pages, or get trapped in a dead end.</> },
    ] : [
      { fig: 100 * settled.pi[top], digits: 1, suffix: '%', unit: `of visitors are on ${NAMES[top]}`, share: 1, answer: true,
        say: <>Imagine people clicking links at random. This is the share of them on {NAMES[top]} at any moment. That share is its rank.</> },
      { fig: 100 * settled.pi[second], digits: 1, suffix: '%', unit: `are on ${NAMES[second]}, in second place`, share: settled.pi[second] / settled.pi[top],
        say: <>{cap(NAMES[lastP])} is last, with <b>{pcs(settled.pi[lastP])}</b>.</> },
      !edited
        ? { fig: inTop, unit: `pages link to ${NAMES[top]}`, say: <>Out of {n - 1}. Those pages are busy too, so their links count for more.</> }
        : top !== baseTop
          ? { fig: 100 * (settled.pi[top] - basePi[top]), digits: 1, suffix: ' pts', unit: `gained by ${NAMES[top]}`, say: <>Before your changes, {NAMES[baseTop]} was first. Your links sent more visitors to {NAMES[top]}.</> }
          : { fig: 100 * (settled.pi[mover] - basePi[mover]), digits: 1, suffix: ' pts', unit: `change for ${NAMES[mover]}`, say: <>Your changes moved {NAMES[mover]} the most. {cap(NAMES[top])} still leads.</> },
      { fig: settled.steps, unit: 'rounds of clicks', say: step === 0
        ? <>After that, the shares stop changing.</>
        : <>After that, the shares stop changing, wherever people start.</> },
    ],
    why: stuck ? <>With no steady share, there is no ranking to read.</>
      : <>A page ranks high when busy pages link to it. No one has to judge the page itself.</>,
    next: stuck ? 'Go to step 2 to give them a way out.' : edited ? undefined : 'Tap two towers to add or cut a link. The ranking updates.',
  };

  return (
    <Act id="rank" n={2} title="Find the page that matters"
      lede="Links look like votes. But a vote from an important page should count for more, and importance is what we are trying to find. A random surfer settles it."
      steps={steps} step={step} setStep={setStep} scene={scene} sceneRef={sceneRef} free
      hint={sel < 0 ? 'tap a tower, then another, to add or cut a link' : `now tap a page for ${NAMES[sel]} to link to`}
      readouts={readouts} outcome={outcome}
      where="The same idea ranks research papers by their citations, suggests the next video from what people watched together, and finds the key people in a network." />
  );
}

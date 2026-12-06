/* Act 3's two small figures, both drawn from the photo's own layers.
   Outer: one layer being made, a column u times a row vᵀ times the weight σ.
   Stairs: the weights as a falling staircase; the kept ones in cobalt. */
import { useState } from 'react';
import { Matrix } from '../../ui/Matrix';
import { fmt } from '../../lib/num';
import { layerCrop, type Layer } from './svd';

const sub = (i: number) => String(i).split('').map((d) => '₀₁₂₃₄₅₆₇₈₉'[+d]).join('');

/** One layer as an outer product, on a small crop of the photo: the column down the left, the row
    along the top, and in the body every entry σ·u_p·v_q. Pointing at an entry marks the two numbers
    it is made of. */
export function Outer({ layer, i, i0, j0, h, w, at }: { layer: Layer; i: number; i0: number; j0: number; h: number; w: number; at: [number, number] }) {
  const [hov, setHov] = useState<[number, number] | null>(null);
  const [p, q] = hov ?? at;
  const u = Array.from({ length: h }, (_, a) => [layer.u[i0 + a]]);
  const v = [Array.from({ length: w }, (_, b) => layer.v[j0 + b])];
  const C = layerCrop(layer, i0, j0, h, w);
  const pick = (e: React.PointerEvent) => {
    const cell = (e.target as Element).closest?.('[role=cell]'), row = cell?.parentElement;
    if (!cell || !row?.parentElement) return;
    const b = Array.prototype.indexOf.call(row.children, cell), a = Array.prototype.indexOf.call(row.parentElement.children, row);
    if (a >= 0 && b >= 0 && a < h && b < w) setHov([a, b]);
  };
  return (
    <div className="ph-outer">
      <div className="ph-outer-g">
        <span className="ph-outer-s">σ{sub(i)} = <b>{fmt(layer.s, 2)}</b></span>
        <div className="ph-outer-v"><i>v{sub(i)}ᵀ · cols {j0 + 1}–{j0 + w}</i><Matrix rows={v} digits={3} hot={(_, b) => b === q} caption={`part of the row v ${i}`} /></div>
        <div className="ph-outer-u"><i>u{sub(i)}</i><Matrix rows={u} digits={3} hot={(a) => a === p} caption={`part of the column u ${i}`} /></div>
        <div className="ph-outer-c" onPointerOver={pick} onPointerDown={pick} onPointerLeave={() => setHov(null)}>
          <Matrix rows={C} digits={3} hot={(a, b) => a === p && b === q} caption={`layer ${i} on rows ${i0 + 1} to ${i0 + h}, columns ${j0 + 1} to ${j0 + w}`} />
        </div>
      </div>
      <p className="ph-outer-eq" aria-live="polite">
        row {i0 + p + 1}, col {j0 + q + 1}: {fmt(layer.s, 2)} × {fmt(layer.u[i0 + p], 3)} × {fmt(layer.v[j0 + q], 3)} = <b>{fmt(C[p][q], 3)}</b>
      </p>
    </div>
  );
}

/** The weights σ₁ ≥ σ₂ ≥ … on a log scale, as a hairline staircase. The first k are cobalt; with
    `drop`, the ones thrown away are shaded. Dragging across the figure sets k. */
export function Stairs({ L, k, setK, drop, note }: { L: Layer[]; k: number; setK: (k: number) => void; drop?: boolean; note: string }) {
  const r = L.length, W = 320, H = 104, top = 6, s1 = Math.max(L[0].s, 1e-300);
  // decades shown: down to the smallest weight, at least one decade and at most four
  const low = L.reduce((a, l) => (l.s > 1e-4 * s1 ? Math.min(a, l.s) : a), s1);
  const D = Math.min(4, Math.max(1, Math.log10(s1 / low) * 1.08));
  const y = (s: number) => top + (H - top) * Math.min(1, Math.log10(s1 / Math.max(s, 1e-300)) / D);
  let line = `M0,${y(L[0].s).toFixed(1)}`;
  L.forEach((l, i) => { line += `${i ? `V${y(l.s).toFixed(1)}` : ''}H${(((i + 1) * W) / r).toFixed(1)}`; });
  const area = `${line}V${H}H0Z`;
  const cut = (100 * k) / r;
  // a dotted rule at each whole power of ten below the largest weight
  const e1 = Math.floor(Math.log10(s1)), rules = Array.from({ length: 6 }, (_, q) => 10 ** (e1 - q)).filter((v) => v < s1 && y(v) < H - 6);
  const pow = (v: number) => (v >= 1 ? String(Math.round(v)) : v.toFixed(Math.round(-Math.log10(v))));
  const at = (e: React.PointerEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    setK(Math.max(1, Math.min(r, Math.ceil(((e.clientX - b.left) / b.width) * r))));
  };
  const svg = (cls: string, clip: string) => (
    <svg className={cls} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ clipPath: clip }} aria-hidden="true">
      <path className="a" d={area} /><path className="l" d={line} />
    </svg>
  );
  return (
    <div className="ph-stairs">
      <div className="ph-stairs-p" role="img" aria-label={`The ${r} weights, largest first, on a log scale; the first ${k} are kept`}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); at(e); }}
        onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) at(e); }}>
        {rules.map((v) => <span key={v} className="ph-stairs-g" style={{ top: `${(100 * y(v)) / H}%` }}><i>{pow(v)}</i></span>)}
        {[0.25, 0.5, 0.75].map((q) => <span key={q} className="ph-stairs-v" style={{ left: `${q * 100}%` }} />)}
        {svg('all', 'none')}
        {drop && svg('gone', `inset(0 0 0 ${cut}%)`)}
        {svg('kept', `inset(0 ${100 - cut}% 0 0)`)}
        <span className={`ph-stairs-k${cut > 72 ? ' flip' : ''}`} style={{ left: `${cut}%` }}><b>k = {k}</b></span>
      </div>
      <div className="ph-stairs-x"><span>σ{sub(1)} {fmt(L[0].s, 1)}</span><span className="ph-stairs-s">weights · log scale</span><span>σ{sub(r)} {fmt(L[r - 1].s, 2)}</span></div>
      <p className="ph-stairs-n">{note}</p>
    </div>
  );
}

/* A small isometric engine in SVG. World axes: x to the lower right, y to the lower left, z up.
   One world unit = U svg units. Faces take their colours from the tokens (component layer). */
import { createContext, useContext, useMemo, type ReactNode, type SVGProps } from 'react';

export const U = 40;
const C30 = Math.cos(Math.PI / 6);
export type P3 = [number, number, number];

export function proj(x: number, y: number, z = 0): [number, number] {
  return [(x - y) * C30 * U, (x + y) * 0.5 * U - z * U];
}
const pt = (x: number, y: number, z: number) => proj(x, y, z).join(',');
export const depth = (x: number, y: number, z = 0) => x + y + z * 0.01;

/* ---------- scene ---------- */
type Bounds = { x0: number; x1: number; y0: number; y1: number; z0?: number; z1: number };
const SceneCtx = createContext<{ vb: [number, number, number, number] }>({ vb: [0, 0, 1, 1] });
export const useScene = () => useContext(SceneCtx);

/** Fits the projected box of `bounds` into the svg, with `pad` (fraction) around it. */
export function IsoScene({ bounds, fit, pad = 0.06, children, label, svgRef, ...rest }: { bounds: Bounds; fit?: P3[]; pad?: number; children: ReactNode; label: string; svgRef?: React.Ref<SVGSVGElement> } & SVGProps<SVGSVGElement>) {
  const fitKey = fit ? fit.flat().join(',') : '';
  const vb = useMemo(() => {
    const { x0, x1, y0, y1, z0 = 0, z1 } = bounds;
    // fit: frame exactly these world points (a diagonal layout wastes half of its bounding box)
    const ps = fit ? fit.map((q) => proj(...q)) : [x0, x1].flatMap((x) => [y0, y1].flatMap((y) => [z0, z1].map((z) => proj(x, y, z))));
    const xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    return [Math.min(...xs) - w * pad, Math.min(...ys) - h * pad, w * (1 + 2 * pad), h * (1 + 2 * pad)] as [number, number, number, number];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bounds, pad, fitKey]);
  return (
    <svg ref={svgRef} viewBox={vb.join(' ')} preserveAspectRatio="xMidYMid meet" role="img" aria-label={label} {...rest}>
      <SceneCtx.Provider value={{ vb }}>{children}</SceneCtx.Provider>
    </svg>
  );
}

/** Pointer → world point on the plane z (default 0). */
export function toWorld(svg: SVGSVGElement, clientX: number, clientY: number, z = 0): [number, number] {
  const m = svg.getScreenCTM();
  if (!m) return [0, 0];
  const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
  const X = p.x / (C30 * U), Y = (p.y + z * U) / (0.5 * U); // X = x - y, Y = x + y
  return [(X + Y) / 2, (Y - X) / 2];
}

/* ---------- solids ---------- */
export type Tone = 'slab' | 'plinth' | 'answer' | 'ghost' | 'paper' | 'solid';
const TONES: Record<Tone, [string, string, string]> = {
  slab: ['var(--slab-top)', 'var(--slab-left)', 'var(--slab-right)'],
  plinth: ['var(--plinth-top)', 'var(--plinth-left)', 'var(--plinth-right)'],
  answer: ['var(--answer-top)', 'var(--answer-left)', 'var(--answer-right)'],
  ghost: ['transparent', 'transparent', 'transparent'],
  paper: ['var(--bone-50)', 'var(--concrete-200)', 'var(--concrete-300)'],
  solid: ['var(--bone-50)', 'var(--solid-left)', 'var(--solid-right)'],
};
const EDGE = { stroke: 'var(--slab-edge)', strokeWidth: 0.85, vectorEffect: 'non-scaling-stroke' as const, strokeLinejoin: 'round' as const };

/** A box from (x,y,z) of size w (x) × d (y) × h (z); draws its three visible faces. */
export function Box({ x, y, z = 0, w, d, h, tone = 'slab', opacity = 1, edge = true, top }: { x: number; y: number; z?: number; w: number; d: number; h: number; tone?: Tone; opacity?: number; edge?: boolean; top?: string }) {
  const [ft, fl, fr] = TONES[tone];
  const Z = z + h;
  const e = edge ? (tone === 'answer' ? { ...EDGE, stroke: 'var(--answer-edge)' } : EDGE) : { stroke: 'none' };
  const dash = tone === 'ghost' ? { strokeDasharray: '3 3', stroke: 'var(--wire)' } : {};
  return (
    <g opacity={opacity}>
      {h > 0 && <polygon points={`${pt(x, y + d, z)} ${pt(x + w, y + d, z)} ${pt(x + w, y + d, Z)} ${pt(x, y + d, Z)}`} style={{ fill: fl, ...e, ...dash }} />}
      {h > 0 && <polygon points={`${pt(x + w, y, z)} ${pt(x + w, y + d, z)} ${pt(x + w, y + d, Z)} ${pt(x + w, y, Z)}`} style={{ fill: fr, ...e, ...dash }} />}
      <polygon points={`${pt(x, y, Z)} ${pt(x + w, y, Z)} ${pt(x + w, y + d, Z)} ${pt(x, y + d, Z)}`} style={{ fill: top ?? ft, ...e, ...dash }} />
      {edge && tone !== 'ghost' && h > 0 && (
        <polyline points={`${pt(x, y + d, Z)} ${pt(x + w, y + d, Z)} ${pt(x + w, y, Z)}`} style={{ fill: 'none', stroke: 'var(--slab-edge-light)', strokeWidth: 1, vectorEffect: 'non-scaling-stroke' }} />
      )}
    </g>
  );
}

/** A quarter (or full) cylinder standing at corner (x,y). `quad` picks which quarter: 0..3, or 'full'. */
export function Cyl({ x, y, z = 0, r, h, quad = 'full', tone = 'slab', opacity = 1 }: { x: number; y: number; z?: number; r: number; h: number; quad?: 0 | 1 | 2 | 3 | 'full'; tone?: Tone; opacity?: number }) {
  const [ft, fl] = TONES[tone];
  const a0 = quad === 'full' ? 0 : (quad * Math.PI) / 2, a1 = quad === 'full' ? 2 * Math.PI : a0 + Math.PI / 2, n = quad === 'full' ? 48 : 16;
  const arc = (zz: number) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [x + r * Math.cos(a), y + r * Math.sin(a), zz] as P3; });
  const top = arc(z + h), bot = arc(z);
  // visible side: points whose outward normal faces the viewer (+x+y)
  const vis = (a: number) => Math.cos(a) + Math.sin(a) > -0.02;
  const side: ReactNode[] = [];
  for (let i = 0; i < n; i++) {
    const a = a0 + ((a1 - a0) * (i + 0.5)) / n;
    if (!vis(a)) continue;
    // shade by facing: towards +x (screen right) darker, towards +y (screen left) lighter
    const right = Math.cos(a) > Math.sin(a);
    side.push(<polygon key={i} points={`${pt(...bot[i])} ${pt(...bot[i + 1])} ${pt(...top[i + 1])} ${pt(...top[i])}`} style={{ fill: right ? TONES[tone][2] : fl, stroke: right ? TONES[tone][2] : fl, strokeWidth: 0.6, vectorEffect: 'non-scaling-stroke' }} />);
  }
  const topPts = (quad === 'full' ? top : [[x, y, z + h] as P3, ...top]).map((p) => pt(...p)).join(' ');
  return (
    <g opacity={opacity}>
      {h > 0 && <g>{side}</g>}
      {h > 0 && <polyline points={[...bot.filter((_, i) => vis(a0 + ((a1 - a0) * i) / n))].map((p) => pt(...p)).join(' ')} style={{ fill: 'none', ...EDGE }} />}
      <polygon points={topPts} style={{ fill: ft, ...EDGE }} />
    </g>
  );
}

/* ---------- planes: paint any 2D content onto a face ---------- */
/** Children are drawn in local units (1 = one world unit). plane 'top': a→x, b→y at height z;
    'left': a→x, b→down at y; 'right': a→y, b→down at x. */
export function Plane({ plane = 'top', x = 0, y = 0, z = 0, children }: { plane?: 'top' | 'left' | 'right'; x?: number; y?: number; z?: number; children: ReactNode }) {
  const [X0, Y0] = proj(x, y, z);
  const m = plane === 'top' ? [C30 * U, 0.5 * U, -C30 * U, 0.5 * U] : plane === 'left' ? [C30 * U, 0.5 * U, 0, U] : [-C30 * U, 0.5 * U, 0, U];
  return <g transform={`matrix(${m.join(' ')} ${X0} ${Y0})`}>{children}</g>;
}

/* ---------- lines, dots, labels ---------- */
export function Wire({ pts, dashed = false, tone = 'wire', width = 1.2, opacity = 1 }: { pts: P3[]; dashed?: boolean; tone?: 'wire' | 'accent' | 'ink'; width?: number; opacity?: number }) {
  const stroke = tone === 'accent' ? 'var(--accent)' : tone === 'ink' ? 'var(--text)' : 'var(--wire)';
  return <polyline points={pts.map((p) => pt(...p)).join(' ')} style={{ fill: 'none', stroke, strokeWidth: width, vectorEffect: 'non-scaling-stroke', strokeDasharray: dashed ? '4 4' : undefined, strokeLinecap: 'round', strokeLinejoin: 'round' }} opacity={opacity} />;
}
export function Dot({ at, r = 4, tone = 'ink', ring = false }: { at: P3; r?: number; tone?: 'ink' | 'accent' | 'paper'; ring?: boolean }) {
  const [X, Y] = proj(...at);
  const c = tone === 'accent' ? 'var(--accent)' : tone === 'paper' ? 'var(--bone-50)' : 'var(--text)';
  return <circle cx={X} cy={Y} r={r} style={ring ? { fill: 'var(--bone-50)', stroke: c, strokeWidth: 2, vectorEffect: 'non-scaling-stroke' } : { fill: c }} />;
}
export function Label({ at, children, align = 'start', tone = 'quiet', size = 12, dy = 0 }: { at: P3; children: ReactNode; align?: 'start' | 'middle' | 'end'; tone?: 'quiet' | 'ink' | 'accent'; size?: number; dy?: number }) {
  const [X, Y] = proj(...at);
  const fill = tone === 'accent' ? 'var(--accent-text)' : tone === 'ink' ? 'var(--text)' : 'var(--text-quiet)';
  return (
    <text x={X} y={Y + dy} textAnchor={align} dominantBaseline="middle" style={{ font: `${size}px var(--font-mono)`, fill, paintOrder: 'stroke', stroke: 'var(--scene-bg)', strokeWidth: 3, strokeLinejoin: 'round' }}>
      {children}
    </text>
  );
}
/** A floor grid of thin lines on z = 0. */
export function Grid({ x0, x1, y0, y1, step = 1 }: { x0: number; x1: number; y0: number; y1: number; step?: number }) {
  const ls: string[] = [];
  for (let x = x0; x <= x1 + 1e-9; x += step) ls.push(`M${pt(x, y0, 0)}L${pt(x, y1, 0)}`);
  for (let y = y0; y <= y1 + 1e-9; y += step) ls.push(`M${pt(x0, y, 0)}L${pt(x1, y, 0)}`);
  return <path d={ls.join('')} style={{ fill: 'none', stroke: 'var(--grid)', strokeWidth: 1, vectorEffect: 'non-scaling-stroke' }} />;
}
/** A ground ellipse (radii in world units along rotated axes), drawn on the top plane at z. */
export function GroundEllipse({ cx, cy, z = 0, rx, ry, angle = 0, style }: { cx: number; cy: number; z?: number; rx: number; ry: number; angle?: number; style?: React.CSSProperties }) {
  return (
    <Plane x={cx} y={cy} z={z}>
      <ellipse cx={0} cy={0} rx={rx} ry={ry} transform={`rotate(${(angle * 180) / Math.PI})`} style={{ fill: 'none', stroke: 'var(--accent)', strokeWidth: 1.4, vectorEffect: 'non-scaling-stroke', ...style }} />
    </Plane>
  );
}

import { useEffect, useState, type RefObject } from 'react';
import { proj } from '../../iso/space';

/** The container's size in CSS pixels. */
export function useBox(ref: RefObject<HTMLElement | null>) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, [ref]);
  return box;
}

/** Matches the CSS breakpoint where scenes turn 4:5. */
export function useNarrow() {
  const q = '(max-width: 700px)';
  const [n, setN] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setN(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return n;
}

export type Bounds = { x0: number; x1: number; y0: number; y1: number; z0?: number; z1: number };
/** The same viewBox IsoScene computes, so a scene knows its pixels per svg unit. */
export function vbOf(b: Bounds, pad = 0.06) {
  const ps = [b.x0, b.x1].flatMap((x) => [b.y0, b.y1].flatMap((y) => [b.z0 ?? 0, b.z1].map((z) => proj(x, y, z))));
  const xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  return { w: w * (1 + 2 * pad), h: h * (1 + 2 * pad) };
}
/** CSS pixels per svg unit for a box drawn with meet (fit) or slice (fill). */
export function pxPerUnit(box: { w: number; h: number }, b: Bounds, pad: number, slice = false) {
  if (!box.w || !box.h) return 1;
  const v = vbOf(b, pad);
  return slice ? Math.max(box.w / v.w, box.h / v.h) : Math.min(box.w / v.w, box.h / v.h);
}

/** Parse '#rrggbb' and mix two token colours. */
export function mixHex(a: string, b: string, t: number) {
  const p = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  const A = p(a), B = p(b);
  return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',')})`;
}

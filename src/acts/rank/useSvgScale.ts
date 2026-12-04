import { useEffect, useState, type RefObject } from 'react';

/** svg units per CSS pixel for an svg drawn with preserveAspectRatio "meet", and its width in px.
    Labels multiply their pixel size by `s` so text stays the same size on every screen. */
export function useSvgScale(ref: RefObject<SVGSVGElement | null>, dep: unknown = 0) {
  const [v, setV] = useState({ s: 1, w: 1000 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const vb = el.viewBox.baseVal, r = el.getBoundingClientRect();
      if (!r.width || !r.height || !vb) return;
      setV({ s: Math.max(vb.width / r.width, vb.height / r.height), w: r.width });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, dep]);
  return v;
}

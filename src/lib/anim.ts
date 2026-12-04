import { useEffect, useRef, useState, type RefObject } from 'react';
import { useInView, useReducedMotion } from 'motion/react';

/** True once and while the element is on screen; loops pause off screen. */
export function useOnScreen<T extends Element>(ref: RefObject<T | null>) {
  return useInView(ref as RefObject<Element>, { amount: 0.15 });
}

/** A frame loop with dt in seconds that runs only while `active` and motion is allowed. */
export function useFrame(cb: (dt: number, t: number) => void, active: boolean) {
  const reduce = useReducedMotion();
  const cbRef = useRef(cb);
  cbRef.current = cb;
  useEffect(() => {
    if (!active || reduce) return;
    let raf = 0, last = performance.now(), t = 0;
    const loop = (now: number) => {
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
      last = now; t += dt; cbRef.current(dt, t);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [active, reduce]);
}

/** A number that eases towards `target` (critically damped), re-rendering while it moves. */
export function useEased(target: number, speed = 8) {
  const reduce = useReducedMotion();
  const [v, setV] = useState(target);
  const cur = useRef(target);
  useEffect(() => {
    if (reduce) { cur.current = target; setV(target); return; }
    let raf = 0, last = performance.now();
    const loop = (now: number) => {
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = now;
      cur.current += (target - cur.current) * (1 - Math.exp(-speed * dt));
      if (Math.abs(target - cur.current) < 1e-3) { cur.current = target; setV(target); return; }
      setV(cur.current); raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [target, speed, reduce]);
  return v;
}

/** Ease many values at once (arrays of equal length). */
export function useEasedArray(target: number[], speed = 6) {
  const reduce = useReducedMotion();
  const [v, setV] = useState(target);
  const cur = useRef(target.slice());
  const key = target.join(',');
  useEffect(() => {
    if (reduce || cur.current.length !== target.length) { cur.current = target.slice(); setV(target.slice()); return; }
    let raf = 0, last = performance.now();
    const loop = (now: number) => {
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = now;
      const k = 1 - Math.exp(-speed * dt); let moving = false;
      cur.current = cur.current.map((c, i) => { const n = c + (target[i] - c) * k; if (Math.abs(target[i] - n) > 1e-3) moving = true; return n; });
      setV(cur.current.slice());
      if (moving) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, speed, reduce]);
  return v;
}

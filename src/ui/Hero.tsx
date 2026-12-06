import { useEffect, useMemo, useRef, useState } from 'react';
import { Dithering } from '@paper-design/shaders-react';
import { useReducedMotion } from 'motion/react';
import { Box, Grid, IsoScene, Label, Wire } from '../iso/iso';
import { useEasedArray, useOnScreen } from '../lib/anim';
import { token } from '../lib/dither';
import { MACHINES } from './machines';

/* The cabinet: one plinth whose 4×4 cells re-stack into each machine. The cell that is
   the machine's answer is cobalt and lifts. */

const N = 4, CELL = 1, GAP = 0.18, P = 0.35;
const order = Array.from({ length: N * N }, (_, i) => i).sort((a, b) => ((a % N) + ((a / N) | 0)) - ((b % N) + ((b / N) | 0)));

export function Hero() {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const seen = useOnScreen(ref);
  const [auto, setAuto] = useState(0);
  const [pin, setPin] = useState<number | null>(null);
  const m = pin ?? auto;
  useEffect(() => {
    if (reduce || !seen || pin !== null) return;
    const t = setInterval(() => setAuto((a) => (a + 1) % MACHINES.length), 3200);
    return () => clearInterval(t);
  }, [reduce, seen, pin]);

  const ground = useMemo(() => [token('--concrete-100'), token('--concrete-300')], []);
  const M = MACHINES[m];
  const target = useMemo(() => [...M.h, ...M.h.map((_, i) => (i === M.answer ? 0.6 : 0))], [M]);
  const v = useEasedArray(target, 5);
  const span = N * CELL + (N - 1) * GAP;
  const [ax, ay] = [M.answer % N, (M.answer / N) | 0];
  const cx = P + ax * (CELL + GAP) + CELL / 2, cy = P + ay * (CELL + GAP) + CELL / 2;

  return (
    <header className="hero">
      {!reduce && (
        <Dithering className="hero-ground" colorBack={ground[0]} colorFront={ground[1]} shape="warp" type="8x8" size={2} speed={0} frame={4000} scale={1.4} />
      )}
      <div className="wrap hero-in">
        <div>
          <div className="kick">five everyday machines, opened up</div>
          <h1>The maths underneath the machines you use</h1>
          <p className="lede">A phone names a song in a noisy bar. A search engine picks one page out of billions. A street sensor keeps track of a person a bus has hidden. Each runs on one beautiful idea. Open each machine and move its parts.</p>
          <ol className="toc">
            {MACHINES.map((x, i) => (
              <li key={x.id}>
                <a href={`#${x.id}`} aria-current={i === m} onMouseEnter={() => setPin(i)} onMouseLeave={() => setPin(null)} onFocus={() => setPin(i)} onBlur={() => setPin(null)}>
                  <span>{String(x.n).padStart(2, '0')}</span>{x.title}<span className="go">open ↓</span>
                </a>
              </li>
            ))}
          </ol>
        </div>
        <div ref={ref} className="hero-scene">
          <IsoScene bounds={{ x0: -0.6, x1: span + 2 * P + 0.4, y0: -0.6, y1: span + 2 * P + 0.4, z0: -0.5, z1: 4.1 }} pad={0.02} label={`An isometric plinth built as ${M.name}`} style={{ width: '100%', height: '100%', display: 'block', overflow: 'visible' }}>
            <Grid x0={-0.6} x1={span + 2 * P + 0.4} y0={-0.6} y1={span + 2 * P + 0.4} step={0.5} />
            <Box x={0} y={0} z={-0.45} w={span + 2 * P} d={span + 2 * P} h={0.45} tone="plinth" />
            {order.map((i) => {
              const gx = i % N, gy = (i / N) | 0;
              const ans = i === M.answer;
              return (
                <Box key={i} x={P + gx * (CELL + GAP)} y={P + gy * (CELL + GAP)} z={0} w={CELL} d={CELL} h={Math.max(0.06, v[i])} tone={ans ? 'answer' : 'slab'} />
              );
            })}
            <Wire pts={[[cx, cy, v[M.answer] + 0.12], [cx, cy, 3.75]]} dashed tone="accent" />
            <Label at={[cx, cy, 3.95]} align="middle" tone="accent" size={13}>{`${String(M.n).padStart(2, '0')} · ${M.name}`}</Label>
          </IsoScene>
        </div>
      </div>
    </header>
  );
}

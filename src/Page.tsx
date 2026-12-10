import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { Hero } from './ui/Hero';
import { MACHINES } from './ui/machines';
import { Boundary } from './ui/Boundary';
import acts from './acts';

const SHORT = ['The song', 'The rank', 'The photo', 'The track', 'The network'];

/** The five machines as one scrolling page. */
/* Mount the acts through the incoming anchor before scrolling. Start later acts in idle time. */
const firstAct = () => Math.max(0, MACHINES.findIndex((m) => location.hash === `#${m.id}`));
function useArrivals(n: number) {
  const [shown, setShown] = useState(() => new Set(Array.from({ length: firstAct() + 1 }, (_, i) => i)));
  useEffect(() => {
    const order = Array.from({ length: n }, (_, i) => i);
    let k = 0, h = 0;
    const idle = (f: () => void) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(f, { timeout: 300 }) : window.setTimeout(f, 60));
    const next = () => {
      while (k < order.length && shown.has(order[k])) k++;
      if (k >= order.length) return;
      const i = order[k++];
      setShown((s) => new Set(s).add(i));
      h = idle(next);
    };
    h = idle(next);
    return () => { if (typeof cancelIdleCallback === 'function') cancelIdleCallback(h); else clearTimeout(h); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return shown;
}

export default function Page({ brand, canDraw }: { brand: ReactNode; canDraw: boolean }) {
  const shown = useArrivals(acts.length);
  useLayoutEffect(() => {
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, []);
  return (
    <>
      <nav className="nav" aria-label="Experiments">
        <div className="wrap">
          <a className="brand" href="#top">{brand}Underneath</a>
          {canDraw && <a className="l" href="#museum">Walk the museum</a>}
          {MACHINES.map((m) => <a key={m.id} className="l" href={`#${m.id}`}>{String(m.n).padStart(2, '0')} {SHORT[m.n - 1]}</a>)}
        </div>
      </nav>
      <main id="top">
        <Hero />
        {acts.map((A, i) => shown.has(i)
          ? <Boundary key={i} name={MACHINES[i].title}><A /></Boundary>
          : <section key={i} id={MACHINES[i].id} className="act act-wait" aria-busy="true" aria-label={MACHINES[i].title} />)}
      </main>
    </>
  );
}

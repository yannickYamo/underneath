import { useEffect, useState, type ReactNode } from 'react';
import { Hero } from './ui/Hero';
import { MACHINES } from './ui/machines';
import { Boundary } from './ui/Boundary';
import acts from './acts';

const SHORT = ['The song', 'The rank', 'The photo', 'The track', 'The network'];

/** The five machines as one scrolling page. */
/* Each act runs its maths when it first draws, so they arrive one at a time: the act the address names
   first (or the first act), then the rest in order, each in a quiet moment. A placeholder holds each act's
   name and room until then, so a link still lands and the page does not jump. */
const firstAct = () => Math.max(0, MACHINES.findIndex((m) => location.hash === `#${m.id}`));
function useArrivals(n: number) {
  const [shown, setShown] = useState(() => new Set([firstAct()]));
  useEffect(() => {
    const order = [firstAct(), ...Array.from({ length: n }, (_, i) => i)];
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
  // an address that names a machine opens the page at that machine
  useEffect(() => {
    if (location.hash.length < 2) return;
    const go = () => document.getElementById(location.hash.slice(1))?.scrollIntoView();
    go(); // and again once the faces are in and the figures have their heights
    const t = [setTimeout(go, 250), setTimeout(go, 900)];
    document.fonts?.ready.then(go, () => {});
    return () => t.forEach(clearTimeout);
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

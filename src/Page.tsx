import { useEffect, type ReactNode } from 'react';
import { Hero } from './ui/Hero';
import { MACHINES } from './ui/machines';
import { Boundary } from './ui/Boundary';
import acts from './acts';

const SHORT = ['The song', 'The rank', 'The photo', 'The track', 'The network'];

/** The five machines as one scrolling page. */
export default function Page({ brand, canDraw }: { brand: ReactNode; canDraw: boolean }) {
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
        {acts.map((A, i) => (
          <Boundary key={i} name={MACHINES[i].title}><A /></Boundary>
        ))}
      </main>
    </>
  );
}

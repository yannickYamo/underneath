import { lazy, Suspense, useEffect, useState } from 'react';
import { Hero, MACHINES } from './ui/Hero';
import { Boundary } from './ui/Boundary';
import Song from './acts/Song';
import Rank from './acts/Rank';
import Photo from './acts/Photo';
import Track from './acts/Track';
import Learn from './acts/Learn';

const acts = [Song, Rank, Photo, Track, Learn];
const Museum = lazy(() => import('./museum/Museum'));

/* The museum is the front door; '#page' and the act anchors open the same five machines as one page. */
const canDraw = (() => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } })();
const inMuseum = () => canDraw && (location.hash === '' || location.hash === '#' || location.hash === '#museum');

function Brand() {
  return (
    <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden="true">
      <path d="M16 5l11 6-11 6-11-6z" fill="var(--accent)" />
      <path d="M5 11v10l11 6V17z" fill="var(--slab-left)" />
      <path d="M27 11v10l-11 6V17z" fill="var(--slab-right)" />
    </svg>
  );
}

export default function App() {
  const [museum, setMuseum] = useState(inMuseum);
  const [leaf, setLeaf] = useState<'in' | 'out' | null>(null);
  // leaving the hall for the page: a sheet turns over the hall, and the page is what is printed on it
  const toPage = (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    e.preventDefault(); setLeaf('in');
    setTimeout(() => { location.hash = '#page'; window.scrollTo(0, 0); setLeaf('out'); setTimeout(() => setLeaf(null), 520); }, 620);
  };
  useEffect(() => {
    const f = () => setMuseum(inMuseum());
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  // an address that names a machine opens the page at that machine
  useEffect(() => { if (!museum && location.hash.length > 1) document.getElementById(location.hash.slice(1))?.scrollIntoView(); }, [museum]);
  const sheet = leaf && <div className={`leaf ${leaf}`} aria-hidden="true" />;
  if (museum) return <><Suspense fallback={<p className="wait">Opening the hall…</p>}><Museum acts={acts} brand={<Brand />} onPage={toPage} /></Suspense>{sheet}</>;
  return (
    <>
      <nav className="nav" aria-label="Machines">
        <div className="wrap">
          <a className="brand" href="#top"><Brand />Underneath</a>
          {canDraw && <a className="l" href="#museum">Walk the museum</a>}
          {MACHINES.map((m) => <a key={m.id} className="l" href={`#${m.id}`}>{String(m.n).padStart(2, '0')} {['The song', 'The rank', 'The photo', 'The track', 'The network'][m.n - 1]}</a>)}
        </div>
      </nav>
      <main id="top">
        <Hero />
        {acts.map((A, i) => (
          <Boundary key={i} name={MACHINES[i].title}><A /></Boundary>
        ))}
      </main>
      {sheet}
    </>
  );
}

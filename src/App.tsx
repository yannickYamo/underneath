import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react';

/* The entry is small: the hall, the page and the five machines each arrive as their own piece. */
const loadActs = () => import('./acts');
const acts = [0, 1, 2, 3, 4].map((i) => lazy(() => loadActs().then((m) => ({ default: m.default[i] }))));
const Museum = lazy(() => import('./museum/Museum'));
const Page = lazy(() => import('./Page'));

/** If the hall cannot be built or fetched, the page has the same five machines. */
class Fallback extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err: Error) { console.error('[museum]', err); if (location.hash !== '#page') location.hash = '#page'; }
  render() { return this.state.failed ? null : this.props.children; }
}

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
    setTimeout(() => { location.hash = '#page'; window.scrollTo(0, 0); setLeaf('out'); setTimeout(() => setLeaf(null), 300); }, 440);
  };
  useEffect(() => {
    const f = () => setMuseum(inMuseum());
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  // once the hall is up, fetch the machines and write the song's tunes while nothing else is happening
  useEffect(() => { if (!museum) return; const t = setTimeout(() => { loadActs().then((m) => m.warm(), () => {}); }, 2500); return () => clearTimeout(t); }, [museum]);
  const sheet = leaf && <div className={`leaf ${leaf}`} aria-hidden="true" />;
  const wait = <p className="wait">Opening…</p>;
  if (museum) return <><Fallback><Suspense fallback={wait}><Museum acts={acts} brand={<Brand />} onPage={toPage} /></Suspense></Fallback>{sheet}</>;
  return <><Suspense fallback={wait}><Page brand={<Brand />} canDraw={canDraw} /></Suspense>{sheet}</>;
}

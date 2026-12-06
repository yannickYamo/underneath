import { Suspense, useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import { useReducedMotion } from 'motion/react';
import { MACHINES } from '../ui/machines';
import { Boundary } from '../ui/Boundary';
import { token } from '../lib/dither';
import { World, type Palette } from './world';
import italic from 'katex/dist/fonts/KaTeX_Main-BoldItalic.woff2?url';
import '../styles/museum.css';

const SHORT = ['The song', 'The rank', 'The photo', 'The track', 'The network'];

/** The front door: a hall to walk through. Each of the five machines is a book on a lectern. */
export default function Museum({ acts, brand, onPage }: { acts: ComponentType[]; brand: React.ReactNode; onPage: (e: React.MouseEvent) => void }) {
  const reduce = !!useReducedMotion();
  const canvas = useRef<HTMLCanvasElement>(null);
  const world = useRef<World | null>(null);
  const book = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLElement | null>(null);
  const [near, setNear] = useState<number | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [shown, setShown] = useState(false);
  const [moved, setMoved] = useState(false);
  const [hint, setHint] = useState<string | null>(null);

  useEffect(() => {
    const c: Palette = {
      ground: token('--concrete-100'), paper: token('--concrete-50'), bone: token('--bone-50'), c200: token('--concrete-200'), c300: token('--concrete-300'), c500: token('--concrete-500'),
      g500: token('--graphite-500'), g600: token('--graphite-600'), g700: token('--graphite-700'), g800: token('--graphite-800'), ink: token('--ink-900'), cobalt: token('--cobalt-500'), cobaltLight: token('--cobalt-300'),
      cream: token('--paper-cream'), kraft: token('--paper-kraft'), bark: token('--paper-bark'), terra: token('--paper-terracotta'), ochre: token('--paper-ochre'), sage: token('--paper-sage'), teal: token('--paper-teal'), rose: token('--paper-rose'), night: token('--paper-night'), zinc: token('--paper-zinc'),
      skin1: token('--skin-1'), skin2: token('--skin-2'), skin3: token('--skin-3'), skin4: token('--skin-4'), hair1: token('--hair-1'), hair2: token('--hair-2'), hair3: token('--hair-3'), hair4: token('--hair-4'),
    };
    let w: World | null = null, dead = false;
    const start = () => {
      if (dead || !canvas.current) return;
      try { w = new World(canvas.current, c, {
        near: setNear,
        open: (i) => { try { history.pushState({ book: i }, ''); } catch { /* a frame that keeps no history: the book still opens and shuts */ } back.current = document.activeElement as HTMLElement | null; setLeaving(false); setShown(false); setOpen(i); },
        shown: () => setShown(true),
        closed: () => { closing.current = false; setOpen(null); setLeaving(false); },
        moved: () => setMoved(true),
        hint: setHint,
      }, () => { const b = book.current?.getBoundingClientRect(); return b && b.width ? { cx: b.left + b.width / 2, cy: b.top + b.height / 2, w: b.width, h: b.height } : null; }, reduce, SHORT); } catch { location.hash = '#page'; return; } // no 3D after all: the page has the same five machines
      world.current = w;
    };
    // the covers, plinths and scrolls are lettered in the page's own faces: ask for each, and wait a moment at most
    const maths = new FontFace('KaTeX_Main', `url(${italic})`, { style: 'italic', weight: '700' });
    document.fonts.add(maths);
    const faces = Promise.all([maths.load(), document.fonts.load('500 20px "Fragment Mono"'), document.fonts.load('500 20px "Host Grotesk"')]);
    Promise.race([faces, new Promise((r) => setTimeout(r, 2500))]).then(start, start);
    return () => { dead = true; w?.dispose(); world.current = null; };
  }, [reduce]);

  const shut = useCallback(() => { if (!world.current?.isOpen) return; setLeaving(true); world.current.close(); }, []);
  // an open book is one step in the history, so the phone's back button closes it
  // (the book shuts at once; the step back in history follows, and where a frame swallows it nothing depends on it)
  const close = useCallback(() => { if (closing.current || !world.current?.isOpen) return; closing.current = true; shut(); try { if (history.state?.book !== undefined) history.back(); } catch { /* no history here */ } }, [shut]);
  useEffect(() => { const f = (e: PopStateEvent) => { if (e.state?.book === undefined) shut(); }; window.addEventListener('popstate', f); return () => window.removeEventListener('popstate', f); }, [shut]);
  useEffect(() => {
    if (open === null) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [open, close]);
  useEffect(() => {
    if (open === null || !shown) return;
    const t = setTimeout(() => closeBtn.current?.focus(), 60);
    return () => clearTimeout(t);
  }, [open, shown]);

  // the book is shut: hand the keyboard back to where it was
  // (inside a frame, losing the focused button would otherwise drop the keyboard out of the page: the hall takes it)
  const wasOpen = useRef(false), was = useRef(0), rail = useRef<HTMLElement>(null), closing = useRef(false);
  useEffect(() => {
    if (open !== null) { wasOpen.current = true; was.current = open; return; }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    const to = back.current; back.current = null;
    try { window.focus(); } catch { /* not ours to take */ }
    if (to && to !== document.body && to !== canvas.current && to.isConnected && !to.closest('.museum-rail')) to.focus?.(); else canvas.current?.focus({ preventScroll: true }); // the hall itself takes the keys: arrows walk at once
  }, [open]);

  const A = open !== null ? acts[open] : null;
  const busy = open !== null;
  return (
    <div className="museum">
      <canvas tabIndex={-1} onPointerDown={(e) => e.currentTarget.focus({ preventScroll: true })} ref={canvas} className="museum-c" aria-label="A museum hall made of paper, seen from above, with paintings, banners and visitors. Five lecterns each hold a book; you walk between them." role="img" />
      <header className="museum-top" inert={busy}>
        <h1><a className="brand" href="#museum">{brand}Underneath</a></h1>
        <a className="museum-page" href="#page" onClick={onPage}><span className="leaves" aria-hidden="true"><i /><i /><i /></span>Read it as a page</a>
      </header>
      <nav ref={rail} className="museum-rail" aria-label="The five books" inert={busy}>
        <p className="museum-near" aria-live="polite">{busy ? ' ' : near !== null ? <><b>{String(near + 1).padStart(2, '0')}</b> {MACHINES[near].title}<span> · stop here, or press Enter</span></> : hint ? hint : !moved ? <><span className="by-key">Walk with the arrow keys, or press on the floor.</span><span className="by-touch">Press on the floor to walk.</span> Stop at a book and it opens.</> : ' '}</p>
        <ol>
          {MACHINES.map((m, i) => (
            <li key={m.id}><button type="button" aria-current={near === i} onClick={() => world.current?.goTo(i)}><span>{String(m.n).padStart(2, '0')}</span>{SHORT[i]}</button></li>
          ))}
        </ol>
      </nav>
      {A && open !== null && (
        <div ref={book} className={`book${shown && !leaving ? ' shown' : ''}`} role="dialog" aria-modal="true" aria-label={MACHINES[open].title} inert={leaving}>
          <button ref={closeBtn} type="button" className="book-x" onClick={close}>Close the book<kbd>Esc</kbd></button>
          <div className="book-pages"><Boundary name={MACHINES[open].title}><Suspense fallback={null}><A /></Suspense></Boundary></div>
        </div>
      )}
    </div>
  );
}
